import { z } from 'zod';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { queryAcademicWarnings, scoreToGpa } from './academic';
import { cacheDelPrefix, cacheGet, cacheSet } from './cache';
import { prisma } from './db';
import { searchKnowledgeWithMeta } from './knowledge';
import { recordToolCall } from './metrics';
import { yuan } from './services/card';
import {
  cancelOrder as cancelFoodOrder,
  foodOrderDto,
  listMenu as listFoodMenu,
  listMerchants as listFoodMerchants,
  myOrders as myFoodOrders,
  placeOrder as placeFoodOrder,
} from './services/food';
import {
  book,
  bookingDto,
  cancelBooking,
  listRooms,
  listSlots,
  myBookings,
  today,
} from './services/laundry';
import { createRecharge } from './services/payment';
import type { SafeUser } from './types';

export type ToolResult = { ok: true; data: unknown } | { ok: false; error: string };
export type ToolContext = { user: SafeUser };

type ToolDefinition = {
  name: string;
  label: string;
  description: string;
  write: boolean;
  schema: z.ZodTypeAny;
  execute: (args: any, ctx: ToolContext) => Promise<ToolResult>;
};

function ok(data: unknown): ToolResult {
  return { ok: true, data };
}

function fail(error: string): ToolResult {
  return { ok: false, error };
}

export function summarizeGrades(
  rows: Array<{
    score: number;
    term: string;
    course: { name: string; code: string; credits: number; teacher?: { name: string } | null };
    student: { name: string; className: string };
  }>,
) {
  const items = rows.map((row) => ({
    courseName: row.course.name,
    courseCode: row.course.code,
    credits: row.course.credits,
    teacherName: row.course.teacher?.name ?? '',
    score: row.score,
    gpa: scoreToGpa(row.score),
    term: row.term,
    studentName: row.student.name,
    className: row.student.className,
  }));

  const totalCredits = rows.reduce((sum, row) => sum + row.course.credits, 0);
  const weighted = rows.reduce((sum, row) => sum + row.score * row.course.credits, 0);
  const average = totalCredits > 0 ? Math.round((weighted / totalCredits) * 10) / 10 : null;
  const gpaCredits = rows.reduce((sum, row) => sum + scoreToGpa(row.score) * row.course.credits, 0);
  const gpa = totalCredits > 0 ? Math.round((gpaCredits / totalCredits) * 100) / 100 : null;

  return { count: rows.length, average, gpa, items };
}

export function courseDto(course: {
  id: string;
  code: string;
  name: string;
  className: string;
  semester: string;
  weekday: number;
  startPeriod: number;
  endPeriod: number;
  location: string;
  credits: number;
  teacher?: { name: string } | null;
}) {
  return {
    id: course.id,
    code: course.code,
    name: course.name,
    teacherName: course.teacher?.name ?? '',
    className: course.className,
    semester: course.semester,
    weekday: course.weekday,
    startPeriod: course.startPeriod,
    endPeriod: course.endPeriod,
    location: course.location,
    credits: course.credits,
  };
}

