import { prisma } from './db';
import type { Role } from './types';

/**
 * 学业预警引擎。
 *
 * 规则可解释、可复现：挂科 / 加权 GPA 偏低 / 学分完成率不足 / 单科多次不及格 / 加权平均分偏低。
 * 风险等级取命中规则中的最高等级，并输出每条规则的依据与建议。
 */

export type WarningLevel = 'high' | 'medium' | 'low';

export const warningLevelLabel: Record<WarningLevel, string> = {
  high: '高风险',
  medium: '中风险',
  low: '低风险',
};

const LEVEL_RANK: Record<WarningLevel, number> = { low: 1, medium: 2, high: 3 };

export function scoreToGpa(score: number) {
  if (score >= 90) return 4;
  if (score >= 85) return 3.7;
  if (score >= 82) return 3.3;
  if (score >= 78) return 3;
  if (score >= 75) return 2.7;
  if (score >= 72) return 2.3;
  if (score >= 68) return 2;
  if (score >= 64) return 1.5;
  if (score >= 60) return 1;
  return 0;
}

export type WarningRule = {
  code: string;
  label: string;
  detail: string;
  level: WarningLevel;
};

export type FailedCourse = {
  courseName: string;
  courseCode: string;
  score: number;
  credits: number;
  term: string;
  teacherName: string;
};

export type AcademicWarningItem = {
  studentId: string;
  studentName: string;
  studentNo: string;
  className: string;
  gpa: number | null;
  average: number | null;
  totalCredits: number;
  earnedCredits: number;
  level: WarningLevel;
  levelLabel: string;
  rules: WarningRule[];
  suggestions: string[];
  failedCourses: FailedCourse[];
};

export type AcademicWarningResult = {
  scope: Role;
  summary: { students: number; high: number; medium: number; low: number };
  matched: number;
  items: AcademicWarningItem[];
};

const RULE_SUGGESTIONS: Record<string, string> = {
  fail: '尽快联系任课教师确认补考或重修安排，优先重修不及格课程',
  gpa: '预约学业导师做一次成绩诊断，制定本学期提分计划',
  credit: '核对培养方案学分要求，优先补齐不及格学分',
  repeat: '与辅导员沟通该课程的学习困难，申请学业帮扶或调整修读计划',
  average: '保持课堂出勤，关注平时分与作业完成质量',
};

type GradeRow = {
  score: number;
  term: string;
  course: { code: string; name: string; credits: number; teacher: { name: string } | null };
  student: { id: string; name: string; studentNo: string | null; className: string };
};

function round(value: number, digits: number) {
  const factor = 10 ** digits;
  return Math.round(value * factor) / factor;
}

