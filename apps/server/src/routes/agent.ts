import { Router } from 'express';
import { z } from 'zod';
import { currentUser } from '../auth';
import { cancelRun, confirmRun, getRunDto, rejectRun, runAgent, summarizePendingConfirm } from '../agent';
import { prisma } from '../db';
import { ApiError, parseBody } from '../http';

const router = Router();

router.get('/conversations', async (req, res) => {
  const user = currentUser(req);
  const items = await prisma.conversation.findMany({
    where: { userId: user.id },
    orderBy: { updatedAt: 'desc' },
    take: 50,
    include: { _count: { select: { messages: true } } },
  });
  res.json({
    items: items.map((item) => ({
      id: item.id,
      title: item.title,
      busy: item.busy,
      messageCount: item._count.messages,
      updatedAt: item.updatedAt,
    })),
  });
});

router.post('/conversations', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(z.object({ title: z.string().max(40).optional() }), req.body ?? {});
  const conversation = await prisma.conversation.create({
    data: { userId: user.id, title: body.title?.trim() || '新会话' },
  });
  res.status(201).json({ id: conversation.id, title: conversation.title, updatedAt: conversation.updatedAt });
});

router.get('/conversations/:id', async (req, res) => {
  const user = currentUser(req);
  const conversation = await prisma.conversation.findFirst({
    where: { id: req.params.id, userId: user.id },
  });
  if (!conversation) throw new ApiError(404, '会话不存在或无权访问');

  const [messages, runs] = await Promise.all([
    prisma.message.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'asc' },
      take: 200,
    }),
    prisma.run.findMany({
      where: { conversationId: conversation.id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { steps: { orderBy: { createdAt: 'asc' } } },
    }),
  ]);

  res.json({
    conversation: {
      id: conversation.id,
      title: conversation.title,
      busy: conversation.busy,
      updatedAt: conversation.updatedAt,
    },
    messages: messages.map((item) => ({
      id: item.id,
      role: item.role,
      content: item.content,
      createdAt: item.createdAt,
    })),
    runs: runs.map((run) => ({
      id: run.id,
      input: run.input,
      output: run.output,
      status: run.status,
      model: run.model,
      provider: run.provider,
      routeReason: run.routeReason,
      tokenUsage: run.tokenUsage,
      durationMs: run.durationMs,
      createdAt: run.createdAt,
      pendingConfirm: summarizePendingConfirm(run.pendingConfirm),
      steps: run.steps,
    })),
  });
});

const runSchema = z.object({
  input: z.string().trim().min(1, '请输入任务内容').max(2000, '单条消息最多 2000 字'),
  requestId: z.string().min(8, 'requestId 不合法').max(80),
});

router.post('/conversations/:id/runs', async (req, res) => {
  const user = currentUser(req);
  const { input, requestId } = parseBody(runSchema, req.body);
  const run = await runAgent({ user, conversationId: req.params.id, input, requestId });
  res.json({ run });
});

router.get('/runs', async (req, res) => {
  const user = currentUser(req);
  const runs = await prisma.run.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
    include: {
      steps: { orderBy: { createdAt: 'asc' } },
      conversation: { select: { title: true } },
    },
  });

  res.json({
    items: runs.map((run) => ({
      id: run.id,
      input: run.input,
      output: run.output,
      status: run.status,
      model: run.model,
      provider: run.provider,
      routeReason: run.routeReason,
      tokenUsage: run.tokenUsage,
      durationMs: run.durationMs,
      createdAt: run.createdAt,
      conversationTitle: run.conversation.title,
      pendingConfirm: summarizePendingConfirm(run.pendingConfirm),
      steps: run.steps,
    })),
  });
});

/** 取消执行中的任务：标记后由智能体在当前模型轮次结束时终止。 */
router.post('/runs/:id/cancel', async (req, res) => {
  const user = currentUser(req);
  const result = await cancelRun({
    runId: String(req.params.id),
    userId: user.id,
    isAdmin: user.role === 'admin',
  });
  res.json(result);
});

/** 确认高风险写入操作：从挂起快照恢复执行。 */
router.post('/runs/:id/confirm', async (req, res) => {
  const user = currentUser(req);
  const run = await confirmRun({ runId: String(req.params.id), user });
  res.json({ run });
});

/** 拒绝高风险写入操作：写入不执行，任务标记为已取消。 */
router.post('/runs/:id/reject', async (req, res) => {
  const user = currentUser(req);
  const run = await rejectRun({
    runId: String(req.params.id),
    userId: user.id,
    isAdmin: user.role === 'admin',
  });
  res.json({ run });
});

