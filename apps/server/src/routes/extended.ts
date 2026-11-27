import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../db';
import { currentUser } from '../auth';
import { ApiError } from '../http';

/**
 * 扩展业务路由（对齐 PRD 阶段 0/1）：
 *  - 通知中心：定向推送 + 已读状态
 *  - 选课管理：选课/退课 + 容量校验 + 时间冲突检测
 *  - 考试中心：考试安排查询
 *  - 场地预约：预约/取消 + 时间冲突检测
 */

const router = Router();

// ---------- 通知中心 ----------

router.get('/notices', async (req, res) => {
  const user = currentUser(req);
  const notices = await prisma.notice.findMany({
    where: {
      OR: [
        { targetRole: 'all' },
        { targetRole: user.role },
      ],
      AND: [
        { OR: [{ targetClass: '' }, { targetClass: user.className }] },
      ],
    },
    include: { reads: { where: { userId: user.id } } },
    orderBy: { publishedAt: 'desc' },
    take: 50,
  });
  res.json({
    items: notices.map((n) => ({
      id: n.id,
      title: n.title,
      category: n.category,
      content: n.content,
      publisher: n.publisher,
      targetRole: n.targetRole,
      publishedAt: n.publishedAt,
      read: n.reads.length > 0,
      readAt: n.reads[0]?.readAt ?? null,
    })),
    unread: notices.filter((n) => n.reads.length === 0).length,
  });
});

router.post('/notices/:id/read', async (req, res) => {
  const user = currentUser(req);
  const noticeId = String(req.params.id);
  const notice = await prisma.notice.findUnique({ where: { id: noticeId } });
  if (!notice) throw new ApiError(404, '通知不存在');
  await prisma.noticeRead.upsert({
    where: { noticeId_userId: { noticeId, userId: user.id } },
    create: { noticeId, userId: user.id },
    update: {},
  });
  res.json({ ok: true });
});

router.post('/notices/read-all', async (req, res) => {
  const user = currentUser(req);
  const notices = await prisma.notice.findMany({
    where: {
      OR: [{ targetRole: 'all' }, { targetRole: user.role }],
      reads: { none: { userId: user.id } },
    },
    select: { id: true },
  });
  await prisma.noticeRead.createMany({
    data: notices.map((n) => ({ noticeId: n.id, userId: user.id })),
    skipDuplicates: true,
  });
  res.json({ ok: true, marked: notices.length });
});

const noticeCreateSchema = z.object({
  title: z.string().min(2).max(80),
  category: z.string().min(1).max(20),
  content: z.string().min(2).max(2000),
  targetRole: z.enum(['all', 'student', 'teacher', 'admin']).default('all'),
  targetClass: z.string().max(40).default(''),
});

router.post('/notices', async (req, res) => {
  const user = currentUser(req);
  if (user.role === 'student') throw new ApiError(403, '学生无权发布通知');
  const body = noticeCreateSchema.parse(req.body);
  const notice = await prisma.notice.create({
    data: { ...body, publisher: user.name },
  });
  res.status(201).json(notice);
});

// ---------- 选课管理 ----------

router.get('/courses/open', async (req, res) => {
  const user = currentUser(req);
  const courses = await prisma.course.findMany({
    where: { elective: true },
    include: {
      teacher: { select: { name: true } },
      _count: { select: { enrollments: true } },
      enrollments: { where: { studentId: user.id }, select: { id: true } },
    },
    orderBy: { code: 'asc' },
  });
  res.json({
    items: courses.map((c) => ({
      id: c.id,
      code: c.code,
      name: c.name,
      teacher: c.teacher.name,
      semester: c.semester,
      weekday: c.weekday,
      startPeriod: c.startPeriod,
      endPeriod: c.endPeriod,
      location: c.location,
      credits: c.credits,
      capacity: c.capacity,
      enrolled: c._count.enrollments,
      mine: c.enrollments.length > 0,
    })),
  });
});