function makeNumber(prefix: string) {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(now.getDate()).padStart(2, '0')}`;
  const tail = String(Math.floor(1000 + Math.random() * 9000));
  return `${prefix}${ymd}${tail}`;
}

export async function nextNumber(prefix: string, exists: (number: string) => Promise<boolean>) {
  for (let i = 0; i < 5; i += 1) {
    const number = makeNumber(prefix);
    if (!(await exists(number))) return number;
  }
  return `${prefix}${Date.now()}`;
}

const leaveTypeEnum = z.enum(['病假', '事假', '公假']);
const repairCategoryEnum = z.enum(['宿舍', '教室', '实验室', '网络', '水电', '其他']);

const tools: ToolDefinition[] = [
  {
    name: 'query_schedule',
    label: '课表查询',
    description:
      '查询当前用户的课表。学生返回本人所选课程；教师返回本人任教课程；管理员返回全校课程。可按星期或课程关键词过滤。',
    write: false,
    schema: z.object({
      weekday: z.number().int().min(1).max(7).optional().describe('星期几，1 表示周一，7 表示周日'),
      keyword: z.string().optional().describe('课程名称或地点关键词'),
    }),
    async execute(args, ctx) {
      let courses;
      if (ctx.user.role === 'student') {
        const enrollments = await prisma.enrollment.findMany({
          where: { studentId: ctx.user.id },
          include: { course: { include: { teacher: true } } },
        });
        courses = enrollments.map((item) => item.course);
      } else if (ctx.user.role === 'teacher') {
        courses = await prisma.course.findMany({
          where: { teacherId: ctx.user.id },
          include: { teacher: true },
        });
      } else {
        courses = await prisma.course.findMany({ include: { teacher: true } });
      }

      const filtered = courses
        .filter((course) => (args.weekday ? course.weekday === args.weekday : true))
        .filter((course) => {
          if (!args.keyword) return true;
          const key = String(args.keyword);
          return course.name.includes(key) || course.location.includes(key) || course.code.includes(key);
        })
        .sort((a, b) => a.weekday - b.weekday || a.startPeriod - b.startPeriod)
        .map(courseDto);

      return ok({ count: filtered.length, courses: filtered });
    },
  },
  {
    name: 'query_grades',
    label: '成绩查询',
    description:
      '查询成绩。学生只能查询本人成绩；教师可查询本人任教课程下所有学生的成绩；管理员可查询全校成绩。可按课程关键词过滤。',
    write: false,
    schema: z.object({
      keyword: z.string().optional().describe('课程名称关键词'),
    }),
    async execute(args, ctx) {
      const where: any = {};
      if (ctx.user.role === 'student') where.studentId = ctx.user.id;
      if (ctx.user.role === 'teacher') where.course = { teacherId: ctx.user.id };

      const rows = await prisma.grade.findMany({
        where,
        include: { course: { include: { teacher: true } }, student: true },
      });

      const filtered = rows.filter((row) =>
        args.keyword ? row.course.name.includes(String(args.keyword)) : true,
      );
      const summary = summarizeGrades(filtered);
      return ok({ scope: ctx.user.role, ...summary });
    },
  },
  {
    name: 'query_academic_warnings',
    label: '学业预警查询',
    description:
      '查询学业预警名单与命中规则（挂科、加权 GPA 低于 2.0、学分完成率不足、单科多次不及格）。学生查看本人预警；教师查看本人任教课程学生的预警；管理员查看全校。',
    write: false,
    schema: z.object({
      level: z.enum(['high', 'medium', 'low']).optional().describe('风险等级过滤'),
      keyword: z.string().optional().describe('学生姓名或学号关键词'),
    }),
    async execute(args, ctx) {
      const result = await queryAcademicWarnings(ctx.user, {
        level: args.level,
        keyword: args.keyword,
      });
      return ok({
        ...result,
        hint:
          result.items.length > 0
            ? '以上为触发预警规则的记录，请结合建议跟进帮扶。'
            : '当前没有学生触发学业预警规则。',
      });
    },
  },
  {
    name: 'search_campus_knowledge',
    label: '校园知识检索',
    description:
      '检索学校规章制度与办事指南，例如请假规定、奖学金评定、图书馆借阅、宿舍管理、校园卡补办、教室借用、考试纪律、校园网使用。返回文档正文、标题和版本。',
    write: false,
    schema: z.object({
      query: z.string().min(1).describe('检索关键词或问题'),
    }),
    async execute(args) {
      const { hits, meta } = await searchKnowledgeWithMeta(String(args.query));
      return ok({
        count: hits.length,
        documents: hits.map((hit) => ({
          title: hit.title,
          category: hit.category,
          version: hit.version,
          content: hit.content,
          score: hit.score,
          rerankScore: hit.rerankScore,
          source: hit.vectorScore !== undefined ? 'hybrid' : 'keyword',
        })),
        retriever: meta.retriever,
        vectorStore: meta.store,
        degraded: meta.degraded,
      });
    },
  },
  {
    name: 'list_notices',
    label: '通知公告查询',
    description: '查询校园最新通知公告，可按关键词过滤标题或正文。',
    write: false,
    schema: z.object({
      keyword: z.string().optional().describe('通知关键词，例如 选课、讲座、考试'),
    }),
    async execute(args) {
      const notices = await prisma.notice.findMany({ orderBy: { publishedAt: 'desc' }, take: 20 });
      const filtered = notices
        .filter((notice) =>
          args.keyword
            ? notice.title.includes(String(args.keyword)) || notice.content.includes(String(args.keyword))
            : true,
        )
        .slice(0, 5)
        .map((notice) => ({
          title: notice.title,
          category: notice.category,
          content: notice.content,
          publishedAt: notice.publishedAt,
        }));
      return ok({ count: filtered.length, notices: filtered });
    },
  },
  {
    name: 'list_leave_requests',
    label: '请假记录查询',
    description:
      '查询请假申请。学生返回本人申请；教师返回本人任教课程下的学生申请；管理员返回全部申请。可按状态过滤。',
    write: false,
    schema: z.object({
      status: z.enum(['pending', 'approved', 'rejected']).optional().describe('审批状态'),
    }),
    async execute(args, ctx) {
      const where: any = {};
      if (ctx.user.role === 'student') where.studentId = ctx.user.id;
      if (ctx.user.role === 'teacher') where.course = { teacherId: ctx.user.id };
      if (args.status) where.status = args.status;

      const leaves = await prisma.leaveRequest.findMany({
        where,
        include: { student: true, course: true, reviewer: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });

      return ok({
        count: leaves.length,
        leaves: leaves.map((leave) => ({
          number: leave.number,
          studentName: leave.student.name,
          courseName: leave.course?.name ?? '未指定课程',
          type: leave.type,
          startDate: leave.startDate,
          endDate: leave.endDate,
          reason: leave.reason,
          status: leave.status,
          reviewComment: leave.reviewComment,
          reviewerName: leave.reviewer?.name ?? '',
        })),
      });
    },
  },
  {
    name: 'create_leave_request',
    label: '提交请假申请',
    description:
      '学生提交请假申请。必须在用户明确要求提交请假后调用，缺少课程、类型、起止日期或事由时先追问，不要编造。提交后状态为待审批。',
    write: false,
    schema: z.object({
      courseName: z.string().optional().describe('请假的课程名称，可留空表示不限定课程'),
      type: leaveTypeEnum.describe('请假类型：病假、事假或公假'),
      startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '开始日期格式应为 YYYY-MM-DD'),
      endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '结束日期格式应为 YYYY-MM-DD'),
      reason: z.string().min(2, '请假事由至少 2 个字').describe('请假事由'),
    }),
    async execute(args, ctx) {
      if (ctx.user.role !== 'student') return fail('只有学生账号可以提交请假申请');
      if (args.endDate < args.startDate) return fail('结束日期不能早于开始日期');

      let courseId: string | null = null;
      if (args.courseName) {
        const enrollments = await prisma.enrollment.findMany({
          where: { studentId: ctx.user.id },
          include: { course: true },
        });
        const keyword = String(args.courseName);
        const matched = enrollments
          .map((item) => item.course)
          .filter(
            (course) =>
              course.name.includes(keyword) ||
              keyword.includes(course.name) ||
              course.code.toLowerCase() === keyword.toLowerCase(),
          );

        if (matched.length === 0) {
          return fail(
            `未找到课程「${keyword}」。可选课程：${enrollments.map((item) => item.course.name).join('、')}`,
          );
        }
        if (matched.length > 1) {
          return fail(`匹配到多门课程，请补充完整名称：${matched.map((course) => course.name).join('、')}`);
        }
        courseId = matched[0].id;
      }

      const number = await nextNumber('QJ', async (value) =>
        Boolean(await prisma.leaveRequest.findUnique({ where: { number: value } })),
      );

      const leave = await prisma.leaveRequest.create({
        data: {
          number,
          studentId: ctx.user.id,
          courseId,
          type: args.type,
          startDate: args.startDate,
          endDate: args.endDate,
          reason: args.reason,
          status: 'pending',
        },
        include: { course: true },
      });

      await prisma.audit.create({
        data: {
          userId: ctx.user.id,
          action: 'leave.create',
          target: leave.number,
          detail: `${args.type} ${args.startDate}~${args.endDate}`,
        },
      });

      return ok({
        number: leave.number,
        type: leave.type,
        courseName: leave.course?.name ?? '未指定课程',
        startDate: leave.startDate,
        endDate: leave.endDate,
        reason: leave.reason,
        status: leave.status,
        statusLabel: '待审批',
      });
    },
  },
  {
    name: 'list_repair_tickets',
    label: '报修记录查询',
    description: '查询报修工单。学生和教师返回本人提交的工单，管理员返回全部工单。',
    write: false,
    schema: z.object({}),
    async execute(_args, ctx) {
      const where = ctx.user.role === 'admin' ? {} : { reporterId: ctx.user.id };
      const tickets = await prisma.repairTicket.findMany({
        where,
        include: { reporter: true },
        orderBy: { createdAt: 'desc' },
        take: 20,
      });

      const statusLabel: Record<string, string> = {
        pending: '待受理',
        processing: '处理中',
        resolved: '已解决',
      };

      return ok({
        count: tickets.length,
        tickets: tickets.map((ticket) => ({
          number: ticket.number,
          location: ticket.location,
          category: ticket.category,
          description: ticket.description,
          status: ticket.status,
          statusLabel: statusLabel[ticket.status] ?? ticket.status,
          reporterName: ticket.reporter.name,
          handlerComment: ticket.handlerComment,
          createdAt: ticket.createdAt,
        })),
      });
    },
  },
  {
    name: 'create_repair_ticket',
    label: '提交报修工单',
    description:
      '提交校园设施报修工单。必须在用户明确要求报修后调用；地点、类别、故障描述缺一不可，缺少时先追问。提交后状态为待受理。',
    write: false,
    schema: z.object({
      location: z.string().min(2, '报修地点至少 2 个字').describe('具体地点，例如 A3-402 宿舍、B204 教室'),
      category: repairCategoryEnum.describe('故障类别'),
      description: z.string().min(4, '故障描述至少 4 个字').describe('故障现象'),
    }),
    async execute(args, ctx) {
      const number = await nextNumber('BX', async (value) =>
        Boolean(await prisma.repairTicket.findUnique({ where: { number: value } })),
      );

      const ticket = await prisma.repairTicket.create({
        data: {
          number,
          reporterId: ctx.user.id,
          location: args.location,
          category: args.category,
          description: args.description,
          status: 'pending',
        },
      });

      await prisma.audit.create({
        data: {
          userId: ctx.user.id,
          action: 'repair.create',
          target: ticket.number,
          detail: `${args.location} ${args.category}`,
        },
      });

      return ok({
        number: ticket.number,
        location: ticket.location,
        category: ticket.category,
        description: ticket.description,
        status: ticket.status,
        statusLabel: '待受理',
        hint: '后勤人员受理后会更新处理进度，可在报修工单页面查看。',
      });
    },
  },
  {
    name: 'read_memory',
    label: '读取个人偏好',
    description: '读取当前用户主动保存的长期偏好，例如称呼、常驻校区。仅用于措辞，不作为业务事实。',
    write: false,
    schema: z.object({}),
    async execute(_args, ctx) {
      const memories = await prisma.memory.findMany({
        where: { userId: ctx.user.id },
        orderBy: { updatedAt: 'desc' },
      });
      return ok({ count: memories.length, memories: memories.map((item) => ({ key: item.key, value: item.value })) });
    },
  },
  {
    name: 'query_course_stats',
    label: '课程统计分析',
    description:
      '查询课程维度的成绩统计，包括平均分、及格率、绩点分布。教师和管理员可查任意课程；学生仅可查本人选修课程。',
    write: false,
    schema: z.object({
      courseName: z.string().optional().describe('课程名称关键词'),
    }),
    async execute(args, ctx) {
      const where: any = {};
      if (ctx.user.role === 'student') {
        const enrollments = await prisma.enrollment.findMany({ where: { studentId: ctx.user.id } });
        where.courseId = { in: enrollments.map((e) => e.courseId) };
      } else if (ctx.user.role === 'teacher') {
        where.course = { teacherId: ctx.user.id };
      }
      if (args.courseName) where.course = { ...where.course, name: { contains: String(args.courseName) } };

      const grades = await prisma.grade.findMany({
        where,
        include: { course: { include: { teacher: true } } },
      });

      const byCourse: Record<string, { course: any; scores: number[] }> = {};
      for (const g of grades) {
        const key = g.course.id;
        const bucket = byCourse[key] ?? { course: g.course, scores: [] as number[] };
        bucket.scores.push(g.score);
        byCourse[key] = bucket;
      }

      const items = Object.values(byCourse).map(({ course, scores }) => {
        const total = scores.length;
        const sum = scores.reduce((a, b) => a + b, 0);
        const avg = total > 0 ? Math.round((sum / total) * 10) / 10 : 0;
        const pass = scores.filter((s) => s >= 60).length;
        const passRate = total > 0 ? Math.round((pass / total) * 1000) / 10 : 0;
        const excellent = scores.filter((s) => s >= 90).length;
        const fail = scores.filter((s) => s < 60).length;
        return {
          courseName: course.name,
          courseCode: course.code,
          teacherName: course.teacher?.name ?? '',
          credits: course.credits,
          total,
          avg,
          passRate,
          excellent,
          fail,
          highest: total > 0 ? Math.max(...scores) : 0,
          lowest: total > 0 ? Math.min(...scores) : 0,
        };
      });

      items.sort((a, b) => b.total - a.total);
      return ok({ count: items.length, items });
    },
  },
  {
    name: 'query_leave_stats',
    label: '请假统计分析',
    description:
      '查询请假统计，按类型、课程、学生分布。学生只能查本人；教师查本人课程；管理员查全校。',
    write: false,
    schema: z.object({
      by: z.enum(['type', 'course', 'status']).optional().default('type').describe('统计维度'),
    }),
    async execute(args, ctx) {
      const where: any = {};
      if (ctx.user.role === 'student') where.studentId = ctx.user.id;
      if (ctx.user.role === 'teacher') where.course = { teacherId: ctx.user.id };

      const leaves = await prisma.leaveRequest.findMany({
        where,
        include: { course: true, student: true },
      });

      const dim = String(args.by ?? 'type');
      const buckets: Record<string, number> = {};
      for (const leave of leaves) {
        const key =
          dim === 'type'
            ? leave.type
            : dim === 'course'
              ? leave.course?.name ?? '未指定课程'
              : leave.status;
        buckets[key] = (buckets[key] ?? 0) + 1;
      }

      const items = Object.entries(buckets)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);

      const pending = leaves.filter((l) => l.status === 'pending').length;
      return ok({ total: leaves.length, pending, dimension: dim, items });
    },
  },
  {
    name: 'query_repair_stats',
    label: '报修统计分析',
    description:
      '查询报修工单统计，按类别或状态分布；管理员可看全校，其他角色只能看自己提交的工单。',
    write: false,
    schema: z.object({
      by: z.enum(['category', 'status']).optional().default('category').describe('统计维度'),
    }),
    async execute(args, ctx) {
      const where = ctx.user.role === 'admin' ? {} : { reporterId: ctx.user.id };
      const tickets = await prisma.repairTicket.findMany({ where });

      const dim = String(args.by ?? 'category');
      const buckets: Record<string, number> = {};
      for (const t of tickets) {
        const key = dim === 'category' ? t.category : t.status;
        buckets[key] = (buckets[key] ?? 0) + 1;
      }
      const items = Object.entries(buckets)
        .map(([name, count]) => ({ name, count }))
        .sort((a, b) => b.count - a.count);

      const statusMap: Record<string, string> = { pending: '待受理', processing: '处理中', resolved: '已解决' };
      const itemsLabeled = items.map((it) => ({
        ...it,
        label: dim === 'status' ? statusMap[it.name] ?? it.name : it.name,
      }));

      return ok({ total: tickets.length, dimension: dim, items: itemsLabeled });
    },
  },
  {
    name: 'query_teacher_info',
    label: '教师信息查询',
    description: '查询教师基本信息与任教课程。可按教师姓名关键词搜索。',
    write: false,
    schema: z.object({
      keyword: z.string().min(1).describe('教师姓名或课程名称关键词'),
    }),
    async execute(args) {
      const keyword = String(args.keyword);
      const courses = await prisma.course.findMany({
        where: {
          OR: [
            { teacher: { name: { contains: keyword } } },
            { name: { contains: keyword } },
            { code: { contains: keyword } },
          ],
        },
        include: { teacher: true },
      });

      const teacherMap = new Map<string, { teacher: any; courses: any[] }>();
      for (const c of courses) {
        if (!c.teacher) continue;
        const bucket = teacherMap.get(c.teacher.id) ?? { teacher: c.teacher, courses: [] };
        bucket.courses.push({ name: c.name, code: c.code, className: c.className });
        teacherMap.set(c.teacher.id, bucket);
      }

      const items = [...teacherMap.values()].map(({ teacher, courses }) => ({
        name: teacher.name,
        username: teacher.username,
        role: teacher.role,
        college: teacher.college,
        className: teacher.className,
        studentNo: teacher.studentNo,
        teacherNo: teacher.teacherNo,
        courseCount: courses.length,
        courses,
      }));

      return ok({ keyword, count: items.length, items });
    },
  },
  {
    name: 'query_exam_schedule',
    label: '考试安排查询',
    description:
      '查询考试安排。优先返回考试中心的真实考试数据（当前用户相关的课程考试），并附带近期考试相关通知。',
    write: false,
    schema: z.object({
      keyword: z.string().optional().describe('考试相关关键词'),
    }),
    async execute(args, ctx) {
      let courseIds: string[] | null = null;
      if (ctx.user.role === 'student') {
        const ens = await prisma.enrollment.findMany({ where: { studentId: ctx.user.id }, select: { courseId: true } });
        courseIds = ens.map((e) => e.courseId);
      } else if (ctx.user.role === 'teacher') {
        const cs = await prisma.course.findMany({ where: { teacherId: ctx.user.id }, select: { id: true } });
        courseIds = cs.map((c) => c.id);
      }
      const exams = await prisma.exam.findMany({
        where: {
          examDate: { gte: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) },
          ...(courseIds ? { courseId: { in: courseIds } } : {}),
          ...(args.keyword ? { course: { name: { contains: String(args.keyword) } } } : {}),
        },
        include: { course: { select: { name: true, code: true } } },
        orderBy: { examDate: 'asc' },
        take: 10,
      });

      const notices = await prisma.notice.findMany({
        where: {
          OR: [{ title: { contains: '考试' } }, { content: { contains: '考试' } }],
        },
        orderBy: { publishedAt: 'desc' },
        take: 3,
      });

      return ok({
        exams: exams.map((e) => ({
          course: e.course.name,
          name: e.name,
          date: e.examDate.toISOString().slice(0, 10),
          time: `${e.startTime}~${e.endTime}`,
          room: e.room,
          semester: e.semester,
          daysLeft: Math.ceil((e.examDate.getTime() - Date.now()) / 86400000),
        })),
        examNotices: notices.map((n) => ({ title: n.title, publishedAt: n.publishedAt })),
        hint: exams.length > 0 ? '以上为考试中心的真实安排数据。' : '近期没有与你相关的考试安排。',
      });
    },
  },

  {
    name: 'enroll_course',
    label: '选课',
    description: '为当前学生选一门开放选课的课程。自动校验容量和时间冲突，失败会返回原因。',
    write: false,
    schema: z.object({
      courseCode: z.string().describe('课程代码，例如 CS301'),
    }),
    async execute(args, ctx) {
      if (ctx.user.role !== 'student') return fail('只有学生可以选课');
      const course = await prisma.course.findUnique({
        where: { code: String(args.courseCode) },
        include: { _count: { select: { enrollments: true } } },
      });
      if (!course) return fail(`未找到课程 ${args.courseCode}`);
      if (!course.elective) return fail(`「${course.name}」不开放自主选课`);

      const existing = await prisma.enrollment.findUnique({
        where: { courseId_studentId: { courseId: course.id, studentId: ctx.user.id } },
      });
      if (existing) return fail(`你已经选过「${course.name}」`);
      if (course._count.enrollments >= course.capacity) return fail(`「${course.name}」容量已满（${course.capacity} 人）`);

      const mine = await prisma.enrollment.findMany({
        where: { studentId: ctx.user.id, course: { semester: course.semester } },
        include: { course: true },
      });
      for (const e of mine) {
        const c = e.course;
        if (c.weekday === course.weekday && course.startPeriod <= c.endPeriod && c.startPeriod <= course.endPeriod) {
          return fail(`时间冲突：与你已选的「${c.name}」（周${c.weekday} 第${c.startPeriod}-${c.endPeriod}节）冲突`);
        }
      }

      await prisma.enrollment.create({ data: { courseId: course.id, studentId: ctx.user.id } });
      return ok({ enrolled: true, course: course.name, teacher: undefined, schedule: `周${course.weekday} 第${course.startPeriod}-${course.endPeriod}节 @ ${course.location}` });
    },
  },

  {
    name: 'drop_course',
    label: '退课',
    description: '退掉当前学生已选的一门选修课（必修课不可退）。',
    write: false,
    schema: z.object({
      courseCode: z.string().describe('课程代码'),
    }),
    async execute(args, ctx) {
      if (ctx.user.role !== 'student') return fail('只有学生可以退课');
      const course = await prisma.course.findUnique({ where: { code: String(args.courseCode) } });
      if (!course) return fail(`未找到课程 ${args.courseCode}`);
      const existing = await prisma.enrollment.findUnique({
        where: { courseId_studentId: { courseId: course.id, studentId: ctx.user.id } },
      });
      if (!existing) return fail(`你没有选修「${course.name}」`);
      if (!course.elective) return fail(`「${course.name}」是必修课，不支持退课`);
      await prisma.enrollment.delete({ where: { id: existing.id } });
      return ok({ dropped: true, course: course.name });
    },
  },

  {
    name: 'book_venue',
    label: '场地预约',
    description: '预约教室/自习室/体育场馆。自动检测时段冲突和开放时间。',
    write: false,
    schema: z.object({
      venueName: z.string().describe('场地名称关键词，例如「自习室」「体育馆」'),
      date: z.string().describe('日期 YYYY-MM-DD'),
      startTime: z.string().describe('开始时间 HH:MM，例如 14:00'),
      endTime: z.string().describe('结束时间 HH:MM，例如 16:00'),
      purpose: z.string().optional().describe('用途'),
    }),
    async execute(args, ctx) {
      const venue = await prisma.venue.findFirst({
        where: { enabled: true, name: { contains: String(args.venueName) } },
      });
      if (!venue) {
        const all = await prisma.venue.findMany({ where: { enabled: true }, select: { name: true } });
        return fail(`未找到包含「${args.venueName}」的场地。可用场地：${all.map((v) => v.name).join('、')}`);
      }
      const startTime = String(args.startTime);
      const endTime = String(args.endTime);
      if (startTime >= endTime) return fail('结束时间必须晚于开始时间');
      if (startTime < venue.openFrom || endTime > venue.openTo) {
        return fail(`超出「${venue.name}」开放时间（${venue.openFrom}~${venue.openTo}）`);
      }
      const clash = await prisma.venueBooking.findFirst({
        where: {
          venueId: venue.id,
          date: String(args.date),
          status: 'active',
          startTime: { lt: endTime },
          endTime: { gt: startTime },
        },
        include: { user: { select: { name: true } } },
      });
      if (clash) return fail(`该时段已被 ${clash.user.name} 预约（${clash.startTime}~${clash.endTime}）`);

      const booking = await prisma.venueBooking.create({
        data: {
          venueId: venue.id,
          userId: ctx.user.id,
          date: String(args.date),
          startTime,
          endTime,
          purpose: String(args.purpose ?? ''),
        },
      });
      return ok({ booked: true, bookingId: booking.id, venue: venue.name, date: args.date, time: `${startTime}~${endTime}` });
    },
  },

  // ---------- 校园卡与洗衣房（LangChain 工具） ----------

  {
    name: 'get_my_card',
    label: '校园卡余额查询',
    description: '查询当前用户的校园卡余额、状态与最近消费/充值记录。',
    write: false,
    schema: z.object({}),
    async execute(_args, ctx) {
      const card = await prisma.campusCard.findUnique({
        where: { userId: ctx.user.id },
        include: { transactions: { orderBy: { createdAt: 'desc' }, take: 10 } },
      });
      if (!card) return ok({ exists: false, balanceYuan: '0.00', hint: '尚未开通校园卡，可先充值开通。' });
      return ok({
        exists: true,
        balanceCents: card.balanceCents,
        balanceYuan: yuan(card.balanceCents),
        status: card.status,
        transactions: card.transactions.map((item) => ({
          type: item.type,
          amountYuan: yuan(item.amountCents),
          memo: item.memo,
          balanceAfterYuan: yuan(item.balanceAfter),
          createdAt: item.createdAt,
        })),
      });
    },
  },
  {
    name: 'recharge_card',
    label: '校园卡充值下单',
    description:
      '为当前用户创建校园卡充值订单并返回支付链接。必须在用户明确说明充值金额后调用；订单创建不等于到账，付款完成需以订单状态为准。',
    write: false,
    schema: z.object({
      amountYuan: z.number().min(1).max(2000).describe('充值金额（元），1-2000'),
    }),
    async execute(args, ctx) {
      const payment = await createRecharge(ctx.user.id, Math.round(Number(args.amountYuan) * 100));
      return ok({
        orderNo: payment.order.orderNo,
        amountYuan: payment.order.amountYuan,
        status: payment.order.status,
        payUrl: payment.payUrl,
        expiresAt: payment.expiresAt,
        hint: '订单已创建但尚未到账，请打开支付链接完成付款；未付款可取消订单。',
      });
    },
  },
  {
    name: 'list_laundry_machines',
    label: '洗衣房设备查询',
    description: '查询洗衣房与设备列表，包含位置、设备编号、类型（洗衣机/烘干机）、单价与状态。',
    write: false,
    schema: z.object({
      keyword: z.string().optional().describe('洗衣房名称或楼栋关键词'),
    }),
    async execute(args) {
      const rooms = await listRooms();
      const matched = args.keyword
        ? rooms.filter((room) => room.name.includes(String(args.keyword)) || room.building.includes(String(args.keyword)))
        : rooms;
      return ok({ count: matched.length, rooms: matched });
    },
  },
  {
    name: 'list_laundry_slots',
    label: '洗衣时段查询',
    description: '查询某台洗衣设备某一天的可预约整点时段，默认今天。',
    write: false,
    schema: z.object({
      machineCode: z.string().describe('设备编号，例如 W-01'),
      date: z.string().optional().describe('日期 YYYY-MM-DD，默认今天'),
    }),
    async execute(args, ctx) {
      const day = args.date ? String(args.date) : today();
      return ok(await listSlots(String(args.machineCode), day, ctx.user.id));
    },
  },
  {
    name: 'book_laundry',
    label: '预约洗衣设备',
    description:
      '预约洗衣设备时段并从校园卡扣费。需要设备编号、日期与整点开始时间；时段冲突或余额不足会返回原因。',
    write: false,
    schema: z.object({
      machineCode: z.string().describe('设备编号，例如 W-01'),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, '日期格式应为 YYYY-MM-DD'),
      startHour: z.number().int().min(0).max(23).describe('开始时间（整点小时）'),
    }),
    async execute(args, ctx) {
      const booking = await book(ctx.user.id, String(args.machineCode), String(args.date), Number(args.startHour));
      return ok({
        booking: bookingDto(booking),
        hint: '预约已生效并完成扣费，可在洗衣房页面查看或取消。',
      });
    },
  },
  {
    name: 'cancel_laundry_booking',
    label: '取消洗衣预约',
    description: '取消当前用户自己的洗衣预约，费用原路退回校园卡。',
    write: false,
    schema: z.object({
      bookingId: z.string().min(1).describe('预约编号'),
    }),
    async execute(args, ctx) {
      const booking = await cancelBooking(ctx.user.id, String(args.bookingId));
      return ok({ booking: bookingDto(booking), hint: `${yuan(booking.priceCents)} 元已退回校园卡。` });
    },
  },
  {
    name: 'list_my_bookings',
    label: '我的洗衣预约',
    description: '查询当前用户的洗衣预约记录（含生效中与已取消）。',
    write: false,
    schema: z.object({}),
    async execute(_args, ctx) {
      const bookings = await myBookings(ctx.user.id);
      return ok({ count: bookings.length, bookings: bookings.map(bookingDto) });
    },
  },

  // ---------- 校内点餐与外卖 ----------

  {
    name: 'list_food_merchants',
    label: '食堂档口查询',
    description: '查询校内食堂档口/商户列表，包含位置、营业时间以及当前是否营业中。',
    write: false,
    schema: z.object({
      keyword: z.string().optional().describe('档口名称或位置关键词'),
    }),
    async execute(args) {
      const merchants = await listFoodMerchants(args.keyword ? String(args.keyword) : undefined);
      return ok({ count: merchants.length, merchants });
    },
  },
  {
    name: 'list_food_menu',
    label: '菜品菜单查询',
    description:
      '查询指定档口的在售菜品、价格、分类与库存。下单前必须先调用本工具拿到 dishId。',
    write: false,
    schema: z.object({
      merchant: z.string().min(1).describe('档口 ID 或档口名称'),
      keyword: z.string().optional().describe('菜品关键词，例如 面、奶茶'),
    }),
    async execute(args) {
      return ok(await listFoodMenu(String(args.merchant), args.keyword ? String(args.keyword) : undefined));
    },
  },
  {
    name: 'place_food_order',
    label: '校内点餐下单',
    description:
      '为当前用户下单点餐并从校园卡扣款。必须先用 list_food_menu 获取 dishId；一单只能选同一档口的菜品。' +
      'deliveryMode 为 PICKUP（到店自取）或 DELIVERY（校内配送到宿舍），配送必须提供 address。',
    write: true,
    schema: z.object({
      merchantId: z.string().min(1).describe('档口 ID'),
      items: z
        .array(
          z.object({
            dishId: z.string().min(1).describe('菜品 ID'),
            quantity: z.number().int().min(1).max(20).describe('数量'),
          }),
        )
        .min(1)
        .max(10)
        .describe('菜品明细'),
      deliveryMode: z.enum(['PICKUP', 'DELIVERY']).describe('PICKUP=到店自取，DELIVERY=校内配送'),
      address: z.string().optional().describe('送达地址，配送时必填，例如 梅园1号楼305'),
      remark: z.string().optional().describe('备注，例如 少辣、不要香菜'),
    }),
    async execute(args, ctx) {
      const order = await placeFoodOrder(ctx.user.id, {
        merchantId: String(args.merchantId),
        items: args.items,
        deliveryMode: args.deliveryMode,
        address: args.address ? String(args.address) : undefined,
        remark: args.remark ? String(args.remark) : undefined,
      });
      return ok({
        order: foodOrderDto(order),
        hint:
          order.deliveryMode === 'DELIVERY'
            ? '订单已创建并完成扣款，商家备餐后将配送至填写的地址。'
            : `订单已创建并完成扣款，取餐码 ${order.pickupCode}，请到档口自取。`,
      });
    },
  },
  {
    name: 'cancel_food_order',
    label: '取消点餐订单',
    description: '取消当前用户自己尚未开始制作的点餐订单，餐费原路退回校园卡。',
    write: false,
    schema: z.object({
      orderId: z.string().min(1).describe('订单 ID'),
    }),
    async execute(args, ctx) {
      const order = await cancelFoodOrder(ctx.user.id, String(args.orderId));
      return ok({ order: foodOrderDto(order), hint: `${yuan(order.totalCents)} 元已退回校园卡。` });
    },
  },
  {
    name: 'list_my_food_orders',
    label: '我的点餐订单',
    description: '查询当前用户的点餐/外卖订单，含备餐中、配送中、已完成与已取消。',
    write: false,
    schema: z.object({}),
    async execute(_args, ctx) {
      const orders = await myFoodOrders(ctx.user.id);
      return ok({ count: orders.length, orders: orders.map(foodOrderDto) });
    },
  },
];

export const toolMap = new Map(tools.map((tool) => [tool.name, tool]));
export const allToolNames = tools.map((tool) => tool.name);

export function toolJsonSchema(tool: ToolDefinition) {
  return zodToJsonSchema(tool.schema, { $refStrategy: 'none', target: 'openAi' }) as Record<string, unknown>;
}

export function modelToolDefinitions(enabled: string[]) {
  return tools
    .filter((tool) => enabled.includes(tool.name))
    .map((tool) => ({
      type: 'function' as const,
      function: {
        name: tool.name,
        description: tool.description,
        parameters: toolJsonSchema(tool),
      },
    }));
}

const TOOL_POLICY_CACHE_KEY = 'tools:policies';

export async function getToolPolicies() {
  const cached = await cacheGet<ReturnType<typeof buildPolicies>>(TOOL_POLICY_CACHE_KEY);
  if (cached) return cached;

  const policies = await prisma.toolPolicy.findMany();
  const map = new Map(policies.map((policy) => [policy.name, policy.enabled]));
  const items = buildPolicies(map);
  await cacheSet(TOOL_POLICY_CACHE_KEY, items, 15);
  return items;
}

function buildPolicies(map: Map<string, boolean>) {
  return tools.map((tool) => ({
    name: tool.name,
    label: tool.label,
    description: tool.description,
    write: tool.write,
    enabled: map.get(tool.name) ?? true,
  }));
}

export async function invalidateToolPolicyCache() {
  await cacheDelPrefix(TOOL_POLICY_CACHE_KEY);
}

export async function getEnabledToolNames() {
  const policies = await getToolPolicies();
  return policies.filter((policy) => policy.enabled).map((policy) => policy.name);
}

export async function runTool(name: string, rawArgs: unknown, user: SafeUser): Promise<ToolResult> {
  const finish = (result: ToolResult): ToolResult => {
    recordToolCall(name, result.ok);
    return result;
  };

  const tool = toolMap.get(name);
  if (!tool) return finish(fail(`未知工具「${name}」`));

  const policy = await prisma.toolPolicy.findUnique({ where: { name } });
  if (policy && !policy.enabled) return finish(fail(`工具「${tool.label}」已被管理员停用，当前无法调用`));

  const rawObject =
    rawArgs && typeof rawArgs === 'object' && !Array.isArray(rawArgs) ? (rawArgs as Record<string, unknown>) : {};
  // 部分模型（如 qwen2.5）会给可选参数显式传 null，这里统一剔除，避免误判参数不合法
  const parsedArgs = Object.fromEntries(
    Object.entries(rawObject).filter(([, value]) => value !== null && value !== undefined),
  );
  const parsed = tool.schema.safeParse(parsedArgs);
  if (!parsed.success) {
    const message = parsed.error.issues.map((issue) => issue.message).join('；');
    return finish(fail(`参数不合法：${message}`));
  }

  try {
    return finish(await tool.execute(parsed.data, { user }));
  } catch (error) {
    return finish(fail(error instanceof Error ? error.message : '工具执行失败'));
  }
}
