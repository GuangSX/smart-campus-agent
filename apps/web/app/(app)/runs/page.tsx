"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Activity, ChevronDown, ListTree, RotateCcw, XCircle } from "lucide-react";
import { api, formatDateTime, formatDuration, runStatusMap, stepPhaseLabel } from "@/lib/api";
import type { AgentRun } from "@/lib/types";
import { Badge, Button, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader, cx } from "@/components/ui";

const filters = [
  { value: "all", label: "全部" },
  { value: "completed", label: "已完成" },
  { value: "failed", label: "失败" },
  { value: "running", label: "执行中" },
  { value: "cancelled", label: "已取消" },
];

export default function RunsPage() {
  const [items, setItems] = useState<AgentRun[]>([]);
  const [filter, setFilter] = useState("all");
  const [expanded, setExpanded] = useState<string>("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [acting, setActing] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: AgentRun[] }>("/runs");
      setItems(data.items);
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

  async function cancelRun(run: AgentRun) {
    setActing(run.id);
    setError("");
    try {
      await api(`/runs/${run.id}/cancel`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "取消失败");
    } finally {
      setActing("");
    }
  }

  async function retryRun(run: AgentRun) {
    setActing(run.id);
    setError("");
    try {
      await api(`/runs/${run.id}/retry`, { method: "POST" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "重试失败");
    } finally {
      setActing("");
    }
  }

  const filtered = useMemo(
    () => (filter === "all" ? items : items.filter((item) => item.status === filter)),
    [items, filter],
  );

  if (loading) return <LoadingBlock text="正在加载执行记录…" />;

  return (
    <div>
      <PageHeader
        title="执行记录"
        description="查看最近 100 条智能体任务：模型、耗时、token 用量与工具调用明细。"
        action={<Badge tone="brand"><Activity className="h-3 w-3" />{items.length} 条记录</Badge>}
      />

      <ErrorBanner message={error} />

      <div className="mb-4 flex gap-2">
        {filters.map((item) => (
          <button
            key={item.value}
            onClick={() => setFilter(item.value)}
            className={cx(
              "rounded-full px-3.5 py-1.5 text-xs transition",
              filter === item.value ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Activity className="h-10 w-10" />}
            title="暂无执行记录"
            description="在智能助手中发起任务后，这里会显示完整的执行轨迹。"
          />
        </Card>
      ) : (
        <div className="space-y-2.5">
          {filtered.map((run) => {
            const status = runStatusMap[run.status] ?? { label: run.status, tone: "neutral" as const };
            const open = expanded === run.id;
            return (
              <Card key={run.id} className="overflow-hidden">
                <button
                  onClick={() => setExpanded(open ? "" : run.id)}
                  className="flex w-full items-start justify-between gap-4 px-4 py-3.5 text-left transition hover:bg-slate-50/60"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone={status.tone}>{status.label}</Badge>
                      <span className="truncate text-xs font-medium text-slate-800">{run.input}</span>
                    </div>
                    <p className="mt-1.5 text-[10px] text-slate-400">
                      {formatDateTime(run.createdAt)} · {run.provider ? `${run.provider} / ` : ""}
                      {run.model} · {formatDuration(run.durationMs)} · {run.tokenUsage} tokens · {run.steps.length} 个步骤
                    </p>
                  </div>
                  <ChevronDown className={cx("mt-1 h-4 w-4 shrink-0 text-slate-400 transition", open && "rotate-180")} />
                </button>

                {open ? (
                  <div className="border-t border-slate-100 px-4 py-4">
                    <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                      <p className="text-[10px] text-slate-400">{run.routeReason}</p>
                      <div className="flex gap-2">
                        {run.status === "running" ? (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={acting === run.id}
                            onClick={() => void cancelRun(run)}
                          >
                            <XCircle className="h-3.5 w-3.5" />
                            取消任务
                          </Button>
                        ) : (
                          <Button
                            size="sm"
                            variant="secondary"
                            loading={acting === run.id}
                            onClick={() => void retryRun(run)}
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            重试
                          </Button>
                        )}
                      </div>
                    </div>

                    <div className="mb-3 rounded-md bg-slate-50 px-3.5 py-3">
                      <p className="mb-1 text-[10px] font-medium text-slate-400">任务输入</p>
                      <p className="text-xs leading-relaxed text-slate-700">{run.input}</p>
                    </div>

                    <div className="rounded-md border border-slate-100 px-3.5 py-3">
                      <p className="mb-1.5 text-[10px] font-medium text-slate-400">最终回复</p>
                      <p className="whitespace-pre-wrap text-xs leading-relaxed text-slate-700">{run.output || "—"}</p>
                    </div>

                    <div className="mt-4">
                      <p className="mb-2 flex items-center gap-1.5 text-[10px] font-medium text-slate-400">
                        <ListTree className="h-3 w-3" />
                        执行步骤（可读摘要，不含隐藏思维链）
                      </p>
                      <ol className="space-y-2">
                        {run.steps.map((step, index) => (
                          <li key={step.id} className="rounded-md border border-slate-100">
                            <details>
                              <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-[11px]">
                                <span className="flex h-5 w-5 items-center justify-center rounded-full bg-indigo-50 text-[10px] font-semibold text-indigo-600">
                                  {index + 1}
                                </span>
                                <span className="font-medium text-slate-700">
                                  {step.tool ?? stepPhaseLabel[step.phase] ?? step.phase}
                                </span>
                                <span className="ml-auto text-[10px] text-slate-400">
                                  {step.durationMs > 0 ? `${step.durationMs}ms` : ""}
                                </span>
                              </summary>
                              <pre className="max-h-56 overflow-auto whitespace-pre-wrap break-all border-t border-slate-100 bg-slate-50/60 px-3 py-2 text-[10px] leading-relaxed text-slate-500">
                                {step.detail}
                              </pre>
                            </details>
                          </li>
                        ))}
                      </ol>
                    </div>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