router.get('/enrollments/mine', async (req, res) => {
  const user = currentUser(req);
  const enrollments = await prisma.enrollment.findMany({
    where: { studentId: user.id },
    include: { course: { include: { teacher: { select: { name: true } } } } },
  });
  res.json({
    items: enrollments.map((e) => ({
      id: e.id,
      courseId: e.courseId,
      code: e.course.code,
      name: e.course.name,
      teacher: e.course.teacher.name,
      weekday: e.course.weekday,
      startPeriod: e.course.startPeriod,
      endPeriod: e.course.endPeriod,
      location: e.course.location,
      credits: e.course.credits,
      elective: e.course.elective,
    })),
  });
});

/** 时间冲突检测：与当前用户已选课程的周几/节次重叠即冲突 */
async function detectTimeConflict(studentId: string, course: { weekday: number; startPeriod: number; endPeriod: number; semester: string }, excludeCourseId?: string) {
  const mine = await prisma.enrollment.findMany({
    where: { studentId, course: { semester: course.semester, ...(excludeCourseId ? { id: { not: excludeCourseId } } : {}) } },
    include: { course: true },
  });
  for (const e of mine) {
    const c = e.course;
    if (c.weekday !== course.weekday) continue;
    const overlap = course.startPeriod <= c.endPeriod && c.startPeriod <= course.endPeriod;
    if (overlap) {
      return { conflict: true, with: `${c.name}（周${c.weekday} 第${c.startPeriod}-${c.endPeriod}节）` };
    }
  }
  return { conflict: false as const };
}

router.post('/enrollments', async (req, res) => {
  const user = currentUser(req);
  if (user.role !== 'student') throw new ApiError(403, '只有学生可以选课');
  const { courseId } = z.object({ courseId: z.string() }).parse(req.body);
  const course = await prisma.course.findUnique({ where: { id: courseId }, include: { _count: { select: { enrollments: true } } } });
  if (!course) throw new ApiError(404, '课程不存在');
  if (!course.elective) throw new ApiError(400, '该课程不开放自主选课');

  const existing = await prisma.enrollment.findUnique({ where: { courseId_studentId: { courseId, studentId: user.id } } });
  if (existing) throw new ApiError(400, '你已选过这门课');

  if (course._count.enrollments >= course.capacity) {
    throw new ApiError(400, `课程容量已满（${course.capacity} 人）`);
  }

  const conflict = await detectTimeConflict(user.id, course);
  if (conflict.conflict) {
    throw new ApiError(400, `时间冲突：与已选课程 ${conflict.with} 冲突`);
  }

  const enrollment = await prisma.enrollment.create({ data: { courseId, studentId: user.id } });
  res.status(201).json({ id: enrollment.id, courseName: course.name });
});

router.delete('/enrollments/:courseId', async (req, res) => {
  const user = currentUser(req);
  if (user.role !== 'student') throw new ApiError(403, '只有学生可以退课');
  const courseId = String(req.params.courseId);
  const existing = await prisma.enrollment.findUnique({ where: { courseId_studentId: { courseId, studentId: user.id } } });
  if (!existing) throw new ApiError(404, '你没有选修这门课');
  const course = await prisma.course.findUnique({ where: { id: courseId } });
  if (course && !course.elective) throw new ApiError(400, '必修课不支持退课');
  await prisma.enrollment.delete({ where: { id: existing.id } });
  res.json({ ok: true });
});

// ---------- 考试中心 ----------

router.get('/exams', async (req, res) => {
  const user = currentUser(req);
  // 学生：自己已选课程的考试；教师：自己授课的考试；管理员：全部
  let courseIds: string[] | null = null;
  if (user.role === 'student') {
    const ens = await prisma.enrollment.findMany({ where: { studentId: user.id }, select: { courseId: true } });
    courseIds = ens.map((e) => e.courseId);
  } else if (user.role === 'teacher') {
    const cs = await prisma.course.findMany({ where: { teacherId: user.id }, select: { id: true } });
    courseIds = cs.map((c) => c.id);
  }
  const exams = await prisma.exam.findMany({
    where: courseIds ? { courseId: { in: courseIds } } : {},
    include: { course: { select: { name: true, code: true, credits: true } } },
    orderBy: { examDate: 'asc' },
  });
  const now = new Date();
  res.json({
    items: exams.map((e) => ({
      id: e.id,
      name: e.name,
      courseName: e.course.name,
      courseCode: e.course.code,
      credits: e.course.credits,
      examDate: e.examDate,
      startTime: e.startTime,
      endTime: e.endTime,
      room: e.room,
      semester: e.semester,
      daysLeft: Math.ceil((e.examDate.getTime() - now.getTime()) / 86400000),
    })),
  });
});

