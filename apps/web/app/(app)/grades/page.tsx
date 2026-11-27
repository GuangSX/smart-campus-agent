"use client";

import { useEffect, useMemo, useState } from "react";
import { GraduationCap, Search, TrendingUp, Award, BookOpen } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { roleLabel, type GradeSummary } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatCard, cx } from "@/components/ui";

type GradeItem = GradeSummary["items"][number];

function scoreTone(score: number) {
  if (score >= 90) return "text-emerald-600 bg-emerald-50 ring-emerald-200";
  if (score >= 80) return "text-indigo-600 bg-indigo-50 ring-indigo-200";
  if (score >= 60) return "text-amber-600 bg-amber-50 ring-amber-200";
  return "text-rose-600 bg-rose-50 ring-rose-200";
}

/** 单门课程的汇总指标：人数、平均分、平均绩点、及格率。 */
function courseStats(rows: GradeItem[]) {
  const students = new Set(rows.map((row) => row.studentName)).size;
  const avgScore = rows.length ? Math.round((rows.reduce((sum, row) => sum + row.score, 0) / rows.length) * 10) / 10 : null;
  const avgGpa = rows.length ? Math.round((rows.reduce((sum, row) => sum + row.gpa, 0) / rows.length) * 100) / 100 : null;
  const passRate = rows.length ? Math.round((rows.filter((row) => row.score >= 60).length / rows.length) * 100) : 0;
  return { students, avgScore, avgGpa, passRate };
}

/** 按课程代码分组，组内保存该课程的学生成绩。 */
function groupByCourse(rows: GradeItem[]) {
  const map = new Map<string, { code: string; name: string; credits: number; rows: GradeItem[] }>();
  for (const item of rows) {
    const group = map.get(item.courseCode);
    if (group) group.rows.push(item);
    else map.set(item.courseCode, { code: item.courseCode, name: item.courseName, credits: item.credits, rows: [item] });
  }
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name, "zh-CN"));
}

