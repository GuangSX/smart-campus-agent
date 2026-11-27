/**
 * 扩展种子数据（对齐 PRD 阶段 0/1）：
 *  - 选修课（elective=true，含小容量课用于演示容量校验）
 *  - 考试安排（Exam）
 *  - 场地（Venue）
 *  - 定向通知（Notice targetRole/targetClass）
 *  - 新工具策略（enroll_course / drop_course / book_venue）
 * 幂等：可重复执行。
 */
import { PrismaClient } from '@prisma/client';
import { allToolNames } from '../src/tools';

const prisma = new PrismaClient();

async function main() {
  const semester = '2026-2027学年第一学期';
  const teachers = await prisma.user.findMany({ where: { role: 'teacher' }, orderBy: { username: 'asc' } });
  const teacher = (i: number) => teachers[i % teachers.length]?.id ?? teachers[0]?.id ?? '';

  // 1) 选修课（新增 3 门；AR101 设计思维与创新改为选修）
  const electives = [
    { code: 'AI401', name: '人工智能导论', teacherIdx: 0, weekday: 2, startPeriod: 5, endPeriod: 6, location: 'A201', credits: 2, capacity: 3 },
    { code: 'WD401', name: 'Web 全栈开发实践', teacherIdx: 1, weekday: 4, startPeriod: 5, endPeriod: 6, location: '实验楼B305', credits: 2, capacity: 40 },
    { code: 'DS401', name: '数据可视化', teacherIdx: 2, weekday: 1, startPeriod: 7, endPeriod: 8, location: 'C303', credits: 2, capacity: 35 },
  ];
  for (const c of electives) {
    await prisma.course.upsert({
      where: { code: c.code },
      create: {
        code: c.code, name: c.name, teacherId: teacher(c.teacherIdx),
        className: '跨班级选修', semester, weekday: c.weekday,
        startPeriod: c.startPeriod, endPeriod: c.endPeriod,
        location: c.location, credits: c.credits, capacity: c.capacity, elective: true,
      },
      update: { elective: true, capacity: c.capacity },
    });
  }
  await prisma.course.updateMany({ where: { code: 'AR101' }, data: { elective: true, capacity: 30 } });
  console.log('✓ 选修课');

  // 2) 考试安排：为现有课程生成期末考试
  const courses = await prisma.course.findMany({ where: { semester } });
  const examBase = new Date('2027-01-05T00:00:00+08:00');
  const rooms = ['A101', 'A102', 'B201', 'B202', 'C301', 'D101', 'D102', '实验楼201'];
  let ei = 0;
  for (const course of courses) {
    const existing = await prisma.exam.findFirst({ where: { courseId: course.id, name: '期末考试' } });
    if (existing) continue;
    const examDate = new Date(examBase.getTime() + (ei % 5) * 24 * 60 * 60 * 1000);
    await prisma.exam.create({
      data: {
        courseId: course.id,
        name: '期末考试',
        examDate,
        startTime: ei % 2 === 0 ? '09:00' : '14:00',
        endTime: ei % 2 === 0 ? '11:00' : '16:00',
        room: rooms[ei % rooms.length],
        semester,
      },
    });
    ei += 1;
  }
  console.log(`✓ 考试安排 ${ei} 场`);

  // 3) 场地
  const venues = [
    { name: '3号教学楼 201 教室', type: 'classroom', capacity: 60, location: '3号教学楼2层' },
    { name: '图书馆三楼自习室 A 区', type: 'study', capacity: 40, location: '图书馆3层' },
    { name: '图书馆三楼自习室 B 区', type: 'study', capacity: 40, location: '图书馆3层' },
    { name: '体育馆羽毛球馆 1 号场', type: 'sports', capacity: 4, location: '体育馆1层', openFrom: '09:00', openTo: '21:00' },
    { name: '体育馆篮球全场', type: 'sports', capacity: 12, location: '体育馆2层', openFrom: '09:00', openTo: '21:00' },
    { name: '行政楼 305 会议室', type: 'meeting', capacity: 20, location: '行政楼3层', openFrom: '08:30', openTo: '18:00' },
  ];
  for (const v of venues) {
    const existing = await prisma.venue.findFirst({ where: { name: v.name } });
    if (existing) continue;
    await prisma.venue.create({ data: v });
  }
  console.log('✓ 场地');

  // 4) 定向通知
  const targetedNotices = [
    { title: '【学生】期末考试周自习室延长开放', category: '教务', content: '期末考试周（1月5日-1月9日）图书馆自习室延长至 23:00 关闭，请同学们合理安排复习时间。', targetRole: 'student', publisher: '教务处' },
    { title: '【教师】期末成绩录入截止提醒', category: '教务', content: '请各位任课教师于 1 月 20 日前在教务系统完成本学期成绩录入，逾期将影响学生绩点计算。', targetRole: 'teacher', publisher: '教务处' },
    { title: '场地预约系统上线试运行', category: '后勤', content: '教室、自习室、体育场馆现已支持在线预约，可在「场地预约」页面或直接对智能助手说「帮我预约明天下午的自习室」。', targetRole: 'all', publisher: '后勤管理处' },
    { title: '选修课选课通道已开启', category: '教务', content: '本学期开放《人工智能导论》《Web 全栈开发实践》《数据可视化》《设计思维与创新》四门选修课，容量有限先到先得。选课入口：选课管理页面或智能助手。', targetRole: 'student', publisher: '教务处' },
  ];
  for (const n of targetedNotices) {
    const existing = await prisma.notice.findFirst({ where: { title: n.title } });
    if (existing) continue;
    await prisma.notice.create({ data: n });
  }
  console.log('✓ 定向通知');

  // 5) 新工具策略
  for (const name of allToolNames) {
    await prisma.toolPolicy.upsert({ where: { name }, create: { name, enabled: true }, update: {} });
  }
  console.log(`✓ 工具策略（共 ${allToolNames.length} 个工具）`);
}

main()
  .catch((e) => { console.error(e); process.exit(1); })
  .finally(() => prisma.$disconnect());
