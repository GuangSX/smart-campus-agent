"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Cpu, Gauge, KeyRound, Server, ShieldCheck, Wrench } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { ModelInfo, ToolItem } from "@/lib/types";
import { Badge, AdminOnly, Card, ErrorBanner, LoadingBlock, PageHeader, Toggle } from "@/components/ui";

export default function SettingsPage() {
  return (
    <AdminOnly>
      <SettingsPageContent />
    </AdminOnly>
  );
}

function SettingsPageContent() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [tools, setTools] = useState<ToolItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const [modelInfo, toolData] = await Promise.all([
        api<ModelInfo>("/models"),
        api<{ items: ToolItem[] }>("/tools"),
      ]);
      setModel(modelInfo);
      setTools(toolData.items);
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

  async function toggleTool(tool: ToolItem, enabled: boolean) {
    try {
      await api(`/tools/${tool.name}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      setTools((prev) => prev.map((item) => (item.name === tool.name ? { ...item, enabled } : item)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载模型配置…" />;
  if (!model) return <ErrorBanner message={error || "配置不可用"} />;

  return (
    <div>
      <PageHeader
        title="模型与工具"
        description="查看当前智能体运行模式、大模型提供方、向量库与可调用工具。管理员可停用高风险工具。"
        action={
          <Badge tone={model.mode === "deepseek" ? "success" : "warning"}>
            {model.mode === "deepseek" ? `${model.provider} 真实模型` : "规则演示模式"}
          </Badge>
        }
      />

      <ErrorBanner message={error} />

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        <Card className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Cpu className="h-4 w-4 text-indigo-500" />
            当前模型
          </div>
          <p className="mt-2 text-lg font-semibold text-slate-900">{model.model}</p>
          <p className="mt-1 text-[11px] text-slate-400">服务商：{model.provider}</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Server className="h-4 w-4 text-sky-500" />
            服务地址
          </div>
          <p className="mt-2 truncate text-sm font-semibold text-slate-900">{model.baseHost}</p>
          <p className="mt-1 text-[11px] text-slate-400">OpenAI 兼容 Chat Completions</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <KeyRound className="h-4 w-4 text-amber-500" />
            API Key
          </div>
          <p className="mt-2 text-sm font-semibold text-slate-900">{model.keyConfigured ? "已配置" : "未配置"}</p>
          <p className="mt-1 text-[11px] text-slate-400">仅保存在后端 apps/server/.env</p>
        </Card>

        <Card className="p-5">
          <div className="flex items-center gap-2 text-xs font-medium text-slate-500">
            <Gauge className="h-4 w-4 text-emerald-500" />
            工具与限额
          </div>
          <p className="mt-2 text-sm font-semibold text-slate-900">
            {model.toolCount} / {model.totalTools} 个工具可用
          </p>
          <p className="mt-1 text-[11px] text-slate-400">
            最多 {model.maxRounds} 轮 · {model.maxToolCalls} 次调用 · 历史 {model.historyLimit} 条
          </p>
        </Card>
      </div>

      <Card className="mt-4 flex flex-wrap items-center justify-between gap-3 px-5 py-4">
        <div className="flex flex-wrap gap-x-6 gap-y-2 text-[11px] text-slate-500">
          <span>
            大模型：
            <b className="text-slate-800">{model.llmProvider === "ollama" ? "Ollama 本地" : "DeepSeek 云端"}</b>
            {model.fallback ? "（不可用时自动降级）" : ""}
          </span>
          <span>
            向量库：<b className="text-slate-800">{model.vectorStore === "milvus" ? "Milvus" : "本地索引"}</b>
          </span>
          <span>
            缓存：<b className="text-slate-800">{model.cacheDriver === "redis" ? "Redis" : "进程内"}</b>
          </span>
          <span>
            审核器：<b className="text-slate-800">{model.review ? "开启" : "关闭"}</b>
          </span>
        </div>
        <Link href="/system" className="text-[11px] font-medium text-indigo-600 transition hover:text-indigo-700">
          查看系统状态 →
        </Link>
      </Card>

      {model.mode === "demo" ? (
        <div className="mt-4 rounded-md border border-amber-200 bg-amber-50 px-4 py-3 text-xs leading-relaxed text-amber-800">
          当前为规则演示模式，只支持课表、成绩、请假记录、报修记录、通知与知识检索，不会自动写入。将{" "}
          <code className="rounded bg-amber-100 px-1">apps/server/.env</code> 中的 AGENT_MODE 改为 deepseek 并重启后端即可启用完整能力。
        </div>
      ) : null}

      <Card className="mt-5 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
              <Wrench className="h-4 w-4 text-slate-400" />
              校园业务工具
            </h2>
            <p className="mt-0.5 text-[11px] text-slate-400">工具由模型按需调用，参数与结果都会记录到执行步骤。</p>
          </div>
          {isAdmin ? <Badge tone="brand">管理员可启停</Badge> : <Badge tone="neutral">只读</Badge>}
        </div>

        <div className="divide-y divide-slate-100">
          {tools.map((tool) => (
            <div key={tool.name} className="flex items-start justify-between gap-4 px-5 py-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="text-xs font-semibold text-slate-800">{tool.label}</p>
                  <code className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] text-slate-500">{tool.name}</code>
                  {tool.write ? <Badge tone="warning">写入</Badge> : <Badge tone="neutral">只读</Badge>}
                </div>
                <p className="mt-1.5 text-[11px] leading-relaxed text-slate-500">{tool.description}</p>
              </div>
              <div className="flex shrink-0 flex-col items-end gap-1">
                <Toggle
                  checked={tool.enabled}
                  disabled={!isAdmin}
                  onChange={(value) => void toggleTool(tool, value)}
                />
                <span className="text-[10px] text-slate-400">{tool.enabled ? "已启用" : "已停用"}</span>
              </div>
            </div>
          ))}
        </div>
      </Card>

      <div className="mt-5 grid gap-4 md:grid-cols-2">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <ShieldCheck className="h-4 w-4 text-emerald-500" />
            权限与安全
          </h2>
          <ul className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-500">
            <li>· 学生仅能访问本人课表、成绩、请假与报修；教师仅能访问本人任教课程数据。</li>
            <li>· 所有智能体工具调用复用服务端权限校验，模型无法绕过角色边界。</li>
            <li>· 写入操作会记录审计日志；审批结果以人工处理为准。</li>
            <li>· 会话、记忆与执行记录仅本人可见。</li>
          </ul>
        </Card>

        <Card className="p-5">
          <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">如何切换配置</h2>
          <div className="mt-3 space-y-2 text-[11px] leading-relaxed text-slate-500">
            <p>
              编辑 <code className="rounded bg-slate-100 px-1 py-0.5">apps/server/.env</code>：
            </p>
            <pre className="overflow-x-auto rounded-md bg-slate-900 px-3 py-2.5 text-[10px] leading-relaxed text-slate-300">{`AGENT_MODE=deepseek
LLM_PROVIDER=deepseek   # 或 ollama
DEEPSEEK_API_KEY=sk-...
OLLAMA_BASE_URL=http://localhost:11434
VECTOR_STORE=local      # 或 milvus
MILVUS_URL=http://localhost:19530`}</pre>
            <p>修改后重启后端生效。API Key 不会下发到浏览器。</p>
            <p>PostgreSQL / Milvus / Redis 可通过根目录 docker compose up -d 启动。</p>
            <p>停用某个工具后，智能体调用会收到明确失败结果，而不是静默跳过。</p>
          </div>
        </Card>
      </div>
    </div>
  );
}