export default function GradesPage() {
  const { user } = useAuth();
  const [data, setData] = useState<GradeSummary | null>(null);
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<GradeSummary>("/grades")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  }, []);

  const items = useMemo(() => {
    if (!data) return [];
    const key = keyword.trim();
    if (!key) return data.items;
    return data.items.filter(
      (item) => item.courseName.includes(key) || item.teacherName.includes(key) || item.studentName.includes(key),
    );
  }, [data, keyword]);

  /** 教师视角：按课程分组，每门课下挂该课程的学生成绩。 */
  const courseGroups = useMemo(() => groupByCourse(items), [items]);

  /** 任教课程清单：不受搜索过滤影响，始终展示全部课程。 */
  const allCourses = useMemo(() => groupByCourse(data?.items ?? []), [data]);

  if (loading) return <LoadingBlock text="正在加载成绩…" />;
  if (!data) return <ErrorBanner message={error || "暂无成绩数据"} />;

  const totalCredits = data.items.reduce((sum, item) => sum + item.credits, 0);
  const isManager = user?.role === "teacher" || user?.role === "admin";
  const courseCount = new Set(data.items.map((item) => item.courseCode)).size;
  const studentCount = new Set(data.items.map((item) => item.studentName)).size;

  return (
    <div>
      <PageHeader
        title={user?.role === "student" ? "我的成绩" : user?.role === "teacher" ? "我的任教课程" : "课程成绩"}
        description={
          user?.role === "student"
            ? "展示本人本学期课程成绩与绩点"
            : user?.role === "teacher"
              ? "查看本人任教课程、各课程学生成绩与平均分、平均绩点、及格率"
              : "全校学生成绩视图"
        }
        action={<Badge tone="brand">{roleLabel[user?.role ?? "student"]}</Badge>}
      />

      <ErrorBanner message={error} />

      {user?.role === "teacher" ? (
        <Card className="mb-5 px-4 py-3.5">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-slate-800">我的任教课程</p>
            <span className="text-[11px] text-slate-400">共 {allCourses.length} 门</span>
          </div>
          {allCourses.length === 0 ? (
            <p className="mt-3 text-[11px] text-slate-400">暂无任教课程</p>
          ) : (
            <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
              {allCourses.map((group) => (
                <div
                  key={group.code}
                  className="flex items-center justify-between rounded-md border border-slate-100 px-3 py-2"
                >
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium text-slate-800">{group.name}</p>
                    <p className="mt-0.5 text-[10px] text-slate-400">
                      {group.code} · {group.credits} 学分
                    </p>
                  </div>
                  <span className="ml-2 shrink-0 text-[11px] text-slate-500">{group.rows.length} 人</span>
                </div>
              ))}
            </div>
          )}
        </Card>
      ) : (
        <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {isManager ? (
            <>
              <StatCard
                label="全校平均分"
                value={data.average ?? "—"}
                hint="按学分加权计算"
                icon={<TrendingUp className="h-5 w-5" />}
                accent="indigo"
              />
              <StatCard label="平均绩点" value={data.gpa ?? "—"} hint="4.0 制" icon={<Award className="h-5 w-5" />} accent="emerald" />
              <StatCard label="课程数量" value={courseCount} hint="按课程去重" icon={<BookOpen className="h-5 w-5" />} accent="sky" />
              <StatCard label="涉及学生" value={studentCount} hint="按学生去重" icon={<GraduationCap className="h-5 w-5" />} accent="amber" />
            </>
          ) : (
            <>
              <StatCard
                label="加权平均分"
                value={data.average ?? "—"}
                hint="按学分加权计算"
                icon={<TrendingUp className="h-5 w-5" />}
                accent="indigo"
              />
              <StatCard label="平均绩点" value={data.gpa ?? "—"} hint="4.0 制" icon={<Award className="h-5 w-5" />} accent="emerald" />
              <StatCard label="课程数量" value={data.count} hint="含全部已录入成绩" icon={<BookOpen className="h-5 w-5" />} accent="sky" />
              <StatCard label="总学分" value={totalCredits} hint="当前筛选前统计" icon={<GraduationCap className="h-5 w-5" />} accent="amber" />
            </>
          )}
        </div>
      )}

      <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3">
        <p className="text-xs font-semibold text-slate-800">
          {user?.role === "teacher" ? "任课课程与成绩" : "成绩明细"}
        </p>
        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder={
              user?.role === "teacher" ? "按课程或学生搜索" : isManager ? "按课程、教师或学生搜索" : "按课程或教师搜索"
            }
            className="w-full rounded-md border border-slate-200 py-2 pl-8 pr-3 text-xs outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
          />
        </div>
      </Card>

      {user?.role === "teacher" ? (
        courseGroups.length === 0 ? (
          <EmptyState icon={<GraduationCap className="h-10 w-10" />} title="暂无任教课程成绩" description="学生成绩录入后会按课程显示在这里。" />
        ) : (
          <div className="space-y-4">
            {courseGroups.map((group) => {
              // 课程指标始终基于该课程的全部成绩，不受搜索过滤影响。
              const full = allCourses.find((course) => course.code === group.code);
              const stats = courseStats(full?.rows ?? group.rows);
              return (
                <Card key={group.code} className="overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/50 px-4 py-3">
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        {group.name}
                        <span className="ml-2 text-[11px] font-normal text-slate-400">
                          {group.code} · {group.credits} 学分
                        </span>
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-400">{stats.students} 名学生</p>
                    </div>
                    <div className="flex flex-wrap items-center gap-4 text-[11px] text-slate-400">
                      <span>
                        平均分 <b className="ml-1 text-sm font-semibold text-slate-800">{stats.avgScore ?? "—"}</b>
                      </span>
                      <span>
                        平均绩点 <b className="ml-1 text-sm font-semibold text-slate-800">{stats.avgGpa ?? "—"}</b>
                      </span>
                      <span>
                        及格率 <b className="ml-1 text-sm font-semibold text-slate-800">{stats.passRate}%</b>
                      </span>
                    </div>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[560px] text-left text-xs">
                      <thead>
                        <tr className="text-[11px] text-slate-400">
                          <th className="px-4 py-2.5 font-medium">学生</th>
                          <th className="px-4 py-2.5 font-medium">班级</th>
                          <th className="px-4 py-2.5 font-medium">学期</th>
                          <th className="px-4 py-2.5 font-medium">成绩</th>
                          <th className="px-4 py-2.5 font-medium">绩点</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {group.rows.map((row, index) => (
                          <tr key={`${row.studentName}-${row.term}-${index}`} className="transition hover:bg-slate-50/60">
                            <td className="px-4 py-3 font-medium text-slate-800">{row.studentName}</td>
                            <td className="px-4 py-3 text-slate-600">{row.className}</td>
                            <td className="px-4 py-3 text-[11px] text-slate-500">{row.term}</td>
                            <td className="px-4 py-3">
                              <span
                                className={cx(
                                  "inline-flex min-w-10 justify-center rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset",
                                  scoreTone(row.score),
                                )}
                              >
                                {row.score}
                              </span>
                            </td>
                            <td className="px-4 py-3 text-slate-600">{row.gpa.toFixed(1)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : (
        <Card className="overflow-hidden">
          {items.length === 0 ? (
            <EmptyState icon={<GraduationCap className="h-10 w-10" />} title="暂无成绩记录" description="成绩录入后会显示在这里。" />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-left text-xs">
                <thead>
                  <tr className="bg-slate-50/70 text-[11px] text-slate-400">
                    <th className="px-4 py-2.5 font-medium">课程</th>
                    {isManager ? <th className="px-4 py-2.5 font-medium">学生</th> : null}
                    <th className="px-4 py-2.5 font-medium">教师</th>
                    <th className="px-4 py-2.5 font-medium">学分</th>
                    <th className="px-4 py-2.5 font-medium">成绩</th>
                    <th className="px-4 py-2.5 font-medium">绩点</th>
                    <th className="px-4 py-2.5 font-medium">学期</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((item, index) => (
                    <tr key={`${item.courseCode}-${item.studentName}-${index}`} className="transition hover:bg-slate-50/60">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-800">{item.courseName}</p>
                        <p className="mt-0.5 text-[10px] text-slate-400">{item.courseCode}</p>
                      </td>
                      {isManager ? (
                        <td className="px-4 py-3">
                          <p className="text-slate-700">{item.studentName}</p>
                          <p className="mt-0.5 text-[10px] text-slate-400">{item.className}</p>
                        </td>
                      ) : null}
                      <td className="px-4 py-3 text-slate-600">{item.teacherName}</td>
                      <td className="px-4 py-3 text-slate-600">{item.credits}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2">
                          <span className={cx("inline-flex min-w-10 justify-center rounded-md px-1.5 py-0.5 font-semibold ring-1 ring-inset", scoreTone(item.score))}>
                            {item.score}
                          </span>
                          <div className="hidden h-1.5 w-16 overflow-hidden rounded-full bg-slate-100 sm:block">
                            <div
                              className={cx(
                                "h-full rounded-full",
                                item.score >= 90 ? "bg-emerald-500" : item.score >= 60 ? "bg-indigo-500" : "bg-rose-500",
                              )}
                              style={{ width: `${Math.min(100, item.score)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{item.gpa.toFixed(1)}</td>
                      <td className="px-4 py-3 text-[11px] text-slate-500">{item.term}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <p className="mt-4 text-[11px] text-slate-400">成绩为课堂模拟数据，GPA 按 4.0 制区间换算。</p>
    </div>
  );
}
