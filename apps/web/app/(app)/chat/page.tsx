"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowDown,
  ArrowRightLeft,
  Bot,
  CheckCircle2,
  ChevronRight,
  ClipboardList,
  GitBranch,
  ListTree,
  MessageSquarePlus,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wrench,
} from "lucide-react";
import { api, formatDateTime, formatDuration, runStatusMap, stepPhaseLabel } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { AgentRun, Conversation, ConversationDetail, Message, ModelInfo, RunStep } from "@/lib/types";
import { Badge, Button, Card, EmptyState, LoadingBlock, Spinner, cx } from "@/components/ui";

const examplePrompts: Record<string, string[]> = {
  student: [
    "我这周的课表是什么？",
    "帮我查一下我的成绩",
    "如何申请奖学金？",
    "宿舍网络坏了，帮我报修：A3-402，无法连接校园网",
  ],
  teacher: [
    "我这学期教哪些课程？",
    "我教的课程里学生成绩怎么样？",
    "有学生提交请假申请吗？",
    "学生请假管理规定是什么？",
  ],
  admin: [
    "全校还有多少待审批的请假？",
    "本周有哪些课程安排？",
    "校园卡补办流程是什么？",
    "帮我看一下所有报修工单",
  ],
};

const phaseIcon: Record<string, React.ElementType> = {
  route: GitBranch,
  plan: ListTree,
  handoff: ArrowRightLeft,
  tool: Wrench,
  check: CheckCircle2,
  review: ShieldCheck,
};

function StepItem({ step }: { step: RunStep }) {
  const Icon = phaseIcon[step.phase] ?? ChevronRight;
  return (
    <details className="group rounded-md border border-slate-100 bg-slate-50/60">
      <summary className="flex cursor-pointer list-none items-center gap-2 px-2.5 py-2">
        <Icon className="h-3.5 w-3.5 shrink-0 text-indigo-500" />
        <span className="flex-1 truncate text-[11px] font-medium text-slate-700">
          {step.tool ?? stepPhaseLabel[step.phase] ?? step.phase}
        </span>
        <span className="text-[10px] text-slate-400">{step.durationMs > 0 ? `${step.durationMs}ms` : ""}</span>
        <ChevronRight className="h-3 w-3 shrink-0 text-slate-400 transition group-open:rotate-90" />
      </summary>
      <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all border-t border-slate-100 px-2.5 py-2 text-[10px] leading-relaxed text-slate-500">
        {step.detail}
      </pre>
    </details>
  );
}

function RunMeta({ run }: { run: AgentRun }) {
  const status = runStatusMap[run.status] ?? { label: run.status, tone: "neutral" as const };
  return (
    <div className="space-y-2.5">
      <div className="flex flex-wrap items-center gap-1.5">
        <Badge tone={status.tone}>{status.label}</Badge>
        <Badge tone="neutral">{run.model}</Badge>
      </div>
      <div className="grid grid-cols-3 gap-2 text-center">
        <div className="rounded-md bg-slate-50 py-2">
          <p className="text-[10px] text-slate-400">耗时</p>
          <p className="mt-0.5 text-xs font-medium text-slate-700">{formatDuration(run.durationMs)}</p>
        </div>
        <div className="rounded-md bg-slate-50 py-2">
          <p className="text-[10px] text-slate-400">tokens</p>
          <p className="mt-0.5 text-xs font-medium text-slate-700">{run.tokenUsage}</p>
        </div>
        <div className="rounded-md bg-slate-50 py-2">
          <p className="text-[10px] text-slate-400">步骤</p>
          <p className="mt-0.5 text-xs font-medium text-slate-700">{run.steps.length}</p>
        </div>
      </div>
      <p className="text-[10px] text-slate-400">{formatDateTime(run.createdAt)} · {run.routeReason}</p>
      <div className="space-y-1.5">
        {run.steps.map((step) => (
          <StepItem key={step.id} step={step} />
        ))}
      </div>
    </div>
  );
}

