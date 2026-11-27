"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bell,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Clock3,
  ListChecks,
  Megaphone,
  Sparkles,
  TrendingUp,
  Wrench,
} from "lucide-react";
import { api, formatDateTime, formatDuration, runStatusMap } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { roleLabel, type ModelInfo, type Overview } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, StatCard } from "@/components/ui";

const quickLinks = [
  { href: "/chat", title: "智能助手", desc: "用自然语言办理校园事务", icon: Sparkles, tone: "indigo" },
  { href: "/leaves", title: "请假审批", desc: "提交或审批课程请假", icon: ClipboardCheck, tone: "amber" },
  { href: "/repairs", title: "报修工单", desc: "宿舍与教学设施报修", icon: Wrench, tone: "sky" },
  { href: "/knowledge", title: "校园知识库", desc: "制度与办事指南检索", icon: BookOpen, tone: "violet" },
];

const quickTone: Record<string, string> = {
  indigo: "border-indigo-200 bg-indigo-50 text-indigo-700",
  amber: "border-amber-200 bg-amber-50 text-amber-700",
  sky: "border-sky-200 bg-sky-50 text-sky-700",
  emerald: "border-emerald-200 bg-emerald-50 text-emerald-700",
  violet: "border-violet-200 bg-violet-50 text-violet-700",
  rose: "border-rose-200 bg-rose-50 text-rose-700",
};