// ---------- 场地预约 ----------

router.get('/venues', async (req, res) => {
  const venues = await prisma.venue.findMany({
    where: { enabled: true },
    include: { _count: { select: { bookings: { where: { status: 'active' } } } } },
    orderBy: { name: 'asc' },
  });
  res.json({
    items: venues.map((v) => ({
      id: v.id,
      name: v.name,
      type: v.type,
      capacity: v.capacity,
      location: v.location,
      openFrom: v.openFrom,
      openTo: v.openTo,
      activeBookings: v._count.bookings,
    })),
  });
});

router.get('/venues/:id/availability', async (req, res) => {
  const venueId = String(req.params.id);
  const date = String(req.query.date ?? '');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new ApiError(400, 'date 参数格式应为 YYYY-MM-DD');
  const bookings = await prisma.venueBooking.findMany({
    where: { venueId, date, status: 'active' },
    select: { startTime: true, endTime: true, user: { select: { name: true } } },
    orderBy: { startTime: 'asc' },
  });
  res.json({ date, booked: bookings.map((b) => ({ startTime: b.startTime, endTime: b.endTime, by: b.user.name })) });
});

const bookingSchema = z.object({
  venueId: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
  endTime: z.string().regex(/^\d{2}:\d{2}$/),
  purpose: z.string().max(100).default(''),
});

router.get('/venues/bookings/mine', async (req, res) => {
  const user = currentUser(req);
  const bookings = await prisma.venueBooking.findMany({
    where: { userId: user.id },
    include: { venue: true },
    orderBy: [{ date: 'desc' }, { startTime: 'asc' }],
    take: 50,
  });
  res.json({
    items: bookings.map((b) => ({
      id: b.id,
      venueName: b.venue.name,
      venueType: b.venue.type,
      date: b.date,
      startTime: b.startTime,
      endTime: b.endTime,
      purpose: b.purpose,
      status: b.status,
      createdAt: b.createdAt,
    })),
  });
});

router.post('/venues/bookings', async (req, res) => {
  const user = currentUser(req);
  const body = bookingSchema.parse(req.body);
  const venue = await prisma.venue.findUnique({ where: { id: body.venueId } });
  if (!venue || !venue.enabled) throw new ApiError(404, '场地不存在或已停用');
  if (body.startTime >= body.endTime) throw new ApiError(400, '结束时间必须晚于开始时间');
  if (body.startTime < venue.openFrom || body.endTime > venue.openTo) {
    throw new ApiError(400, `超出开放时间（${venue.openFrom}~${venue.openTo}）`);
  }
  // 冲突检测
  const clash = await prisma.venueBooking.findFirst({
    where: {
      venueId: body.venueId,
      date: body.date,
      status: 'active',
      startTime: { lt: body.endTime },
      endTime: { gt: body.startTime },
    },
    include: { user: { select: { name: true } } },
  });
  if (clash) {
    throw new ApiError(400, `该时段已被 ${clash.user.name} 预约（${clash.startTime}~${clash.endTime}）`);
  }
  const booking = await prisma.venueBooking.create({
    data: { ...body, userId: user.id },
  });
  res.status(201).json({ id: booking.id, venueName: venue.name });
});

router.delete('/venues/bookings/:id', async (req, res) => {
  const user = currentUser(req);
  const booking = await prisma.venueBooking.findUnique({ where: { id: String(req.params.id) } });
  if (!booking) throw new ApiError(404, '预约不存在');
  if (user.role !== 'admin' && booking.userId !== user.id) throw new ApiError(403, '只能取消自己的预约');
  await prisma.venueBooking.update({ where: { id: booking.id }, data: { status: 'cancelled' } });
  res.json({ ok: true });
});

export default router;
