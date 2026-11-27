"use client";

import { useEffect, useMemo, useState } from "react";
import { AlertTriangle, GraduationCap, ShieldCheck, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AcademicWarningItem, AcademicWarningResult, WarningLevel } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatCard, cx } from "@/components/ui";

const levelMeta: Record<WarningLevel, { label: string; tone: "danger" | "warning" | "info"; bar: string; text: string }> = {
  high: { label: "高风险", tone: "danger", bar: "bg-rose-500", text: "text-rose-600" },
  medium: { label: "中风险", tone: "warning", bar: "bg-amber-500", text: "text-amber-600" },
  low: { label: "低风险", tone: "info", bar: "bg-sky-500", text: "text-sky-600" },
};

const filters: Array<{ value: "" | WarningLevel; label: string }> = [
  { value: "", label: "全部" },
  { value: "high", label: "高风险" },
  { value: "medium", label: "中风险" },
  { value: "low", label: "低风险" },
];

function WarningCard({ item }: { item: AcademicWarningItem }) {
  const meta = levelMeta[item.level];
  const creditRate = item.totalCredits > 0 ? Math.round((item.earnedCredits / item.totalCredits) * 100) : 0;

  return (
    <Card className="overflow-hidden">
      <div className={cx("h-1 w-full", meta.bar)} />
      <div className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-full bg-slate-100 text-sm font-semibold text-slate-600">
              {item.studentName.slice(0, 1)}
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-900">{item.studentName}</p>
              <p className="mt-0.5 text-[11px] text-slate-400">
                {item.studentNo}
                {item.className ? ` · ${item.className}` : ""}
              </p>
            </div>
          </div>
          <Badge tone={meta.tone}>
            <AlertTriangle className="h-3 w-3" />
            {meta.label}
          </Badge>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-3">
          <div className="rounded-md bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] text-slate-400">加权 GPA</p>
            <p className={cx("mt-0.5 text-lg font-semibold", item.gpa !== null && item.gpa < 2 ? meta.text : "text-slate-800")}>
              {item.gpa ?? "—"}
            </p>
          </div>
          <div className="rounded-md bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] text-slate-400">加权平均分</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-800">{item.average ?? "—"}</p>
          </div>
          <div className="rounded-md bg-slate-50 px-3 py-2.5">
            <p className="text-[10px] text-slate-400">学分完成率</p>
            <p className="mt-0.5 text-lg font-semibold text-slate-800">{creditRate}%</p>
          </div>
        </div>

        <div className="mt-4">
          <p className="text-[11px] font-semibold text-slate-700">命中规则</p>
          <ul className="mt-2 space-y-1.5">
            {item.rules.map((rule) => (
              <li key={rule.code} className="flex items-start gap-2 text-xs">
                <span className={cx("mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full", levelMeta[rule.level].bar)} />
                <div>
                  <span className="font-medium text-slate-700">{rule.label}</span>
                  <span className="ml-1.5 text-slate-500">{rule.detail}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>

        {item.failedCourses.length > 0 ? (
          <div className="mt-4 flex flex-wrap gap-1.5">
            {item.failedCourses.map((course) => (
              <span
                key={`${course.courseCode}-${course.term}`}
                className="rounded-md bg-rose-50 px-2 py-1 text-[11px] text-rose-600 ring-1 ring-inset ring-rose-100"
              >
                {course.courseName} · {course.score} 分 · {course.term}
              </span>
            ))}
          </div>
        ) : null}

        <div className="mt-4 rounded-md bg-indigo-50/60 px-3.5 py-3">
          <p className="text-[11px] font-semibold text-indigo-700">帮扶建议</p>
          <ul className="mt-1.5 space-y-1">
            {item.suggestions.map((text) => (
              <li key={text} className="text-[11px] leading-relaxed text-indigo-900/80">
                · {text}
              </li>
            ))}
          </ul>
        </div>
      </div>
    </Card>
  );
}

export default function WarningsPage() {
  const { user } = useAuth();
  const [data, setData] = useState<AcademicWarningResult | null>(null);
  const [level, setLevel] = useState<"" | WarningLevel>("");
  const [keyword, setKeyword] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<AcademicWarningResult>("/academic/warnings")
      .then(setData)
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  }, []);

  const items = useMemo(() => {
    if (!data) return [];
    const key = keyword.trim();
    return data.items.filter((item) => {
      if (level && item.level !== level) return false;
      if (!key) return true;
      return item.studentName.includes(key) || item.studentNo.includes(key) || item.className.includes(key);
    });
  }, [data, level, keyword]);

  if (loading) return <LoadingBlock text="正在计算学业预警…" />;
  if (!data) return <ErrorBanner message={error || "暂无预警数据"} />;

  const isStudent = user?.role === "student";

  return (
    <div>
      <PageHeader
        title={isStudent ? "我的学业预警" : "学业预警"}
        description={
          isStudent
            ? "基于挂科、加权 GPA、学分完成率与单科多次不及格自动判定风险等级"
            : user?.role === "teacher"
              ? "仅统计本人任教课程范围内学生的预警情况"
              : "全校学生学业风险视图，按风险等级排序"
        }
        action={<Badge tone="brand">规则引擎</Badge>}
      />

      <ErrorBanner message={error} />

      <div className="mb-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="高风险" value={data.summary.high} hint="建议两周内介入帮扶" icon={<AlertTriangle className="h-5 w-5" />} accent="amber" />
        <StatCard label="中风险" value={data.summary.medium} hint="需持续关注" icon={<GraduationCap className="h-5 w-5" />} accent="indigo" />
        <StatCard label="低风险" value={data.summary.low} hint="轻度提醒" icon={<ShieldCheck className="h-5 w-5" />} accent="sky" />
        <StatCard label="涉及学生" value={data.summary.students} hint="触发至少一条规则" icon={<Users className="h-5 w-5" />} accent="emerald" />
      </div>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex gap-1.5">
          {filters.map((item) => (
            <button
              key={item.value || "all"}
              onClick={() => setLevel(item.value)}
              className={cx(
                "rounded-full px-3 py-1.5 text-[11px] font-medium transition",
                level === item.value ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-inset ring-slate-200 hover:bg-slate-50",
              )}
            >
              {item.label}
            </button>
          ))}
        </div>
        {!isStudent ? (
          <input
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
            placeholder="搜索学生姓名、学号或班级"
            className="w-full rounded-md border border-slate-200 py-2 px-3 text-xs outline-none transition focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100 sm:w-64"
          />
        ) : null}
      </div>

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ShieldCheck className="h-10 w-10" />}
            title={isStudent ? "你目前不在预警名单中" : "当前筛选下没有预警记录"}
            description={
              isStudent
                ? "保持当前学习状态，如有成绩波动可随时咨询学业导师。"
                : "可调整风险等级或搜索条件后重试。"
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          {items.map((item) => (
            <WarningCard key={item.studentId} item={item} />
          ))}
        </div>
      )}

      <p className="mt-4 text-[11px] text-slate-400">
        预警规则：加权 GPA &lt; 2.0、存在挂科、学分完成率低于 70%、单科多次不及格、加权平均分低于 70。风险等级取命中规则的最高级别。
      </p>
    </div>
  );
}