export default function DashboardPage() {
  const { user } = useAuth();
  const [data, setData] = useState<Overview | null>(null);
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [overview, modelInfo] = await Promise.all([
        api<Overview>("/overview"),
        api<ModelInfo>("/models"),
      ]);
      setData(overview);
      setModel(modelInfo);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  if (loading) return <LoadingBlock text="正在加载工作概览…" />;
  if (!data) return <ErrorBanner message={error || "暂无数据"} />;

  const maxTrend = Math.max(1, ...data.trend.map((item) => item.count));
  const stats = data.stats;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="font-display text-[23px] leading-tight tracking-[0.02em] text-slate-900 md:text-[28px]">
            {user ? `${user.name}，你好` : "工作概览"}
          </h1>
          <p className="mt-2 flex flex-wrap items-center gap-2 text-[13px] text-slate-500">
            今天有 {stats.pendingTasks} 项待办需要关注
            <Badge tone="brand">{user ? roleLabel[user.role] : ""}</Badge>
            {model ? (
              <Badge tone={model.mode === "deepseek" ? "success" : "warning"}>
                {model.mode === "deepseek" ? "DeepSeek 已连接" : "规则演示模式"}
              </Badge>
            ) : null}
          </p>
        </div>
        <Link
          href="/chat"
          className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-4 py-2.5 text-[13px] font-medium text-white transition hover:bg-indigo-700"
        >
          <Sparkles className="h-4 w-4" />
          向智校助手提问
        </Link>
      </div>

      <ErrorBanner message={error} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="今日智能体任务"
          value={stats.todayRuns}
          hint={`累计 ${stats.totalRuns} 个`}
          icon={<Activity className="h-5 w-5" />}
          accent="indigo"
        />
        <StatCard
          label="任务完成率"
          value={stats.completionRate === null ? "—" : `${stats.completionRate}%`}
          hint={`已完成 ${stats.completedRuns} 个任务`}
          icon={<CheckCircle2 className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          label="待办事项"
          value={stats.pendingTasks}
          hint={`待审批请假 ${stats.pendingLeaves} · 未解决报修 ${stats.openTickets}`}
          icon={<ListChecks className="h-5 w-5" />}
          accent="amber"
        />
        <StatCard
          label="未读通知"
          value={stats.unreadNotices}
          hint="去通知中心查看"
          icon={<Bell className="h-5 w-5" />}
          accent="sky"
        />
        <StatCard
          label="平均处理耗时"
          value={formatDuration(stats.avgDurationMs)}
          hint="不含执行中的任务"
          icon={<Clock3 className="h-5 w-5" />}
          accent="sky"
        />
      </div>

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-5 flex items-center justify-between">
            <div>
              <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">近 7 天任务趋势</h2>
              <p className="mt-0.5 text-[11px] text-slate-400">按 Asia/Shanghai 日期统计，受最近 100 条样本限制</p>
            </div>
            <TrendingUp className="h-4 w-4 text-indigo-500" />
          </div>

          <div className="flex h-44 items-end gap-2.5">
            {data.trend.map((item) => (
              <div key={item.date} className="flex flex-1 flex-col items-center gap-2">
                <div className="flex w-full flex-1 items-end">
                  <div
                    className="group relative w-full rounded-t-sm bg-indigo-500/85 transition-colors hover:bg-indigo-600"
                    style={{ height: `${Math.max(6, (item.count / maxTrend) * 100)}%` }}
                    title={`${item.date}：${item.count} 个任务`}
                  >
                    <span className="absolute -top-6 left-1/2 -translate-x-1/2 rounded bg-slate-900 px-1.5 py-0.5 text-[10px] text-white opacity-0 transition group-hover:opacity-100">
                      {item.count}
                    </span>
                  </div>
                </div>
                <span className="text-[10px] text-slate-400">{item.date}</span>
              </div>
            ))}
          </div>
        </Card>

        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Megaphone className="h-4 w-4 text-amber-500" />
              最新通知
            </h2>
            <Link href="/notices" className="text-[11px] text-indigo-600 hover:underline">
              全部
            </Link>
          </div>
          {data.notices.length === 0 ? (
            <EmptyState title="暂无通知" description="学校发布新通知后会显示在这里。" />
          ) : (
            <ul className="space-y-3">
              {data.notices.map((notice) => (
                <li key={notice.id} className="border-b border-slate-100 pb-3 last:border-0 last:pb-0">
                  <div className="flex items-start justify-between gap-3">
                    <p className="text-xs font-medium leading-relaxed text-slate-700">{notice.title}</p>
                    <Badge tone="neutral">{notice.category}</Badge>
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">
                    {new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" }).format(
                      new Date(notice.publishedAt),
                    )}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>

      {data.upcomingExams && data.upcomingExams.length > 0 ? (
        <Card className="p-5">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <CalendarClock className="h-4 w-4 text-rose-500" />
              近期考试
            </h2>
            <Link href="/exams" className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline">
              考试中心 <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {data.upcomingExams.map((exam) => (
              <div key={exam.id} className="rounded-md border border-slate-200 px-4 py-3">
                <p className="text-xs font-semibold text-slate-800">{exam.courseName}</p>
                <p className="mt-1 text-[11px] text-slate-500">
                  {exam.name} · {new Intl.DateTimeFormat("zh-CN", { month: "2-digit", day: "2-digit" }).format(new Date(exam.examDate))} {exam.startTime} · {exam.room}
                </p>
              </div>
            ))}
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">最近任务</h2>
            <Link href="/runs" className="inline-flex items-center gap-1 text-[11px] text-indigo-600 hover:underline">
              查看全部 <ArrowUpRight className="h-3 w-3" />
            </Link>
          </div>

          {data.recentRuns.length === 0 ? (
            <EmptyState
              icon={<Sparkles className="h-9 w-9" />}
              title="还没有执行记录"
              description="去智能助手试着问一句「我这周的课表是什么」"
              action={
                <Link href="/chat" className="text-xs font-medium text-indigo-600 hover:underline">
                  开始第一次对话
                </Link>
              }
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recentRuns.map((run) => {
                const status = runStatusMap[run.status] ?? { label: run.status, tone: "neutral" as const };
                return (
                  <div key={run.id} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                    <div className="min-w-0">
                      <p className="truncate text-xs font-medium text-slate-700">{run.input}</p>
                      <p className="mt-0.5 text-[10px] text-slate-400">
                        {formatDateTime(run.createdAt)} · {run.model} · {formatDuration(run.durationMs)}
                      </p>
                    </div>
                    <Badge tone={status.tone}>{status.label}</Badge>
                  </div>
                );
              })}
            </div>
          )}
        </Card>

        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-1">
          {quickLinks.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="group flex items-center gap-3 rounded-md border border-slate-200 bg-white p-4 transition hover:border-indigo-300"
            >
              <div className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border ${quickTone[link.tone]}`}>
                <link.icon className="h-5 w-5" />
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-xs font-medium text-slate-800">{link.title}</p>
                <p className="mt-0.5 truncate text-[10px] text-slate-400">{link.desc}</p>
              </div>
              <ArrowUpRight className="h-4 w-4 text-slate-300 transition group-hover:text-indigo-500" />
            </Link>
          ))}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-3 rounded-md border border-dashed border-slate-300 px-4 py-3 text-[11px] text-slate-400">
        <CalendarDays className="h-3.5 w-3.5" />
        数据范围：{roleLabel[user?.role ?? "student"]} · 最近 100 条任务样本 · 所有金额与成绩均为课堂模拟数据
      </div>
    </div>
  );
}
