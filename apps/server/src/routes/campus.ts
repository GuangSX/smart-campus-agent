import { Router } from 'express';
import { z } from 'zod';
import { queryAcademicWarnings } from '../academic';
import { currentUser, requireAdmin } from '../auth';
import { config } from '../config';
import { prisma } from '../db';
import { ApiError, parseBody } from '../http';
import { courseDto, nextNumber, summarizeGrades } from '../tools';
import { invalidateKnowledgeCache, searchKnowledge } from '../knowledge';
import { embed, vectorToJson } from '../rag';
import { syncVectorsFromDb } from '../vector';

/** 拼接知识文档的可检索文本并生成 embedding，失败时返回 null（降级为关键词检索）。 */
async function embedKnowledge(title: string, category: string, content: string): Promise<string | null> {
  try {
    const text = `${title} ${category} ${content}`;
    const vec = await embed(text);
    return vectorToJson(vec);
  } catch {
    return null;
  }
}

const router = Router();

router.get('/schedule', async (req, res) => {
  const user = currentUser(req);
  let courses;

  if (user.role === 'student') {
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: user.id },
      include: { course: { include: { teacher: true } } },
    });
    courses = enrollments.map((item) => item.course);
  } else if (user.role === 'teacher') {
    courses = await prisma.course.findMany({
      where: { teacherId: user.id },
      include: { teacher: true },
    });
  } else {
    courses = await prisma.course.findMany({ include: { teacher: true } });
  }

  const items = courses
    .sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod)
    .map((course) => courseDto(course));

  res.json({ semester: courses[0]?.semester ?? '2026-2027学年第一学期', courses: items });
});

router.get('/grades', async (req, res) => {
  const user = currentUser(req);
  const where: any = {};
  if (user.role === 'student') where.studentId = user.id;
  if (user.role === 'teacher') where.course = { teacherId: user.id };

  const rows = await prisma.grade.findMany({
    where,
    include: { course: { include: { teacher: true } }, student: true },
  });

  rows.sort((a, b) => a.course.name.localeCompare(b.course.name, 'zh-CN'));
  res.json({ scope: user.role, ...summarizeGrades(rows) });
});

/** 学业预警：按角色返回可查看范围内的预警学生与命中规则。 */
router.get('/academic/warnings', async (req, res) => {
  const user = currentUser(req);
  const level = typeof req.query.level === 'string' ? req.query.level : '';
  const keyword = typeof req.query.keyword === 'string' ? req.query.keyword.trim() : '';
  const className = typeof req.query.className === 'string' ? req.query.className.trim() : '';
  res.json(await queryAcademicWarnings(user, { level, keyword, className }));
});

const leaveCreateSchema = z.object({
  courseName: z.string().max(60).optional(),
  type: z.enum(['病假', '事假', '公假']),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '开始日期格式应为 YYYY-MM-DD'),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '结束日期格式应为 YYYY-MM-DD'),
  reason: z.string().trim().min(2, '请假事由至少 2 个字').max(500),
});

function leaveInclude() {
  return { student: true, course: true, reviewer: true } as const;
}

function leaveDto(leave: any) {
  return {
    id: leave.id,
    number: leave.number,
    studentName: leave.student?.name ?? '',
    studentNo: leave.student?.studentNo ?? '',
    className: leave.student?.className ?? '',
    courseName: leave.course?.name ?? '未指定课程',
    type: leave.type,
    startDate: leave.startDate,
    endDate: leave.endDate,
    reason: leave.reason,
    status: leave.status,
    reviewComment: leave.reviewComment,
    reviewerName: leave.reviewer?.name ?? '',
    createdAt: leave.createdAt,
    updatedAt: leave.updatedAt,
  };
}