export default function ChatPage() {
  const { user } = useAuth();
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeId, setActiveId] = useState("");
  const [detail, setDetail] = useState<ConversationDetail | null>(null);
  const [model, setModel] = useState<ModelInfo | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const wasBusyRef = useRef(false);

  const loadDetail = useCallback(async (id: string) => {
    const data = await api<ConversationDetail>(`/conversations/${id}`);
    setDetail(data);
  }, []);

  const loadConversations = useCallback(async () => {
    const data = await api<{ items: Conversation[] }>("/conversations");
    if (data.items.length === 0) {
      const created = await api<{ id: string; title: string; updatedAt: string }>("/conversations", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const conversation: Conversation = { ...created, busy: false, messageCount: 0 };
      setConversations([conversation]);
      setActiveId(created.id);
      return;
    }
    setConversations(data.items);
    setActiveId((prev) => (prev && data.items.some((item) => item.id === prev) ? prev : data.items[0].id));
  }, []);

  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [modelInfo] = await Promise.all([api<ModelInfo>("/models"), loadConversations()]);
        if (mounted) setModel(modelInfo);
      } catch (err) {
        if (mounted) setError(err instanceof Error ? err.message : "加载会话失败");
      } finally {
        if (mounted) setLoading(false);
      }
    })();
    return () => {
      mounted = false;
    };
  }, [loadConversations]);

  useEffect(() => {
    if (!activeId) return;
    setDetail(null);
    loadDetail(activeId).catch((err) => setError(err instanceof Error ? err.message : "加载会话失败"));
  }, [activeId, loadDetail]);

  const busy = Boolean(detail?.conversation.busy) || sending;

  useEffect(() => {
    if (!busy || !activeId) return;
    const timer = setInterval(() => {
      void loadDetail(activeId).catch(() => undefined);
      void loadConversations().catch(() => undefined);
    }, 1600);
    return () => clearInterval(timer);
  }, [busy, activeId, loadDetail, loadConversations]);

  useEffect(() => {
    // 只有助手正在运行（持续追加消息）或刚从运行态结束（最后一条结果落定）时才滚到底。
    // 初次加载已有历史、切换到另一个会话这类"非运行中"的 messages 变化，不触发自动滚动。
    const shouldAutoScroll = busy || wasBusyRef.current;
    wasBusyRef.current = busy;
    if (!shouldAutoScroll) return;
    bottomRef.current?.scrollIntoView({ behavior: busy ? "smooth" : "auto" });
  }, [detail?.messages.length, busy]);

  async function send(text?: string) {
    const content = (text ?? input).trim();
    if (!content || sending || !activeId) return;

    setSending(true);
    setError("");
    setInput("");

    const optimistic: Message = {
      id: `temp-${Date.now()}`,
      role: "user",
      content,
      createdAt: new Date().toISOString(),
    };
    setDetail((prev) => (prev ? { ...prev, messages: [...prev.messages, optimistic] } : prev));

    try {
      await api<{ run: AgentRun }>(`/conversations/${activeId}/runs`, {
        method: "POST",
        body: JSON.stringify({ input: content, requestId: crypto.randomUUID() }),
      });
      await loadDetail(activeId);
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : "任务执行失败");
      await loadDetail(activeId).catch(() => undefined);
    } finally {
      setSending(false);
    }
  }

  async function resolveConfirm(runId: string, action: "confirm" | "reject") {
    if (confirming) return;
    setConfirming(true);
    setError("");
    try {
      await api<{ run: AgentRun }>(`/runs/${runId}/${action}`, { method: "POST", body: JSON.stringify({}) });
      await loadDetail(activeId);
      await loadConversations();
    } catch (err) {
      setError(err instanceof Error ? err.message : action === "confirm" ? "确认执行失败" : "取消失败");
      await loadDetail(activeId).catch(() => undefined);
    } finally {
      setConfirming(false);
    }
  }

  async function newConversation() {
    try {
      const created = await api<{ id: string; title: string; updatedAt: string }>("/conversations", {
        method: "POST",
        body: JSON.stringify({}),
      });
      const conversation: Conversation = { ...created, busy: false, messageCount: 0 };
      setConversations((prev) => [conversation, ...prev]);
      setActiveId(created.id);
      setDetail({ conversation, messages: [], runs: [] });
    } catch (err) {
      setError(err instanceof Error ? err.message : "新建会话失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载智能助手…" />;

  const prompts = examplePrompts[user?.role ?? "student"];
  const latestRun = detail?.runs[0];
  const waitingConfirmRun = detail?.runs.find(
    (run) => run.status === "waiting_confirm" && run.pendingConfirm && run.pendingConfirm.length > 0,
  );
  const messages = detail?.messages ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-[21px] tracking-[0.01em] text-slate-900 md:text-[25px]">智能助手</h1>
          <p className="mt-1 text-sm text-slate-500">用自然语言查询校园数据、办理请假与报修，执行过程可追溯。</p>
        </div>
        <div className="flex items-center gap-2">
          {model ? (
            <Badge tone={model.mode === "deepseek" ? "success" : "warning"}>
              {model.mode === "deepseek" ? `DeepSeek · ${model.model}` : "规则演示模式"}
            </Badge>
          ) : null}
          <Button variant="secondary" size="sm" onClick={() => void newConversation()}>
            <MessageSquarePlus className="h-3.5 w-3.5" />
            新会话
          </Button>
        </div>
      </div>

      {error ? (
        <div className="rounded-md border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}

      <div className="flex gap-2 overflow-x-auto pb-1 xl:hidden">
        {conversations.map((conversation) => (
          <button
            key={conversation.id}
            onClick={() => setActiveId(conversation.id)}
            className={cx(
              "shrink-0 rounded-full px-3 py-1.5 text-[11px] transition",
              conversation.id === activeId ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200",
            )}
          >
            {conversation.title}
          </button>
        ))}
      </div>

      <div className="grid gap-4 xl:h-[calc(100vh-11.5rem)] xl:grid-cols-[230px_minmax(0,1fr)_320px]">
        <Card className="hidden min-h-0 flex-col xl:flex">
          <div className="flex items-center justify-between border-b border-slate-100 px-3.5 py-3">
            <p className="text-xs font-semibold text-slate-800">我的会话</p>
            <button
              onClick={() => void newConversation()}
              className="rounded-md p-1 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
              title="新建会话"
            >
              <MessageSquarePlus className="h-4 w-4" />
            </button>
          </div>
          <div className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {conversations.map((conversation) => (
              <button
                key={conversation.id}
                onClick={() => setActiveId(conversation.id)}
                className={cx(
                  "w-full rounded-sm border-l-2 px-3 py-2.5 text-left transition",
                  conversation.id === activeId
                    ? "border-amber-500 bg-slate-50"
                    : "border-transparent hover:bg-slate-50",
                )}
              >
                <p
                  className={cx(
                    "truncate text-xs",
                    conversation.id === activeId ? "font-medium text-indigo-700" : "text-slate-700",
                  )}
                >
                  {conversation.title}
                </p>
                <p className="mt-0.5 text-[10px] text-slate-400">
                  {conversation.messageCount ?? 0} 条消息 · {formatDateTime(conversation.updatedAt)}
                </p>
              </button>
            ))}
          </div>
          <div className="border-t border-slate-100 px-3.5 py-3 text-[10px] leading-relaxed text-slate-400">
            会话与记忆仅本人可见，管理员也无法读取他人对话。
          </div>
        </Card>

        <Card className="flex h-[calc(100vh-15rem)] min-h-[520px] flex-col overflow-hidden xl:h-auto xl:min-h-0">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-sm bg-[#14231e] text-white">
                <Bot className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <p className="truncate text-xs font-semibold text-slate-800">{detail?.conversation.title ?? "新会话"}</p>
                <p className="text-[10px] text-slate-400">智校助手 · 校园事务智能体</p>
              </div>
            </div>
            {busy ? (
              <span className="flex items-center gap-1.5 text-[11px] text-indigo-600">
                <Spinner className="h-3 w-3" />
                处理中
              </span>
            ) : null}
          </div>

          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5">
            {messages.length === 0 && !busy ? (
              <div className="flex h-full flex-col items-center justify-center px-4 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-sm border border-slate-200 text-indigo-600">
                  <Sparkles className="h-6 w-6" />
                </div>
                <h2 className="mt-4 font-display text-[17px] tracking-[0.02em] text-slate-900">你好，我是智校助手</h2>
                <p className="mt-1.5 max-w-sm text-xs leading-relaxed text-slate-500">
                  我可以查询课表成绩、检索校园制度、提交请假与报修。试试下面的问题：
                </p>
                <div className="mt-5 grid w-full max-w-md gap-2 sm:grid-cols-2">
                  {prompts.map((prompt) => (
                    <button
                      key={prompt}
                      onClick={() => setInput(prompt)}
                      className="rounded-md border border-slate-200 bg-white px-3 py-2.5 text-left text-[11px] leading-relaxed text-slate-600 transition hover:border-indigo-400 hover:text-indigo-700"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {messages.map((message) => {
              const isUser = message.role === "user";
              const failed = !isUser && message.content.startsWith("处理失败");
              return (
                <div key={message.id} className={cx("flex gap-2.5", isUser ? "justify-end" : "justify-start")}>
                  {!isUser ? (
                    <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-[#14231e] text-white">
                      <Bot className="h-3.5 w-3.5" />
                    </div>
                  ) : null}
                  <div className={cx("max-w-[86%]", isUser ? "items-end" : "")}>
                    <div
                      className={cx(
                        "rounded-md px-3.5 py-2.5 text-sm",
                        isUser
                          ? "rounded-br-[2px] bg-indigo-600 text-white"
                          : failed
                            ? "rounded-bl-[2px] border border-rose-200 bg-rose-50 text-rose-700"
                            : "rounded-bl-[2px] border border-slate-200 bg-white",
                      )}
                    >
                      {isUser ? (
                        <p className="whitespace-pre-wrap leading-relaxed">{message.content}</p>
                      ) : (
                        <div className="markdown-body">
                          <ReactMarkdown remarkPlugins={[remarkGfm]}>{message.content}</ReactMarkdown>
                        </div>
                      )}
                    </div>
                    <p className={cx("mt-1 text-[10px] text-slate-400", isUser ? "text-right" : "")}>
                      {formatDateTime(message.createdAt)}
                    </p>
                  </div>
                </div>
              );
            })}

            {waitingConfirmRun ? (
              <div className="flex gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-amber-600 text-white">
                  <ShieldAlert className="h-3.5 w-3.5" />
                </div>
                <div className="max-w-[86%] flex-1 rounded-md rounded-bl-[2px] border border-amber-200 bg-amber-50/70 px-4 py-3">
                  <p className="text-sm font-semibold text-amber-900">高风险操作待确认</p>
                  <p className="mt-0.5 text-[11px] leading-relaxed text-amber-700">
                    助手请求执行以下写入操作，确认后将真实写入数据库；取消则不会写入任何数据。
                  </p>
                  <div className="mt-2.5 space-y-2">
                    {waitingConfirmRun.pendingConfirm!.map((call) => (
                      <div key={call.id} className="rounded-sm border border-amber-200/70 bg-white px-3 py-2.5">
                        <div className="flex items-center gap-2">
                          <Badge tone={call.write ? "warning" : "neutral"}>{call.label}</Badge>
                          {call.write ? <span className="text-[10px] font-medium text-amber-600">写入操作</span> : null}
                        </div>
                        {Object.keys(call.args).length > 0 ? (
                          <dl className="mt-1.5 space-y-0.5">
                            {Object.entries(call.args).map(([key, value]) => (
                              <div key={key} className="flex gap-2 text-[11px] leading-relaxed">
                                <dt className="shrink-0 text-slate-400">{key}：</dt>
                                <dd className="break-all text-slate-700">{String(value)}</dd>
                              </div>
                            ))}
                          </dl>
                        ) : null}
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 flex items-center gap-2">
                    <Button size="sm" onClick={() => void resolveConfirm(waitingConfirmRun.id, "confirm")} loading={confirming}>
                      确认执行
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => void resolveConfirm(waitingConfirmRun.id, "reject")}
                      disabled={confirming}
                    >
                      取消
                    </Button>
                  </div>
                </div>
              </div>
            ) : busy ? (
              <div className="flex gap-2.5">
                <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-sm bg-[#14231e] text-white">
                  <Bot className="h-3.5 w-3.5" />
                </div>
                <div className="flex items-center gap-1.5 rounded-md rounded-bl-[2px] border border-slate-200 bg-white px-4 py-3">
                  <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" />
                  <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" style={{ animationDelay: "0.15s" }} />
                  <span className="thinking-dot h-1.5 w-1.5 rounded-full bg-indigo-400" style={{ animationDelay: "0.3s" }} />
                  <span className="ml-1 text-[11px] text-slate-400">正在查询校园数据…</span>
                </div>
              </div>
            ) : null}

            <div ref={bottomRef} />
          </div>

          <div className="border-t border-slate-100 bg-white px-3.5 py-3">
            <div className="flex items-end gap-2">
              <textarea
                value={input}
                onChange={(event) => setInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    void send();
                  }
                }}
                rows={2}
                placeholder="输入你的问题，例如：帮我提交数据库原理的病假申请"
                className="max-h-32 min-h-[44px] flex-1 resize-none rounded-md border border-slate-300 bg-white px-3 py-2.5 text-sm text-slate-800 outline-none transition placeholder:text-slate-400 focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
              />
              <Button onClick={() => void send()} loading={sending} className="h-[44px] shrink-0">
                <Send className="h-4 w-4" />
                发送
              </Button>
            </div>
            <p className="mt-1.5 flex items-center gap-1 text-[10px] text-slate-400">
              <ClipboardList className="h-3 w-3" />
              Enter 发送 · Shift + Enter 换行 · 写入类操作会真实入库
            </p>
          </div>
        </Card>

        <Card className="hidden min-h-0 flex-col xl:flex">
          <div className="flex items-center justify-between border-b border-slate-100 px-4 py-3">
            <p className="text-xs font-semibold text-slate-800">执行详情</p>
            <ArrowDown className="h-3.5 w-3.5 text-slate-400" />
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto p-3">
            {latestRun ? (
              <RunMeta run={latestRun} />
            ) : (
              <EmptyState
                icon={<ListTree className="h-8 w-8" />}
                title="暂无执行记录"
                description="发送任务后，这里会显示模型计划、工具调用参数与返回结果。"
              />
            )}
          </div>
          <div className="border-t border-slate-100 px-4 py-3 text-[10px] leading-relaxed text-slate-400">
            展示可读执行摘要，不包含模型隐藏思维链。工具结果以数据库实际写入为准。
          </div>
        </Card>
      </div>

      {latestRun ? (
        <Card className="p-4 xl:hidden">
          <p className="mb-3 text-xs font-semibold text-slate-800">执行详情 · 最近一次任务</p>
          <RunMeta run={latestRun} />
        </Card>
      ) : null}
    </div>
  );
}