function evaluateStudent(student: GradeRow['student'], rows: GradeRow[]): AcademicWarningItem | null {
  const totalCredits = rows.reduce((sum, row) => sum + row.course.credits, 0);
  const weighted = rows.reduce((sum, row) => sum + row.score * row.course.credits, 0);
  const gpaCredits = rows.reduce((sum, row) => sum + scoreToGpa(row.score) * row.course.credits, 0);
  const average = totalCredits > 0 ? round(weighted / totalCredits, 1) : null;
  const gpa = totalCredits > 0 ? round(gpaCredits / totalCredits, 2) : null;

  const failed = rows.filter((row) => row.score < 60);
  const failedCredits = failed.reduce((sum, row) => sum + row.course.credits, 0);
  const earnedCredits = totalCredits - failedCredits;

  const rules: WarningRule[] = [];

  if (failed.length > 0) {
    rules.push({
      code: 'fail',
      label: `挂科 ${failed.length} 门`,
      detail: `不及格课程：${failed.map((row) => `${row.course.name}（${row.score} 分）`).join('、')}，累计 ${failedCredits} 学分`,
      level: failedCredits >= 6 || failed.length >= 2 ? 'high' : 'medium',
    });
  }

  if (gpa !== null && gpa < 2) {
    rules.push({
      code: 'gpa',
      label: `加权 GPA ${gpa.toFixed(2)}`,
      detail: '低于 2.0 的学业预警线',
      level: gpa < 1.5 ? 'high' : 'medium',
    });
  }

  if (totalCredits > 0) {
    const rate = earnedCredits / totalCredits;
    if (rate < 0.7) {
      rules.push({
        code: 'credit',
        label: `学分完成率 ${Math.round(rate * 100)}%`,
        detail: `已取得 ${earnedCredits}/${totalCredits} 学分`,
        level: rate < 0.5 ? 'high' : 'medium',
      });
    }
  }

  const failCountByCourse = new Map<string, number>();
  for (const row of failed) {
    failCountByCourse.set(row.course.code, (failCountByCourse.get(row.course.code) ?? 0) + 1);
  }
  const repeated = [...failCountByCourse.entries()].filter(([, count]) => count >= 2);
  if (repeated.length > 0) {
    rules.push({
      code: 'repeat',
      label: `单科多次不及格 ${repeated.length} 门`,
      detail: repeated.map(([code, count]) => `${code} 连续 ${count} 次不及格`).join('、'),
      level: 'high',
    });
  }

  if (average !== null && average < 70) {
    rules.push({
      code: 'average',
      label: `加权平均分 ${average}`,
      detail: '低于 70 分',
      level: 'low',
    });
  }

  if (rules.length === 0) return null;

  const level = rules.reduce<WarningLevel>(
    (current, rule) => (LEVEL_RANK[rule.level] > LEVEL_RANK[current] ? rule.level : current),
    'low',
  );

  const suggestions = [...new Set(rules.map((rule) => RULE_SUGGESTIONS[rule.code]).filter(Boolean))];
  if (level === 'high') suggestions.push('建议两周内与辅导员面谈，纳入重点帮扶名单');
  if (level === 'medium') suggestions.push('关注后续考试与作业，必要时申请学业辅导');

  return {
    studentId: student.id,
    studentName: student.name,
    studentNo: student.studentNo ?? '',
    className: student.className,
    gpa,
    average,
    totalCredits,
    earnedCredits,
    level,
    levelLabel: warningLevelLabel[level],
    rules,
    suggestions,
    failedCourses: failed
      .sort((a, b) => a.score - b.score)
      .map((row) => ({
        courseName: row.course.name,
        courseCode: row.course.code,
        score: row.score,
        credits: row.course.credits,
        term: row.term,
        teacherName: row.course.teacher?.name ?? '',
      })),
  };
}

/** 按角色确定数据范围：学生本人、教师任教课程、管理员全校。 */
export async function queryAcademicWarnings(
  user: { id: string; role: Role },
  options: { level?: string; keyword?: string; className?: string } = {},
): Promise<AcademicWarningResult> {
  const where: any = {};
  if (user.role === 'student') where.studentId = user.id;
  else if (user.role === 'teacher') where.course = { teacherId: user.id };
  else where.student = { role: 'student' };

  const rows = (await prisma.grade.findMany({
    where,
    include: {
      course: { include: { teacher: { select: { name: true } } } },
      student: true,
    },
  })) as unknown as GradeRow[];

  const groups = new Map<string, { student: GradeRow['student']; rows: GradeRow[] }>();
  for (const row of rows) {
    const bucket = groups.get(row.student.id) ?? { student: row.student, rows: [] };
    bucket.rows.push(row);
    groups.set(row.student.id, bucket);
  }

  const all = [...groups.values()]
    .map((group) => evaluateStudent(group.student, group.rows))
    .filter((item): item is AcademicWarningItem => item !== null)
    .sort((a, b) => {
      const rankDiff = LEVEL_RANK[b.level] - LEVEL_RANK[a.level];
      if (rankDiff !== 0) return rankDiff;
      return (a.gpa ?? 99) - (b.gpa ?? 99);
    });

  const level = options.level ?? '';
  const keyword = (options.keyword ?? '').trim();
  const className = (options.className ?? '').trim();

  const items = all.filter((item) => {
    if (level && item.level !== level) return false;
    if (className && item.className !== className) return false;
    if (keyword) {
      return (
        item.studentName.includes(keyword) ||
        item.studentNo.includes(keyword) ||
        item.className.includes(keyword)
      );
    }
    return true;
  });

  return {
    scope: user.role,
    summary: {
      students: all.length,
      high: all.filter((item) => item.level === 'high').length,
      medium: all.filter((item) => item.level === 'medium').length,
      low: all.filter((item) => item.level === 'low').length,
    },
    matched: items.length,
    items,
  };
}