router.get('/leaves', async (req, res) => {
  const user = currentUser(req);
  const where: any = {};

  if (user.role === 'student') where.studentId = user.id;
  if (user.role === 'teacher') where.course = { teacherId: user.id };

  const status = typeof req.query.status === 'string' ? req.query.status : '';
  if (['pending', 'approved', 'rejected'].includes(status)) where.status = status;

  const leaves = await prisma.leaveRequest.findMany({
    where,
    include: leaveInclude(),
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  res.json({
    canReview: user.role !== 'student',
    items: leaves.map(leaveDto),
  });
});

router.post('/leaves', async (req, res) => {
  const user = currentUser(req);
  if (user.role !== 'student') throw new ApiError(403, '只有学生可以提交请假申请');

  const body = parseBody(leaveCreateSchema, req.body);
  if (body.endDate < body.startDate) throw new ApiError(400, '结束日期不能早于开始日期');

  let courseId: string | null = null;
  if (body.courseName) {
    const enrollments = await prisma.enrollment.findMany({
      where: { studentId: user.id },
      include: { course: true },
    });
    const matched = enrollments
      .map((item) => item.course)
      .filter(
        (course) =>
          course.name.includes(body.courseName!) ||
          body.courseName!.includes(course.name) ||
          course.code.toLowerCase() === body.courseName!.toLowerCase(),
      );
    if (matched.length === 0) throw new ApiError(400, `未找到课程「${body.courseName}」`);
    if (matched.length > 1) throw new ApiError(400, '课程名称匹配到多门，请填写完整名称');
    courseId = matched[0].id;
  }

  const number = await nextNumber('QJ', async (value) =>
    Boolean(await prisma.leaveRequest.findUnique({ where: { number: value } })),
  );

  const leave = await prisma.leaveRequest.create({
    data: {
      number,
      studentId: user.id,
      courseId,
      type: body.type,
      startDate: body.startDate,
      endDate: body.endDate,
      reason: body.reason,
    },
    include: leaveInclude(),
  });

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: 'leave.create',
      target: leave.number,
      detail: `${body.type} ${body.startDate}~${body.endDate}`,
    },
  });

  res.status(201).json({ item: leaveDto(leave) });
});

router.patch('/leaves/:id', async (req, res) => {
  const user = currentUser(req);
  if (user.role === 'student') throw new ApiError(403, '学生不能审批请假');

  const body = parseBody(
    z.object({
      status: z.enum(['approved', 'rejected']),
      reviewComment: z.string().max(300).optional(),
    }),
    req.body,
  );

  const leave = await prisma.leaveRequest.findUnique({
    where: { id: String(req.params.id) },
    include: { course: true },
  });
  if (!leave) throw new ApiError(404, '请假申请不存在');
  if (user.role === 'teacher' && leave.course?.teacherId !== user.id) {
    throw new ApiError(403, '只能审批本人任教课程的请假');
  }
  if (body.status === 'rejected' && !body.reviewComment?.trim()) {
    throw new ApiError(400, '驳回时请填写审批意见');
  }

  const updated = await prisma.leaveRequest.update({
    where: { id: leave.id },
    data: {
      status: body.status,
      reviewComment: body.reviewComment?.trim() ?? '',
      reviewerId: user.id,
    },
    include: leaveInclude(),
  });

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: `leave.${body.status}`,
      target: leave.number,
      detail: body.reviewComment ?? '',
    },
  });

  res.json({ item: leaveDto(updated) });
});

const repairCreateSchema = z.object({
  location: z.string().trim().min(2, '报修地点至少 2 个字').max(80),
  category: z.enum(['宿舍', '教室', '实验室', '网络', '水电', '其他']),
  description: z.string().trim().min(4, '故障描述至少 4 个字').max(500),
});

function repairDto(ticket: any) {
  return {
    id: ticket.id,
    number: ticket.number,
    reporterName: ticket.reporter?.name ?? '',
    location: ticket.location,
    category: ticket.category,
    description: ticket.description,
    status: ticket.status,
    handlerComment: ticket.handlerComment,
    createdAt: ticket.createdAt,
    updatedAt: ticket.updatedAt,
  };
}

router.get('/repairs', async (req, res) => {
  const user = currentUser(req);
  const where = user.role === 'admin' ? {} : { reporterId: user.id };

  const tickets = await prisma.repairTicket.findMany({
    where,
    include: { reporter: true },
    orderBy: { createdAt: 'desc' },
    take: 100,
  });

  res.json({ canHandle: user.role === 'admin', items: tickets.map(repairDto) });
});

router.post('/repairs', async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(repairCreateSchema, req.body);

  const number = await nextNumber('BX', async (value) =>
    Boolean(await prisma.repairTicket.findUnique({ where: { number: value } })),
  );

  const ticket = await prisma.repairTicket.create({
    data: {
      number,
      reporterId: user.id,
      location: body.location,
      category: body.category,
      description: body.description,
    },
    include: { reporter: true },
  });

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: 'repair.create',
      target: ticket.number,
      detail: `${body.location} ${body.category}`,
    },
  });

  res.status(201).json({ item: repairDto(ticket) });
});

