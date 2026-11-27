"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Activity,
  Boxes,
  Database,
  HardDrive,
  RefreshCw,
  Server,
  ShieldCheck,
  Sparkles,
  Timer,
  Wifi,
  WifiOff,
} from "lucide-react";
import { api, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { EvalReplay, EvalSummary, SystemStatus } from "@/lib/types";
import {
  AdminOnly,
  Badge,
  Button,
  Card,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  StatCard,
  cx,
} from "@/components/ui";

function pct(value: number | null | undefined) {
  return value === null || value === undefined ? "—" : `${value}%`;
}

function healthBadge(ok: boolean, okText = "正常", badText = "不可用") {
  return (
    <Badge tone={ok ? "success" : "danger"}>
      {ok ? <Wifi className="h-3 w-3" /> : <WifiOff className="h-3 w-3" />}
      {ok ? okText : badText}
    </Badge>
  );
}

function InfraCard({
  icon,
  title,
  ok,
  children,
  hint,
}: {
  icon: React.ReactNode;
  title: string;
  ok: boolean;
  children: React.ReactNode;
  hint?: string;
}) {
  return (
    <Card className="p-5">
      <div className="flex items-start justify-between">
        <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
          {icon}
          {title}
        </div>
        {healthBadge(ok)}
      </div>
      <div className="mt-3 space-y-1.5 text-[11px] leading-relaxed text-slate-500">{children}</div>
      {hint ? <p className="mt-2 text-[10px] text-slate-400">{hint}</p> : null}
    </Card>
  );
}

export default function SystemPage() {
  return (
    <AdminOnly>
      <SystemPageContent />
    </AdminOnly>
  );
}

function SystemPageContent() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [status, setStatus] = useState<SystemStatus | null>(null);
  const [evaluation, setEvaluation] = useState<EvalSummary | null>(null);
  const [replay, setReplay] = useState<EvalReplay | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    else setRefreshing(true);
    try {
      const [statusData, evalData] = await Promise.all([
        api<SystemStatus>("/system/status"),
        api<EvalSummary>("/eval/summary"),
      ]);
      setStatus(statusData);
      setEvaluation(evalData);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function runReplay() {
    setReplaying(true);
    setError("");
    try {
      const result = await api<EvalReplay>("/eval/replay", { method: "POST" });
      setReplay(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : "回归执行失败");
    } finally {
      setReplaying(false);
    }
  }

  if (loading) return <LoadingBlock text="正在检查系统状态…" />;
  if (!status) return <ErrorBanner message={error || "系统状态不可用"} />;

  const { database, llm, vector, cache, counts, features, metrics } = status;

  return (
    <div>
      <PageHeader
        title="系统状态"
        description="数据库、大模型、向量库与缓存健康度，以及智能体的运行指标与评测回归。"
        action={
          <div className="flex items-center gap-2">
            <Badge tone="brand">
              <Sparkles className="h-3 w-3" />
              {features.agentMode === "demo" ? "规则演示" : llm.provider === "ollama" ? "Ollama 本地模型" : "DeepSeek 云端模型"}
            </Badge>
            <Button variant="secondary" size="sm" loading={refreshing} onClick={() => void load(true)}>
              <RefreshCw className="h-3.5 w-3.5" />
              刷新
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <InfraCard
          icon={<Database className="h-4 w-4 text-indigo-500" />}
          title="数据库"
          ok={database.ok}
          hint={database.url}
        >
          <p className="text-sm font-semibold text-slate-900">{database.provider.toUpperCase()}</p>
          <p>查询延迟：{database.latencyMs} ms</p>
          <p>账号 {counts.users} · 课程 {counts.courses} · 成绩 {counts.grades}</p>
        </InfraCard>

        <InfraCard
          icon={<Server className="h-4 w-4 text-sky-500" />}
          title="大模型"
          ok={llm.reachable}
          hint={`回退 DeepSeek：${llm.fallback ? "开启" : "关闭"} · 重试 ${llm.retries} 次`}
        >
          <p className="text-sm font-semibold text-slate-900">{llm.provider === "ollama" ? "Ollama" : "DeepSeek"}</p>
          <p className="truncate">{llm.model}</p>
          <p>
            {llm.baseHost} · {llm.latencyMs > 0 ? `${llm.latencyMs} ms` : "密钥已配置"}
          </p>
          {llm.error ? <p className="text-rose-500">{llm.error}</p> : null}
        </InfraCard>

        <InfraCard
          icon={<Boxes className="h-4 w-4 text-violet-500" />}
          title="向量库"
          ok={vector.reachable && !vector.degraded}
          hint={vector.note}
        >
          <p className="text-sm font-semibold text-slate-900">
            {vector.store === "milvus" ? "Milvus" : "本地索引"}
          </p>
          <p className="truncate">{vector.collection}</p>
          <p>
            知识 {vector.documents} 篇 · 已向量化 {vector.embedded} 篇 · {vector.dimension} 维
          </p>
          {vector.error ? <p className="text-rose-500">{vector.error}</p> : null}
        </InfraCard>

        <InfraCard
          icon={<HardDrive className="h-4 w-4 text-emerald-500" />}
          title="缓存"
          ok={cache.connected}
          hint={cache.note}
        >
          <p className="text-sm font-semibold text-slate-900">{cache.driver === "redis" ? "Redis" : "进程内缓存"}</p>
          <p>
            命中 {metrics.cache.hits} · 未命中 {metrics.cache.misses}
          </p>
          <p>运行时长 {Math.round(metrics.uptimeSec / 60)} 分钟</p>
        </InfraCard>
      </div>

      <div className="mt-4 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="任务成功率"
          value={pct(evaluation?.runs.successRate)}
          hint={`已完成 ${evaluation?.runs.completed ?? 0} / 结束 ${evaluation?.runs.finished ?? 0}`}
          icon={<Activity className="h-5 w-5" />}
        />
        <StatCard
          label="工具准确率"
          value={pct(evaluation?.tools.accuracy)}
          hint={`已评估 ${evaluation?.tools.evaluated ?? 0} 条真实任务`}
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="emerald"
        />
        <StatCard
          label="RAG 命中率"
          value={pct(evaluation?.rag.hitRate)}
          hint={`检索 ${evaluation?.rag.queries ?? 0} 次 · 降级 ${evaluation?.rag.degradedSearches ?? 0} 次`}
          icon={<Boxes className="h-5 w-5" />}
          accent="sky"
        />
        <StatCard
          label="审核通过率"
          value={pct(evaluation?.review.passRate)}
          hint={`平均分 ${evaluation?.review.avgScore ?? "—"} · 已审核 ${evaluation?.review.checked ?? 0} 次`}
          icon={<ShieldCheck className="h-5 w-5" />}
          accent="amber"
        />
      </div>

      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Timer className="h-4 w-4 text-slate-400" />
              评测回归
            </h2>
            <div className="flex items-center gap-2">
              <Badge tone="neutral">评测集 {evaluation?.replay.total ?? 0} 条</Badge>
              {isAdmin ? (
                <Button size="sm" variant="secondary" loading={replaying} onClick={() => void runReplay()}>
                  运行回归
                </Button>
              ) : (
                <Badge tone="neutral">仅管理员可执行</Badge>
              )}
            </div>
          </div>

          <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
            回归不调用大模型，直接校验规则意图路由与评测集期望是否一致，可快速发现路由回归。
          </p>

          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-md bg-slate-50 px-3.5 py-3">
              <p className="text-[10px] text-slate-400">规则回归准确率</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                {pct(replay?.accuracy ?? evaluation?.replay.accuracy)}
              </p>
              <p className="text-[10px] text-slate-400">
                {replay ? `${replay.passed} / ${replay.total} 通过` : "尚未手动运行"}
              </p>
            </div>
            <div className="rounded-md bg-slate-50 px-3.5 py-3">
              <p className="text-[10px] text-slate-400">平均耗时 / P95</p>
              <p className="mt-1 text-lg font-semibold text-slate-900">
                {formatDuration(evaluation?.runs.avgDurationMs ?? null)}
              </p>
              <p className="text-[10px] text-slate-400">P95 {formatDuration(evaluation?.runs.p95DurationMs ?? null)}</p>
            </div>
          </div>

          {replay && replay.mismatches.length > 0 ? (
            <div className="mt-4 space-y-2">
              <p className="text-[10px] font-medium text-rose-500">未通过用例</p>
              {replay.mismatches.map((item) => (
                <div key={item.id} className="rounded-md border border-rose-100 bg-rose-50/60 px-3 py-2 text-[11px]">
                  <p className="font-medium text-slate-700">{item.input}</p>
                  <p className="mt-0.5 text-slate-500">
                    期望 {item.expectedTool} · 实际 {item.actualTool} · {item.reason}
                  </p>
                </div>
              ))}
            </div>
          ) : replay ? (
            <p className="mt-4 rounded-md bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">
              全部 {replay.total} 条用例通过。
            </p>
          ) : null}

          {evaluation && evaluation.review.commonIssues.length > 0 ? (
            <div className="mt-4">
              <p className="text-[10px] font-medium text-slate-400">常见审核问题</p>
              <ul className="mt-1.5 space-y-1 text-[11px] text-slate-500">
                {evaluation.review.commonIssues.map((item) => (
                  <li key={item.issue}>
                    · {item.issue}（{item.count}）
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </Card>

        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <Activity className="h-4 w-4 text-slate-400" />
            运行监控
          </h2>
          <p className="mt-0.5 text-[11px] text-slate-400">进程内指标，重启后归零；完整指标可访问 /api/v1/metrics。</p>

          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
            {[
              { label: "请求", value: metrics.requests.total, sub: `错误 ${metrics.requests.errors}` },
              {
                label: "模型调用",
                value: metrics.llm.deepseek.calls + metrics.llm.ollama.calls,
                sub: `失败 ${metrics.llm.deepseek.failures + metrics.llm.ollama.failures}`,
              },
              { label: "工具调用", value: metrics.tools.calls, sub: `失败 ${metrics.tools.failures}` },
              { label: "任务", value: metrics.runs.started, sub: `失败 ${metrics.runs.failed}` },
            ].map((item) => (
              <div key={item.label} className="rounded-md bg-slate-50 px-3 py-2.5">
                <p className="text-[10px] text-slate-400">{item.label}</p>
                <p className="mt-0.5 text-base font-semibold text-slate-900">{item.value}</p>
                <p className="text-[10px] text-slate-400">{item.sub}</p>
              </div>
            ))}
          </div>

          <div className="mt-4 space-y-1.5">
            <p className="text-[10px] font-medium text-slate-400">高频路由</p>
            {metrics.requests.routes.slice(0, 6).map((route) => (
              <div key={route.route} className="flex items-center justify-between gap-2 text-[11px]">
                <code className="truncate text-slate-600">{route.route}</code>
                <span className="shrink-0 text-slate-400">
                  {route.count} 次 · {route.avgMs} ms{route.errors > 0 ? ` · 错误 ${route.errors}` : ""}
                </span>
              </div>
            ))}
            {metrics.requests.routes.length === 0 ? (
              <p className="text-[11px] text-slate-400">暂无请求</p>
            ) : null}
          </div>

          <div className="mt-4 flex flex-wrap gap-1.5 border-t border-slate-100 pt-3">
            {[
              { label: "审核器", on: features.review },
              { label: "Rerank", on: features.rerank },
              { label: "Milvus", on: features.milvus },
              { label: "Ollama", on: features.ollama },
              { label: "Redis", on: features.redis },
            ].map((item) => (
              <span
                key={item.label}
                className={cx(
                  "rounded-full px-2.5 py-0.5 text-[10px] ring-1 ring-inset",
                  item.on ? "bg-indigo-50 text-indigo-700 ring-indigo-200" : "bg-slate-50 text-slate-400 ring-slate-200",
                )}
              >
                {item.label} {item.on ? "启用" : "关闭"}
              </span>
            ))}
          </div>
        </Card>
      </div>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">数据规模</h2>
        <div className="mt-3 grid grid-cols-3 gap-3 sm:grid-cols-5 lg:grid-cols-9">
          {[
            ["账号", counts.users],
            ["课程", counts.courses],
            ["成绩", counts.grades],
            ["请假", counts.leaves],
            ["报修", counts.repairs],
            ["知识", counts.knowledge],
            ["通知", counts.notices],
            ["评测集", counts.evalCases],
            ["执行记录", counts.runs],
          ].map(([label, value]) => (
            <div key={String(label)} className="rounded-md border border-slate-100 px-3 py-2.5 text-center">
              <p className="text-[10px] text-slate-400">{label}</p>
              <p className="mt-0.5 text-base font-semibold text-slate-900">{value}</p>
            </div>
          ))}
        </div>
      </Card>
    </div>
  );
}