/** 重试：沿用原会话与输入，创建一条新的执行记录。 */
router.post('/runs/:id/retry', async (req, res) => {
  const user = currentUser(req);
  const run = await prisma.run.findFirst({
    where: user.role === 'admin' ? { id: String(req.params.id) } : { id: String(req.params.id), userId: user.id },
  });
  if (!run) throw new ApiError(404, '执行记录不存在或无权操作');
  if (run.status === 'running' || run.status === 'waiting_confirm') {
    throw new ApiError(409, '任务仍在执行中或等待确认，请先处理');
  }

  const retried = await runAgent({
    user,
    conversationId: run.conversationId,
    input: run.input,
    requestId: `retry-${run.id}-${Date.now()}`,
  });

  await prisma.run.update({ where: { id: retried.id }, data: { retryOf: run.id } }).catch(() => undefined);
  res.json({ run: retried });
});

function dateKey(date: Date) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

router.get('/overview', async (req, res) => {
  const user = currentUser(req);

  const runs = await prisma.run.findMany({
    where: { userId: user.id },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  const finished = runs.filter((run) => run.status !== 'running');
  const completed = finished.filter((run) => run.status === 'completed');
  const completionRate = finished.length > 0 ? Math.round((completed.length / finished.length) * 100) : null;
  const avgDurationMs =
    finished.length > 0
      ? Math.round(finished.reduce((sum, run) => sum + run.durationMs, 0) / finished.length)
      : null;

  let pendingLeaves = 0;
  let openTickets = 0;

  if (user.role === 'student') {
    [pendingLeaves, openTickets] = await Promise.all([
      prisma.leaveRequest.count({ where: { studentId: user.id, status: 'pending' } }),
      prisma.repairTicket.count({ where: { reporterId: user.id, status: { not: 'resolved' } } }),
    ]);
  } else if (user.role === 'teacher') {
    [pendingLeaves, openTickets] = await Promise.all([
      prisma.leaveRequest.count({ where: { course: { teacherId: user.id }, status: 'pending' } }),
      prisma.repairTicket.count({ where: { reporterId: user.id, status: { not: 'resolved' } } }),
    ]);
  } else {
    [pendingLeaves, openTickets] = await Promise.all([
      prisma.leaveRequest.count({ where: { status: 'pending' } }),
      prisma.repairTicket.count({ where: { status: { not: 'resolved' } } }),
    ]);
  }

  const trendMap = new Map<string, number>();
  const now = Date.now();
  for (let i = 6; i >= 0; i -= 1) {
    trendMap.set(dateKey(new Date(now - i * 24 * 60 * 60 * 1000)), 0);
  }
  for (const run of runs) {
    const key = dateKey(run.createdAt);
    if (trendMap.has(key)) trendMap.set(key, (trendMap.get(key) ?? 0) + 1);
  }

  const notices = await prisma.notice.findMany({
    where: {
      OR: [{ targetRole: 'all' }, { targetRole: user.role }],
      AND: [{ OR: [{ targetClass: '' }, { targetClass: user.className }] }],
    },
    orderBy: { publishedAt: 'desc' },
    take: 4,
  });

  const unreadNotices = await prisma.notice.count({
    where: {
      OR: [{ targetRole: 'all' }, { targetRole: user.role }],
      reads: { none: { userId: user.id } },
    },
  });

  const todayStart = new Date();
  todayStart.setHours(0, 0, 0, 0);
  const todayRuns = runs.filter((run) => run.createdAt >= todayStart).length;

  // 近期考试（学生=已选课程，教师=授课课程，管理员=全部，取未来 30 天内）
  let examCourseIds: string[] | null = null;
  if (user.role === 'student') {
    const ens = await prisma.enrollment.findMany({ where: { studentId: user.id }, select: { courseId: true } });
    examCourseIds = ens.map((e) => e.courseId);
  } else if (user.role === 'teacher') {
    const cs = await prisma.course.findMany({ where: { teacherId: user.id }, select: { id: true } });
    examCourseIds = cs.map((c) => c.id);
  }
  const in90days = new Date(Date.now() + 90 * 24 * 60 * 60 * 1000);
  const upcomingExams = await prisma.exam.findMany({
    where: {
      examDate: { gte: new Date(), lte: in90days },
      ...(examCourseIds ? { courseId: { in: examCourseIds } } : {}),
    },
    include: { course: { select: { name: true } } },
    orderBy: { examDate: 'asc' },
    take: 5,
  });

  res.json({
    stats: {
      totalRuns: runs.length,
      completedRuns: completed.length,
      completionRate,
      avgDurationMs,
      pendingLeaves,
      openTickets,
      pendingTasks: pendingLeaves + openTickets,
      unreadNotices,
      todayRuns,
    },
    trend: [...trendMap.entries()].map(([date, count]) => ({ date: date.slice(5), count })),
    upcomingExams: upcomingExams.map((e) => ({
      id: e.id,
      courseName: e.course.name,
      name: e.name,
      examDate: e.examDate,
      startTime: e.startTime,
      room: e.room,
    })),
    notices: notices.map((notice) => ({
      id: notice.id,
      title: notice.title,
      category: notice.category,
      publishedAt: notice.publishedAt,
    })),
    recentRuns: runs.slice(0, 5).map((run) => ({
      id: run.id,
      input: run.input,
      status: run.status,
      model: run.model,
      durationMs: run.durationMs,
      createdAt: run.createdAt,
    })),
  });
});

export default router;
