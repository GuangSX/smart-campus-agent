export async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }

  const response = await fetch(`/api/v1${path}`, {
    ...init,
    headers,
    credentials: "include",
    cache: "no-store",
  });

  if (response.status === 401 && typeof window !== "undefined" && !window.location.pathname.startsWith("/login")) {
    window.location.href = "/login";
  }

  if (!response.ok) {
    const body = (await response.json().catch(() => null)) as { message?: string } | null;
    throw new Error(body?.message ?? `请求失败（${response.status}）`);
  }

  return (await response.json()) as T;
}

export function formatDateTime(value: string | Date) {
  const date = typeof value === "string" ? new Date(value) : value;
  if (Number.isNaN(date.getTime())) return "—";
  return new Intl.DateTimeFormat("zh-CN", {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  }).format(date);
}

export function formatDuration(ms: number | null) {
  if (ms === null) return "—";
  if (ms < 1000) return `${ms} ms`;
  if (ms < 60000) return `${(ms / 1000).toFixed(1)} s`;
  return `${Math.floor(ms / 60000)} 分 ${Math.round((ms % 60000) / 1000)} 秒`;
}

export const stepPhaseLabel: Record<string, string> = {
  route: "智能体调度",
  plan: "计划",
  handoff: "智能体交接",
  tool: "工具调用",
  check: "校验",
  review: "结果审核",
};

export const runStatusMap: Record<string, { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }> = {
  completed: { label: "已完成", tone: "success" },
  failed: { label: "失败", tone: "danger" },
  running: { label: "执行中", tone: "info" },
  waiting_confirm: { label: "待确认", tone: "warning" },
  awaiting_input: { label: "待补充", tone: "warning" },
  cancelled: { label: "已取消", tone: "neutral" },
};

export const leaveStatusMap: Record<string, { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }> = {
  pending: { label: "待审批", tone: "warning" },
  approved: { label: "已通过", tone: "success" },
  rejected: { label: "已驳回", tone: "danger" },
};

export const repairStatusMap: Record<string, { label: string; tone: "success" | "danger" | "warning" | "info" | "neutral" }> = {
  pending: { label: "待受理", tone: "warning" },
  processing: { label: "处理中", tone: "info" },
  resolved: { label: "已解决", tone: "success" },
};
