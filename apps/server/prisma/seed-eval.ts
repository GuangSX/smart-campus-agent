/**
 * 评测用例种子（幂等）：按问句唯一性补齐用例元数据。
 * 运行：npx tsx prisma/seed-eval.ts
 */
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

type CaseSeed = {
  name: string;
  input: string;
  expectedTool: string;
  expectedKeywords: string;
  category: string;
  role: 'student' | 'teacher' | 'admin';
};

const cases: CaseSeed[] = [
  {
    name: '课表查询',
    input: '我明天有什么课',
    expectedTool: 'query_schedule',
    expectedKeywords: '节',
    category: '教务',
    role: 'student',
  },
  {
    name: '学期成绩',
    input: '帮我查一下这学期成绩',
    expectedTool: 'query_grades',
    expectedKeywords: '分',
    category: '教务',
    role: 'student',
  },
  {
    name: '绩点查询',
    input: '我的绩点是多少',
    expectedTool: 'query_grades',
    expectedKeywords: '',
    category: '教务',
    role: 'student',
  },
  {
    name: '期末考试安排',
    input: '什么时候期末考试',
    expectedTool: 'query_exam_schedule',
    expectedKeywords: '考试',
    category: '教务',
    role: 'student',
  },
  {
    name: '学业预警',
    input: '我有没有学业预警',
    expectedTool: 'query_academic_warnings',
    expectedKeywords: '预警',
    category: '教务',
    role: 'student',
  },
  {
    name: '教师信息',
    input: '王强老师的办公室在哪里',
    expectedTool: 'query_teacher_info',
    expectedKeywords: '',
    category: '教务',
    role: 'student',
  },
  {
    name: '请假材料',
    input: '请假需要提交什么材料',
    expectedTool: 'search_campus_knowledge',
    expectedKeywords: '请假',
    category: '学工',
    role: 'student',
  },
  {
    name: '奖学金政策',
    input: '怎么申请国家奖学金',
    expectedTool: 'search_campus_knowledge',
    expectedKeywords: '奖学金',
    category: '学工',
    role: 'student',
  },
  {
    name: '我的请假记录',
    input: '我提交过哪些请假申请',
    expectedTool: 'list_leave_requests',
    expectedKeywords: '请假',
    category: '学工',
    role: 'student',
  },
  {
    name: '报修进度',
    input: '我的报修工单处理到哪一步了',
    expectedTool: 'list_repair_tickets',
    expectedKeywords: '报修',
    category: '后勤',
    role: 'student',
  },
  {
    name: '报修流程',
    input: '宿舍空调坏了报修需要填写哪些信息',
    expectedTool: 'search_campus_knowledge',
    expectedKeywords: '报修',
    category: '后勤',
    role: 'student',
  },
  {
    name: '最新通知',
    input: '最近有什么通知',
    expectedTool: 'list_notices',
    expectedKeywords: '',
    category: '通用',
    role: 'student',
  },
  {
    name: '图书馆规则',
    input: '图书馆一次能借几本书',
    expectedTool: 'search_campus_knowledge',
    expectedKeywords: '图书馆',
    category: '通用',
    role: 'student',
  },
  {
    name: '教师视角课表',
    input: '我这周要上哪些课',
    expectedTool: 'query_schedule',
    expectedKeywords: '节',
    category: '教务',
    role: 'teacher',
  },
  {
    name: '教师审批待办',
    input: '有哪些学生请假申请待我审批',
    expectedTool: 'list_leave_requests',
    expectedKeywords: '请假',
    category: '学工',
    role: 'teacher',
  },
];

async function main() {
  let created = 0;
  let updated = 0;

  for (const item of cases) {
    const exists = await prisma.evalCase.findFirst({ where: { input: item.input } });
    if (exists) {
      await prisma.evalCase.update({
        where: { id: exists.id },
        data: {
          name: item.name,
          expectedTool: item.expectedTool,
          expectedKeywords: item.expectedKeywords,
          category: item.category,
          role: item.role,
        },
      });
      updated += 1;
    } else {
      await prisma.evalCase.create({ data: { ...item, enabled: true } });
      created += 1;
    }
  }

  console.log(`[seed-eval] 用例新增 ${created} 条，更新 ${updated} 条，共 ${cases.length} 条`);
}

main()
  .catch((error) => {
    console.error(error);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
