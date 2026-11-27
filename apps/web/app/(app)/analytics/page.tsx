"use client";

import { useCallback, useEffect, useState } from "react";
import {
  BarChart3,
  Brain,
  Calculator,
  Database,
  FileText,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Users,
  Wrench,
} from "lucide-react";
import { api, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  AnalyticsCost,
  AnalyticsIntent,
  AnalyticsKnowledgeCoverage,
  AnalyticsOverview,
  AnalyticsToolUsage,
} from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  StatCard,
} from "@/components/ui";

function fmtCNY(value: number) {
  return `¥${value.toFixed(2)}`;
}

function phaseLabel(phase: string) {
  const map: Record<string, string> = {
    plan: "规划",
    tool: "工具调用",
    check: "结果校验",
    review: "智能审核",
  };
  return map[phase] ?? phase;
}

function PhaseBar({
  phase,
  count,
  total,
  avgDurationMs,
}: {
  phase: string;
  count: number;
  total: number;
  avgDurationMs: number | null;
}) {
  const pct = total > 0 ? Math.round((count / total) * 100) : 0;
  const colorMap: Record<string, string> = {
    plan: "bg-indigo-500",
    route: "bg-slate-400",
    tool: "bg-violet-400",
    check: "bg-sky-500",
    review: "bg-amber-500",
    handoff: "bg-rose-500",
  };
  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px]">
        <div className="flex items-center gap-1.5">
          <span className="font-medium text-slate-700">{phaseLabel(phase)}</span>
          <span className="text-slate-400">· {count} 次</span>
        </div>
        <span className="text-slate-400">
          {avgDurationMs != null ? `${avgDurationMs} ms` : "—"}
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div
          className={`h-full rounded-full ${colorMap[phase] ?? "bg-slate-400"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

function TrendChart({ data }: { data: AnalyticsOverview["trend"] }) {
  const max = Math.max(1, ...data.map((d) => d.total));
  const width = 100;
  const step = data.length > 0 ? width / data.length : 0;

  return (
    <div className="h-40">
      <svg viewBox={`0 0 ${width} 40`} preserveAspectRatio="none" className="h-full w-full">
        {data.map((d, i) => {
          const x = i * step + step / 2;
          const totalH = (d.total / max) * 36;
          const completedH = (d.completed / max) * 36;
          const failedH = (d.failed / max) * 36;
          return (
            <g key={d.date}>
              <rect x={x - step * 0.35} y={40 - totalH} width={step * 0.7} height={totalH} fill="#e2e8f0" rx="1" />
              <rect
                x={x - step * 0.35}
                y={40 - completedH}
                width={step * 0.7}
                height={completedH - failedH}
                fill="#1e5b4e"
                rx="1"
              />
              {failedH > 0 ? (
                <rect x={x - step * 0.35} y={40 - failedH} width={step * 0.7} height={failedH} fill="#a0382e" rx="1" />
              ) : null}
            </g>
          );
        })}
      </svg>
      <div className="mt-1 flex items-center gap-3 text-[10px] text-slate-400">
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-slate-200" />总计</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-indigo-500" />成功</span>
        <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-rose-500" />失败</span>
        <span className="ml-auto">{data[0]?.date.slice(5)} ~ {data[data.length - 1]?.date.slice(5)}</span>
      </div>
    </div>
  );
}

function ToolBar({ name, calls, max, failures, avgDurationMs }: { name: string; calls: number; max: number; failures: number; avgDurationMs: number }) {
  const pct = max > 0 ? Math.round((calls / max) * 100) : 0;
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <code className="truncate text-slate-700">{name}</code>
        <span className="shrink-0 text-slate-400">
          {calls} 次
          {failures > 0 ? (
            <>
              {" · "}
              <span className="text-rose-500">{failures} 失败</span>
            </>
          ) : null}
          {" · "}
          {avgDurationMs} ms
        </span>
      </div>
      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
        <div className="h-full rounded-full bg-sky-500" style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function AnalyticsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [overview, setOverview] = useState<AnalyticsOverview | null>(null);
  const [intents, setIntents] = useState<AnalyticsIntent | null>(null);
  const [tools, setTools] = useState<AnalyticsToolUsage | null>(null);
  const [coverage, setCoverage] = useState<AnalyticsKnowledgeCoverage | null>(null);
  const [cost, setCost] = useState<AnalyticsCost | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const promises: Promise<any>[] = [
        api<AnalyticsOverview>("/analytics/overview"),
        api<AnalyticsIntent>("/analytics/intents"),
      ];
      if (isAdmin) {
        promises.push(
          api<AnalyticsToolUsage>("/analytics/tools").catch(() => null),
          api<AnalyticsKnowledgeCoverage>("/analytics/knowledge-coverage").catch(() => null),
          api<AnalyticsCost>("/analytics/cost").catch(() => null),
        );
      }
      const [ov, it, to, co, ct] = await Promise.all(promises);
      setOverview(ov);
      setIntents(it);
      if (isAdmin) {
        setTools(to);
        setCoverage(co);
        setCost(ct);
      }
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [isAdmin]);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingBlock text="正在加载运营数据…" />;
  if (!overview) return <ErrorBanner message={error || "运营数据不可用"} />;

  const { summary, trend, phaseStats } = overview;
  const maxTrend = Math.max(1, ...trend.map((d) => d.total));

  return (
    <div>
      <PageHeader
        title="运营分析看板"
        description="智能体活跃度、热门意图、工具调用分布、知识库覆盖度与成本估算。"
        action={
          <div className="flex items-center gap-2">
            <Badge tone="brand">
              <BarChart3 className="h-3 w-3" />
              {isAdmin ? "全校视角" : "个人视角"}
            </Badge>
            <Button variant="secondary" size="sm" loading={refreshing} onClick={() => void load(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} />

      {/* 核心指标 */}
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-5">
        <StatCard label="累计任务" value={summary.totalRuns} hint={`7 日 +${summary.runs7d} · 30 日 +${summary.runs30d}`} icon={<Sparkles className="h-5 w-5" />} />
        <StatCard label="成功率" value={summary.completionRate != null ? `${summary.completionRate}%` : "—"} hint={`成功 ${summary.completedRuns} · 失败 ${summary.failedRuns}`} icon={<TrendingUp className="h-5 w-5" />} accent="emerald" />
        <StatCard label="平均耗时" value={formatDuration(summary.avgDurationMs)} hint="单任务端到端" icon={<Brain className="h-5 w-5" />} accent="sky" />
        <StatCard label="Token 总量" value={summary.totalTokens.toLocaleString()} hint="累计消耗" icon={<FileText className="h-5 w-5" />} accent="indigo" />
        <StatCard label="估算成本" value={fmtCNY(summary.estCostCny)} hint="按 DeepSeek 均价估算" icon={<Calculator className="h-5 w-5" />} accent="amber" />
      </div>

      {/* 趋势图 + 阶段分布 */}
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        <Card className="p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <TrendingUp className="h-4 w-4 text-slate-400" />
            近 7 日任务趋势
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            每日任务总量 · 成功数 · 失败数
          </p>
          <div className="mt-4">
            <TrendChart data={trend} />
          </div>
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <Brain className="h-4 w-4 text-slate-400" />
            阶段耗时分布
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            plan → tool → check → review 各阶段平均耗时
          </p>
          <div className="mt-4 space-y-3">
            {phaseStats.map((p) => (
              <PhaseBar key={p.phase} phase={p.phase} count={p.count} total={phaseStats.reduce((s, x) => s + x.count, 0)} avgDurationMs={p.avgDurationMs} />
            ))}
            {phaseStats.length === 0 ? <p className="text-[11px] text-slate-400">暂无数据</p> : null}
          </div>
        </Card>
      </div>

      {/* 热门意图 + 工具调用 */}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <Users className="h-4 w-4 text-slate-400" />
            热门意图 Top {intents?.items.length ?? 0}
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">
            近 {intents?.days ?? 7} 日内 {intents?.totalAnalyzed ?? 0} 条请求聚类分析
          </p>

          {intents && intents.items.length > 0 ? (
            <div className="mt-4 space-y-2">
              {intents.items.map((it, idx) => {
                const max = intents.items[0]?.count ?? 1;
                const pct = Math.round((it.count / max) * 100);
                const rankColor = ["bg-rose-500", "bg-amber-600", "bg-indigo-500", "bg-emerald-500", "bg-sky-500", "bg-violet-500"];
                return (
                  <div key={it.intent} className="flex items-center gap-3">
                    <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white ${rankColor[idx] ?? "bg-slate-400"}`}>
                      {idx + 1}
                    </span>
                    <div className="flex-1 space-y-1">
                      <div className="flex items-center justify-between text-[12px]">
                        <span className="font-medium text-slate-700">{it.intent}</span>
                        <span className="text-slate-400">{it.count} 次</span>
                      </div>
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
                        <div className="h-full rounded-full bg-indigo-500" style={{ width: `${pct}%` }} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="mt-4 text-[11px] text-slate-400">暂无足够请求进行聚类分析。</p>
          )}
        </Card>

        <Card className="p-5">
          <div className="flex items-center justify-between">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Wrench className="h-4 w-4 text-slate-400" />
              工具调用分布
            </h2>
            {!isAdmin ? <Badge tone="neutral">管理员可见详情</Badge> : null}
          </div>
          <p className="mt-0.5 text-[11px] text-slate-400">
            {isAdmin ? "各工具调用次数、失败率与平均耗时" : "需管理员账号查看"}
          </p>

          {isAdmin && tools && tools.items.length > 0 ? (
            <div className="mt-4 space-y-2.5">
              {tools.items.slice(0, 10).map((t) => (
                <ToolBar key={t.name} name={t.name} calls={t.calls} max={tools.items[0]?.calls ?? 1} failures={t.failures} avgDurationMs={t.avgDurationMs} />
              ))}
            </div>
          ) : isAdmin && tools && tools.items.length === 0 ? (
            <p className="mt-4 text-[11px] text-slate-400">暂无工具调用记录。</p>
          ) : null}
        </Card>
      </div>

      {/* 知识库覆盖度 + 成本分析（仅管理员） */}
      {isAdmin ? (
        <div className="mt-4 grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Database className="h-4 w-4 text-slate-400" />
              知识库覆盖度
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              各业务类别的知识文档与通知数量对比
            </p>

            {coverage && coverage.items.length > 0 ? (
              <div className="mt-4 overflow-hidden rounded-md border border-slate-100">
                <table className="w-full text-[11px]">
                  <thead className="bg-slate-50 text-slate-500">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">分类</th>
                      <th className="px-3 py-2 text-right font-medium">知识库</th>
                      <th className="px-3 py-2 text-right font-medium">通知</th>
                      <th className="px-3 py-2 text-right font-medium">覆盖度</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {coverage.items.map((item) => {
                      const total = item.knowledgeCount + item.noticeCount;
                      const kpct = total > 0 ? Math.round((item.knowledgeCount / total) * 100) : 0;
                      return (
                        <tr key={item.category}>
                          <td className="px-3 py-2 font-medium text-slate-700">{item.category}</td>
                          <td className="px-3 py-2 text-right text-indigo-600">{item.knowledgeCount}</td>
                          <td className="px-3 py-2 text-right text-slate-600">{item.noticeCount}</td>
                          <td className="px-3 py-2 text-right">
                            <div className="inline-flex items-center gap-1.5">
                              <div className="h-1.5 w-12 overflow-hidden rounded-full bg-slate-100">
                                <div className="h-full bg-indigo-500" style={{ width: `${kpct}%` }} />
                              </div>
                              <span className="text-slate-400">{kpct}%</span>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-4 text-[11px] text-slate-400">暂无数据。</p>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Calculator className="h-4 w-4 text-slate-400" />
              成本分析
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">
              {cost ? `${cost.days} 日内大模型 Token 消耗与费用估算` : "加载中…"}
            </p>

            {cost ? (
              <>
                <div className="mt-4 grid grid-cols-3 gap-3">
                  <div className="rounded-md bg-slate-50 px-3 py-3">
                    <p className="text-[10px] text-slate-400">累计 Token</p>
                    <p className="mt-1 text-base font-semibold text-slate-900">
                      {(cost.totalTokens / 1000).toFixed(1)}K
                    </p>
                  </div>
                  <div className="rounded-md bg-slate-50 px-3 py-3">
                    <p className="text-[10px] text-slate-400">累计费用</p>
                    <p className="mt-1 text-base font-semibold text-slate-900">{fmtCNY(cost.totalCostCny)}</p>
                  </div>
                  <div className="rounded-md bg-slate-50 px-3 py-3">
                    <p className="text-[10px] text-slate-400">日均 Token</p>
                    <p className="mt-1 text-base font-semibold text-slate-900">
                      {cost.dailyAvgTokens.toLocaleString()}
                    </p>
                  </div>
                </div>

                {cost.items.length > 0 ? (
                  <div className="mt-4">
                    <p className="text-[10px] font-medium text-slate-400">每日费用趋势</p>
                    <div className="mt-2">
                      <svg viewBox={`0 0 ${Math.max(60, cost.items.length * 18)} 44`} preserveAspectRatio="none" className="h-24 w-full">
                        {(() => {
                          const maxCost = Math.max(0.01, ...cost.items.map((x) => x.costCny));
                          const count = cost.items.length;
                          const barW = 12;
                          const gap = 6;
                          const totalWidth = count * (barW + gap) - gap;
                          const offsetX = Math.max(0, (60 - totalWidth) / 2);
                          return cost.items.map((d, i) => {
                            const cx = offsetX + i * (barW + gap);
                            const h = Math.max(0.5, (d.costCny / maxCost) * 36);
                            return (
                              <g key={d.date}>
                                <rect x={cx} y={40 - h} width={barW} height={h} fill="#1e5b4e" rx="2" />
                              </g>
                            );
                          });
                        })()}
                      </svg>
                      <div className="mt-0.5 flex justify-between text-[9px] text-slate-400">
                        {cost.items.map((d) => (
                          <span key={d.date}>{d.date.slice(5)}</span>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </>
            ) : null}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