router.patch('/repairs/:id', requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      status: z.enum(['pending', 'processing', 'resolved']),
      handlerComment: z.string().max(300).optional(),
    }),
    req.body,
  );

  const ticket = await prisma.repairTicket.findUnique({ where: { id: String(req.params.id) } });
  if (!ticket) throw new ApiError(404, '报修工单不存在');

  const updated = await prisma.repairTicket.update({
    where: { id: ticket.id },
    data: { status: body.status, handlerComment: body.handlerComment?.trim() ?? ticket.handlerComment },
    include: { reporter: true },
  });

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: `repair.${body.status}`,
      target: ticket.number,
      detail: body.handlerComment ?? '',
    },
  });

  res.json({ item: repairDto(updated) });
});

// GET /notices 已迁移至 routes/extended.ts（支持定向推送与已读状态）

router.get('/knowledge', async (req, res) => {
  const user = currentUser(req);
  const keyword = typeof req.query.q === 'string' ? req.query.q.trim() : '';

  if (keyword) {
    const hits = await searchKnowledge(keyword, 5);
    res.json({
      items: hits.map((hit) => ({
        id: hit.id,
        title: hit.title,
        category: hit.category,
        content: hit.content,
        version: hit.version,
        enabled: true,
        score: hit.score,
      })),
      searched: true,
    });
    return;
  }

  const docs = await prisma.knowledge.findMany({
    where: user.role === 'admin' ? {} : { enabled: true },
    orderBy: { updatedAt: 'desc' },
  });

  res.json({ items: docs, searched: false });
});

const knowledgeSchema = z.object({
  title: z.string().trim().min(2, '标题至少 2 个字').max(80),
  category: z.string().trim().min(1, '请填写分类').max(40),
  content: z.string().trim().min(10, '正文至少 10 个字').max(8000),
  enabled: z.boolean().optional(),
});

router.post('/knowledge', requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(knowledgeSchema, req.body);

  const embedding = await embedKnowledge(body.title, body.category, body.content);

  const doc = await prisma.knowledge.create({
    data: {
      title: body.title,
      category: body.category,
      content: body.content,
      embedding,
      enabled: body.enabled ?? true,
      version: 1,
    },
  });

  await prisma.audit.create({
    data: { userId: user.id, action: 'knowledge.create', target: doc.id, detail: doc.title },
  });

  await invalidateKnowledgeCache();
  if (config.vector.store === 'milvus') await syncVectorsFromDb().catch(() => undefined);

  res.status(201).json({ item: doc });
});

router.patch('/knowledge/:id', requireAdmin, async (req, res) => {
  const user = currentUser(req);
  const body = parseBody(
    z.object({
      title: z.string().trim().min(2).max(80).optional(),
      category: z.string().trim().min(1).max(40).optional(),
      content: z.string().trim().min(10).max(8000).optional(),
      enabled: z.boolean().optional(),
    }),
    req.body,
  );

  const existing = await prisma.knowledge.findUnique({ where: { id: String(req.params.id) } });
  if (!existing) throw new ApiError(404, '知识文档不存在');

  const contentChanged =
    (body.title !== undefined && body.title !== existing.title) ||
    (body.category !== undefined && body.category !== existing.category) ||
    (body.content !== undefined && body.content !== existing.content);

  const nextTitle = body.title ?? existing.title;
  const nextCategory = body.category ?? existing.category;
  const nextContent = body.content ?? existing.content;

  // 内容变化时重新生成 embedding
  let embedding = existing.embedding;
  if (contentChanged) {
    embedding = await embedKnowledge(nextTitle, nextCategory, nextContent);
  }

  const doc = await prisma.knowledge.update({
    where: { id: existing.id },
    data: {
      title: nextTitle,
      category: nextCategory,
      content: nextContent,
      embedding,
      enabled: body.enabled ?? existing.enabled,
      version: contentChanged ? existing.version + 1 : existing.version,
    },
  });

  await prisma.audit.create({
    data: {
      userId: user.id,
      action: contentChanged ? 'knowledge.update' : 'knowledge.toggle',
      target: doc.id,
      detail: `${doc.title} v${doc.version}${doc.enabled ? '' : '（已停用）'}`,
    },
  });

  await invalidateKnowledgeCache();
  if (config.vector.store === 'milvus') await syncVectorsFromDb().catch(() => undefined);

  res.json({ item: doc });
});

export default router;
