"use client";

import { useCallback, useEffect, useState } from "react";
import { Bell, CheckCheck, Megaphone, Plus } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { NoticeItem } from "@/lib/types";
import { Badge, Button, Card, EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, fieldClass, labelClass } from "@/components/ui";

const categoryTone: Record<string, "info" | "warning" | "success" | "neutral"> = {
  教务: "info",
  后勤: "success",
  学工: "warning",
};

export default function NoticesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<NoticeItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [onlyUnread, setOnlyUnread] = useState(false);
  const [publishOpen, setPublishOpen] = useState(false);
  const [form, setForm] = useState({ title: "", category: "教务", content: "", targetRole: "all", targetClass: "" });
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: NoticeItem[]; unread: number }>("/notices");
      setItems(data.items);
      setUnread(data.unread);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function markRead(id: string) {
    try {
      await api(`/notices/${id}/read`, { method: "POST" });
      setItems((prev) => prev.map((n) => (n.id === id ? { ...n, read: true } : n)));
      setUnread((u) => Math.max(0, u - 1));
    } catch { /* 忽略 */ }
  }

  async function markAllRead() {
    try {
      await api("/notices/read-all", { method: "POST" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "操作失败");
    }
  }

  async function publish() {
    if (!form.title.trim() || !form.content.trim()) { alert("请填写标题和内容"); return; }
    setSubmitting(true);
    try {
      await api("/notices", { method: "POST", body: JSON.stringify(form) });
      setPublishOpen(false);
      setForm({ title: "", category: "教务", content: "", targetRole: "all", targetClass: "" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "发布失败");
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <LoadingBlock text="正在加载通知…" />;

  const shown = onlyUnread ? items.filter((n) => !n.read) : items;
  const canPublish = user?.role === "admin" || user?.role === "teacher";

  return (
    <div>
      <PageHeader
        title="通知中心"
        description="按角色与班级定向推送的校园公告，支持已读状态跟踪。"
        action={
          <div className="flex items-center gap-2">
            <Button variant={onlyUnread ? "primary" : "secondary"} size="sm" onClick={() => setOnlyUnread((v) => !v)}>
              只看未读{unread > 0 ? `（${unread}）` : ""}
            </Button>
            {unread > 0 ? (
              <Button variant="secondary" size="sm" onClick={markAllRead}>
                <CheckCheck className="h-3.5 w-3.5" /> 全部已读
              </Button>
            ) : null}
            {canPublish ? (
              <Button size="sm" onClick={() => setPublishOpen(true)}>
                <Plus className="h-3.5 w-3.5" /> 发布通知
              </Button>
            ) : null}
          </div>
        }
      />
      <ErrorBanner message={error} />

      {shown.length === 0 ? (
        <EmptyState icon={<Bell className="h-10 w-10" />} title={onlyUnread ? "没有未读通知" : "暂无通知"} />
      ) : (
        <div className="grid gap-3">
          {shown.map((n) => (
            <Card key={n.id} className={`p-4 transition ${n.read ? "opacity-70" : ""}`}>
              <div className="flex items-start gap-3">
                <div className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-md ${n.read ? "bg-slate-100 text-slate-400" : "bg-indigo-50 text-indigo-600"}`}>
                  <Megaphone className="h-4 w-4" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className={`text-sm ${n.read ? "font-medium text-slate-600" : "font-semibold text-slate-900"}`}>{n.title}</h3>
                    <Badge tone={categoryTone[n.category] ?? "neutral"}>{n.category}</Badge>
                    {n.targetRole !== "all" ? <Badge tone="neutral">定向：{n.targetRole === "student" ? "学生" : n.targetRole === "teacher" ? "教师" : "管理员"}</Badge> : null}
                    {!n.read ? <span className="inline-block h-2 w-2 rounded-full bg-rose-500" /> : null}
                  </div>
                  <p className="mt-1 whitespace-pre-wrap text-[13px] leading-6 text-slate-600">{n.content}</p>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {n.publisher} · {formatDateTime(n.publishedAt)}
                  </p>
                </div>
                {!n.read ? (
                  <Button variant="secondary" size="sm" onClick={() => markRead(n.id)}>标记已读</Button>
                ) : null}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal open={publishOpen} onClose={() => setPublishOpen(false)} title="发布通知">
        <div className="grid gap-3">
          <div>
            <label className={labelClass}>标题</label>
            <input className={fieldClass} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>分类</label>
              <select className={fieldClass} value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })}>
                <option>教务</option><option>学工</option><option>后勤</option><option>其他</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>定向角色</label>
              <select className={fieldClass} value={form.targetRole} onChange={(e) => setForm({ ...form, targetRole: e.target.value })}>
                <option value="all">所有人</option>
                <option value="student">仅学生</option>
                <option value="teacher">仅教师</option>
                <option value="admin">仅管理员</option>
              </select>
            </div>
          </div>
          <div>
            <label className={labelClass}>内容</label>
            <textarea className={fieldClass} rows={4} value={form.content} onChange={(e) => setForm({ ...form, content: e.target.value })} />
          </div>
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setPublishOpen(false)}>取消</Button>
            <Button size="sm" loading={submitting} onClick={publish}>发布</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
