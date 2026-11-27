"use client";

import { useCallback, useEffect, useState } from "react";
import { Brain, Layers, Plus, Trash2 } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import type { MemoryItem } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  fieldClass,
  labelClass,
} from "@/components/ui";

export default function MemoryPage() {
  const [items, setItems] = useState<MemoryItem[]>([]);
  const [limit, setLimit] = useState(30);
  const [key, setKey] = useState("");
  const [value, setValue] = useState("");
  const [ttlDays, setTtlDays] = useState("0");
  const [compressing, setCompressing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: MemoryItem[]; limit: number }>("/memories");
      setItems(data.items);
      setLimit(data.limit);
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

  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    setSuccess("");
    setSaving(true);
    try {
      const payload: Record<string, unknown> = { key: key.trim(), value: value.trim() };
      if (Number(ttlDays) > 0) payload.ttlDays = Number(ttlDays);
      await api("/memories", { method: "POST", body: JSON.stringify(payload) });
      setKey("");
      setValue("");
      setTtlDays("0");
      setSuccess("偏好已保存，智能体下次对话会参考它调整称呼与措辞。");
      await load();
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  async function compress() {
    if (!window.confirm("将把最旧的偏好合并为一条「历史偏好摘要」，是否继续？")) return;
    setCompressing(true);
    setError("");
    setSuccess("");
    try {
      const result = await api<{ compressed: boolean; merged?: number; kept: number }>("/memories/compress", {
        method: "POST",
      });
      setSuccess(
        result.compressed
          ? `已合并 ${result.merged} 条旧偏好，当前保留 ${result.kept} 条。`
          : `当前只有 ${result.kept} 条偏好，未达到压缩阈值。`,
      );
      await load();
      setTimeout(() => setSuccess(""), 5000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "压缩失败");
    } finally {
      setCompressing(false);
    }
  }

  async function remove(item: MemoryItem) {
    if (!window.confirm(`确认删除偏好「${item.key}」？`)) return;
    try {
      await api(`/memories/${item.id}`, { method: "DELETE" });
      setItems((prev) => prev.filter((memory) => memory.id !== item.id));
    } catch (err) {
      setError(err instanceof Error ? err.message : "删除失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载长期记忆…" />;

  return (
    <div>
      <PageHeader
        title="长期记忆"
        description="保存称呼、校区等个人偏好，仅用于调整智能体的称呼与措辞，不作为业务事实依据。可设置有效期，过期后自动失效。"
        action={
          <div className="flex items-center gap-2">
            <Badge tone="neutral">{items.length} / {limit} 条</Badge>
            <Button variant="secondary" size="sm" loading={compressing} onClick={() => void compress()}>
              <Layers className="h-3.5 w-3.5" />
              压缩记忆
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} />
      {success ? (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {success}
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_360px]">
        <Card className="p-4">
          <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">已保存的偏好</h2>
          <p className="mt-0.5 text-[11px] text-slate-400">仅本人可见，管理员也无法读取。</p>

          {items.length === 0 ? (
            <EmptyState
              icon={<Brain className="h-10 w-10" />}
              title="还没有保存偏好"
              description="试试添加「称呼=小明」，助手会用它来称呼你。"
            />
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {items.map((item) => (
                <div key={item.id} className="flex items-start justify-between gap-3 py-3 first:pt-0 last:pb-0">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <Badge tone="brand">{item.key}</Badge>
                      {item.expiresAt ? (
                        <Badge tone="warning">有效期至 {formatDateTime(item.expiresAt)}</Badge>
                      ) : (
                        <span className="text-[10px] text-slate-400">长期有效</span>
                      )}
                      <span className="text-[10px] text-slate-400">{formatDateTime(item.updatedAt)}</span>
                    </div>
                    <p className="mt-1.5 text-xs leading-relaxed text-slate-600">{item.value}</p>
                  </div>
                  <button
                    onClick={() => void remove(item)}
                    className="rounded-md p-1.5 text-slate-400 transition hover:bg-rose-50 hover:text-rose-600"
                    title="删除"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card className="h-fit p-4">
          <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">添加偏好</h2>
          <form onSubmit={save} className="mt-3 space-y-3">
            <div>
              <label className={labelClass}>键名</label>
              <input
                className={fieldClass}
                value={key}
                onChange={(event) => setKey(event.target.value)}
                placeholder="例如：称呼 / 常驻校区"
                maxLength={20}
              />
            </div>
            <div>
              <label className={labelClass}>内容</label>
              <input
                className={fieldClass}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                placeholder="例如：小明 / 东校区"
                maxLength={200}
              />
            </div>
            <div>
              <label className={labelClass}>有效期</label>
              <select className={fieldClass} value={ttlDays} onChange={(event) => setTtlDays(event.target.value)}>
                <option value="0">长期有效</option>
                <option value="7">7 天</option>
                <option value="30">30 天</option>
                <option value="90">90 天</option>
                <option value="365">1 年</option>
              </select>
            </div>
            <Button type="submit" loading={saving} className="w-full" disabled={!key.trim() || !value.trim()}>
              <Plus className="h-4 w-4" />
              保存偏好
            </Button>
            <p className="text-[10px] leading-relaxed text-slate-400">
              同名键会覆盖旧值。请勿保存密码、证件号等敏感信息。
            </p>
          </form>
        </Card>
      </div>
    </div>
  );
}
