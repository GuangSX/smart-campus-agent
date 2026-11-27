"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CheckCircle2,
  Clock,
  FlaskConical,
  Play,
  Plus,
  RefreshCw,
  Target,
  Trash2,
  XCircle,
  Zap,
} from "lucide-react";
import { api, formatDateTime, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type {
  EvalCaseItem,
  EvalOverview,
  EvalResultItem,
  EvalRunDetail,
  EvalRunItem,
} from "@/lib/types";
import {
  AdminOnly,
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  StatCard,
} from "@/components/ui";

const modeLabel: Record<string, string> = { llm: "全链路评测", rule: "规则快检" };
const roleLabel: Record<string, string> = { student: "学生", teacher: "教师", admin: "管理员" };

const emptyForm = {
  name: "",
  input: "",
  expectedTool: "",
  expectedKeywords: "",
  category: "未分类",
  role: "student",
};

export default function EvalPage() {
  return (
    <AdminOnly>
      <EvalPageContent />
    </AdminOnly>
  );
}

function EvalPageContent() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [overview, setOverview] = useState<EvalOverview | null>(null);
  const [runs, setRuns] = useState<EvalRunItem[]>([]);
  const [cases, setCases] = useState<EvalCaseItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);

  const [detail, setDetail] = useState<EvalRunDetail | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailOpen, setDetailOpen] = useState(false);

  const [formOpen, setFormOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const [o, r, c] = await Promise.all([
        api<EvalOverview>("/eval/overview"),
        api<{ items: EvalRunItem[] }>("/eval/runs"),
        api<{ items: EvalCaseItem[] }>("/eval/cases"),
      ]);
      setOverview(o);
      setRuns(r.items);
      setCases(c.items);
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

  // 有评测在跑时轮询刷新
  useEffect(() => {
    if (!overview?.runningRunId) return;
    const timer = setInterval(() => {
      void load();
    }, 3000);
    return () => clearInterval(timer);
  }, [overview?.runningRunId, load]);

  async function startRun(mode: "llm" | "rule") {
    if (starting) return;
    setStarting(true);
    setError("");
    try {
      await api<{ run: EvalRunItem }>("/eval/runs", {
        method: "POST",
        body: JSON.stringify({ mode }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "启动评测失败");
    } finally {
      setStarting(false);
    }
  }

  async function openRun(runId: string) {
    setDetailOpen(true);
    setDetailLoading(true);
    setDetail(null);
    try {
      const r = await api<{ run: EvalRunDetail }>(`/eval/runs/${runId}`);
      setDetail(r.run);
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载报告失败");
    } finally {
      setDetailLoading(false);
    }
  }

  async function promote(result: EvalResultItem) {
    try {
      const r = await api<{ created: boolean }>(`/eval/results/${result.id}/promote`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      setError("");
      await load();
      alert(r.created ? "已加入回归用例集" : "该问句已在用例集中");
    } catch (err) {
      setError(err instanceof Error ? err.message : "转用例失败");
    }
  }

  async function toggleCase(item: EvalCaseItem) {
    try {
      await api(`/eval/cases/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify({ enabled: !item.enabled }),
      });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "更新失败");
    }
  }

  async function removeCase(item: EvalCaseItem) {
    if (!confirm(`确定删除用例「${item.name || item.input}」？`)) return;
    try {
      await api(`/eval/cases/${item.id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  }

  async function createCase() {
    if (!form.input.trim()) {
      setError("用例问句不能为空");
      return;
    }
    setSaving(true);
    try {
      await api("/eval/cases", { method: "POST", body: JSON.stringify(form) });
      setFormOpen(false);
      setForm(emptyForm);
      setError("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "创建失败");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return <LoadingBlock text="正在加载评测中心…" />;

  const running = Boolean(overview?.runningRunId);
  const latest = overview?.latest;

  return (
    <div>
      <PageHeader
        title="评测中心"
        description="对智能体做回归评测：全链路真实执行或规则快检，自动判定工具调用与答复要点，失败用例可一键转为回归用例。"
        action={
          <div className="flex items-center gap-2">
            <Button variant="secondary" size="sm" disabled={running || starting} onClick={() => void startRun("rule")}>
              <Zap className="mr-1 h-3.5 w-3.5" />
              规则快检
            </Button>
            <Button size="sm" loading={starting} disabled={running} onClick={() => void startRun("llm")}>
              <Play className="mr-1 h-3.5 w-3.5" />
              全链路评测
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} />

      {running ? (
        <Card className="mb-4 flex items-center gap-3 border-indigo-200 bg-indigo-50/60 px-4 py-3">
          <RefreshCw className="h-4 w-4 animate-spin text-indigo-500" />
          <div className="flex-1 text-xs text-indigo-700">
            评测执行中…每个用例都会走一次真实多智能体流程，完成后自动刷新报告。
          </div>
        </Card>
      ) : null}

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="回归用例"
          value={overview?.caseEnabled ?? 0}
          hint={`共 ${overview?.caseTotal ?? 0} 条，启用 ${overview?.caseEnabled ?? 0} 条`}
          icon={<FlaskConical className="h-4 w-4" />}
          accent="indigo"
        />
        <StatCard
          label="最近通过率"
          value={latest ? `${latest.accuracy}%` : "—"}
          hint={latest ? `${modeLabel[latest.mode] ?? latest.mode} · ${formatDateTime(latest.createdAt)}` : "尚未评测"}
          icon={<Target className="h-4 w-4" />}
          accent={latest && latest.accuracy >= 80 ? "emerald" : "amber"}
        />
        <StatCard
          label="通过 / 失败"
          value={latest ? `${latest.passed} / ${latest.failed}` : "—"}
          hint={latest ? `共 ${latest.total} 条用例` : "等待首次评测"}
          icon={<CheckCircle2 className="h-4 w-4" />}
          accent="sky"
        />
        <StatCard
          label="平均耗时"
          value={latest ? formatDuration(latest.avgDurationMs) : "—"}
          hint="单条用例平均执行时长"
          icon={<Clock className="h-4 w-4" />}
          accent="indigo"
        />
      </div>

      <div className="mt-6 grid gap-4 xl:grid-cols-5">
        <Card className="xl:col-span-3">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">评测记录</h2>
            <span className="text-[11px] text-slate-400">点击查看报告</span>
          </div>
          {runs.length === 0 ? (
            <EmptyState
              icon={<FlaskConical className="h-8 w-8" />}
              title="还没有评测记录"
              description="点击右上角「全链路评测」跑一次完整回归，或先用「规则快检」验证意图路由。"
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {runs.map((run) => (
                <button
                  key={run.id}
                  onClick={() => void openRun(run.id)}
                  className="flex w-full items-center gap-3 px-5 py-3 text-left transition hover:bg-slate-50"
                >
                  <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                    {run.status === "running" ? (
                      <RefreshCw className="h-4 w-4 animate-spin" />
                    ) : run.status === "failed" ? (
                      <XCircle className="h-4 w-4 text-rose-500" />
                    ) : (
                      <FlaskConical className="h-4 w-4" />
                    )}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-medium text-slate-800">{modeLabel[run.mode] ?? run.mode}</span>
                      <Badge
                        tone={run.status === "completed" ? (run.accuracy >= 80 ? "success" : "warning") : run.status === "failed" ? "danger" : "info"}
                      >
                        {run.status === "running" ? "执行中" : run.status === "failed" ? "失败" : `${run.accuracy}%`}
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      {run.passed}/{run.total} 通过 · 平均 {formatDuration(run.avgDurationMs)} ·{" "}
                      {formatDateTime(run.createdAt)}
                      {run.triggeredBy ? ` · ${run.triggeredBy}` : ""}
                    </p>
                  </div>
                  <span className="text-[11px] text-indigo-500">报告</span>
                </button>
              ))}
            </div>
          )}
        </Card>

        <Card className="xl:col-span-2">
          <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3.5">
            <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">用例集</h2>
            {isAdmin ? (
              <Button variant="ghost" size="sm" onClick={() => setFormOpen(true)}>
                <Plus className="mr-1 h-3.5 w-3.5" />
                新增
              </Button>
            ) : (
              <span className="text-[11px] text-slate-400">仅管理员可编辑</span>
            )}
          </div>
          <div className="max-h-[520px] divide-y divide-slate-100 overflow-y-auto">
            {cases.length === 0 ? (
              <EmptyState title="用例集为空" description="运行 seed-eval 脚本或手动新增用例。" />
            ) : (
              cases.map((item) => (
                <div key={item.id} className="flex items-start gap-2.5 px-5 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-medium text-slate-800">{item.name || item.input}</span>
                      <Badge tone="neutral">{item.category}</Badge>
                      <Badge tone={item.role === "teacher" ? "info" : "neutral"}>{roleLabel[item.role] ?? item.role}</Badge>
                      {!item.enabled ? <Badge tone="warning">已停用</Badge> : null}
                    </div>
                    <p className="mt-1 line-clamp-2 text-[11px] leading-relaxed text-slate-500">{item.input}</p>
                    <p className="mt-1 text-[10px] text-slate-400">
                      期望工具：{item.expectedTool || "不限"}
                      {item.expectedKeywords ? ` · 关键词：${item.expectedKeywords}` : ""}
                    </p>
                  </div>
                  {isAdmin ? (
                    <div className="flex shrink-0 items-center gap-1">
                      <Button variant="ghost" size="sm" onClick={() => void toggleCase(item)}>
                        {item.enabled ? "停用" : "启用"}
                      </Button>
                      <Button variant="ghost" size="sm" onClick={() => void removeCase(item)}>
                        <Trash2 className="h-3.5 w-3.5 text-rose-500" />
                      </Button>
                    </div>
                  ) : null}
                </div>
              ))
            )}
          </div>
        </Card>
      </div>

      <Modal
        open={detailOpen}
        title="评测报告"
        description={
          detail
            ? `${modeLabel[detail.mode] ?? detail.mode} · ${detail.passed}/${detail.total} 通过 · 通过率 ${detail.accuracy}% · 平均 ${formatDuration(detail.avgDurationMs)}`
            : "加载中…"
        }
        onClose={() => setDetailOpen(false)}
      >
        {detailLoading ? (
          <LoadingBlock text="正在加载报告…" />
        ) : !detail ? (
          <p className="text-sm text-slate-500">报告不存在</p>
        ) : (
          <div className="max-h-[60vh] space-y-2 overflow-y-auto pr-1">
            {detail.errorMessage ? <ErrorBanner message={detail.errorMessage} /> : null}
            {detail.results.map((result) => (
              <details
                key={result.id}
                className={`rounded-md border p-3 ${result.passed ? "border-emerald-100 bg-emerald-50/40" : "border-rose-100 bg-rose-50/40"}`}
              >
                <summary className="flex cursor-pointer list-none items-start gap-2">
                  {result.passed ? (
                    <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-500" />
                  ) : (
                    <XCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-500" />
                  )}
                  <div className="min-w-0 flex-1">
                    <p className="text-xs font-medium text-slate-800">{result.caseName || result.input}</p>
                    <p className="mt-0.5 text-[11px] text-slate-500">{result.input}</p>
                    <p className={`mt-1 text-[10px] ${result.passed ? "text-emerald-600" : "text-rose-600"}`}>
                      {result.reason} · {formatDuration(result.durationMs)}
                    </p>
                  </div>
                  {!result.passed && isAdmin ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={(event) => {
                        event.preventDefault();
                        void promote(result);
                      }}
                    >
                      转为用例
                    </Button>
                  ) : null}
                </summary>
                <div className="mt-2 space-y-1 border-t border-slate-200/60 pt-2 text-[11px] text-slate-600">
                  <p>
                    <span className="text-slate-400">期望工具：</span>
                    {result.expectedTool || "不限"}
                    <span className="ml-3 text-slate-400">实际：</span>
                    {result.actualTools || "无"}
                  </p>
                  {result.expectedKeywords ? (
                    <p>
                      <span className="text-slate-400">期望关键词：</span>
                      {result.expectedKeywords}
                    </p>
                  ) : null}
                  <div className="max-h-48 overflow-y-auto whitespace-pre-wrap rounded-md bg-white/70 p-2 leading-relaxed">
                    {result.output || "（无输出）"}
                  </div>
                </div>
              </details>
            ))}
          </div>
        )}
      </Modal>

      <Modal
        open={formOpen}
        title="新增评测用例"
        description="用例会以指定角色身份在沙箱中执行，写入类工具会被拦截。"
        onClose={() => setFormOpen(false)}
        footer={
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setFormOpen(false)}>
              取消
            </Button>
            <Button size="sm" loading={saving} onClick={() => void createCase()}>
              保存
            </Button>
          </div>
        }
      >
        <div className="space-y-3">
          <label className="block text-xs text-slate-600">
            用例名称
            <input
              value={form.name}
              onChange={(event) => setForm({ ...form, name: event.target.value })}
              placeholder="如：课表查询"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            />
          </label>
          <label className="block text-xs text-slate-600">
            问句 *
            <textarea
              value={form.input}
              onChange={(event) => setForm({ ...form, input: event.target.value })}
              rows={3}
              placeholder="如：我明天有什么课"
              className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
            />
          </label>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-slate-600">
              期望工具
              <input
                value={form.expectedTool}
                onChange={(event) => setForm({ ...form, expectedTool: event.target.value })}
                placeholder="query_schedule"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              />
            </label>
            <label className="block text-xs text-slate-600">
              分类
              <input
                value={form.category}
                onChange={(event) => setForm({ ...form, category: event.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              />
            </label>
          </div>
          <div className="grid grid-cols-2 gap-3">
            <label className="block text-xs text-slate-600">
              期望关键词（逗号分隔）
              <input
                value={form.expectedKeywords}
                onChange={(event) => setForm({ ...form, expectedKeywords: event.target.value })}
                placeholder="节,周"
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              />
            </label>
            <label className="block text-xs text-slate-600">
              执行角色
              <select
                value={form.role}
                onChange={(event) => setForm({ ...form, role: event.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm outline-none focus:border-indigo-400"
              >
                <option value="student">学生</option>
                <option value="teacher">教师</option>
                <option value="admin">管理员</option>
              </select>
            </label>
          </div>
        </div>
      </Modal>
    </div>
  );
}
