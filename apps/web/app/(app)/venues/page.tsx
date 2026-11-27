"use client";

import { useCallback, useEffect, useState } from "react";
import { Building2, CalendarDays, MapPin, Plus, Users, X } from "lucide-react";
import { api } from "@/lib/api";
import type { VenueBookingItem, VenueItem } from "@/lib/types";
import { Badge, Button, Card, EmptyState, ErrorBanner, LoadingBlock, Modal, PageHeader, fieldClass, labelClass } from "@/components/ui";

const formatDate = (s: string) => s.slice(0, 10);

const typeName: Record<string, string> = { classroom: "教室", study: "自习室", sports: "体育场馆", meeting: "会议室" };
const typeTone: Record<string, "info" | "success" | "warning" | "brand"> = { classroom: "info", study: "success", sports: "warning", meeting: "brand" };

export default function VenuesPage() {
  const [venues, setVenues] = useState<VenueItem[]>([]);
  const [bookings, setBookings] = useState<VenueBookingItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [bookOpen, setBookOpen] = useState(false);
  const [target, setTarget] = useState<VenueItem | null>(null);
  const [form, setForm] = useState({ date: "", startTime: "14:00", endTime: "16:00", purpose: "" });
  const [availability, setAvailability] = useState<Array<{ startTime: string; endTime: string; by: string }>>([]);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");

  const load = useCallback(async () => {
    try {
      const [v, b] = await Promise.all([
        api<{ items: VenueItem[] }>("/venues"),
        api<{ items: VenueBookingItem[] }>("/venues/bookings/mine"),
      ]);
      setVenues(v.items);
      setBookings(b.items);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function refreshAvailability(venueId: string, date: string) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) { setAvailability([]); return; }
    try {
      const data = await api<{ booked: Array<{ startTime: string; endTime: string; by: string }> }>(`/venues/${venueId}/availability?date=${date}`);
      setAvailability(data.booked);
    } catch { setAvailability([]); }
  }

  function openBooking(v: VenueItem) {
    setTarget(v);
    const tomorrow = new Date(Date.now() + 86400000);
    const d = `${tomorrow.getFullYear()}-${String(tomorrow.getMonth() + 1).padStart(2, "0")}-${String(tomorrow.getDate()).padStart(2, "0")}`;
    setForm({ date: d, startTime: "14:00", endTime: "16:00", purpose: "" });
    setFormError("");
    setBookOpen(true);
    void refreshAvailability(v.id, d);
  }

  async function submitBooking() {
    if (!target) return;
    setSubmitting(true);
    setFormError("");
    try {
      await api("/venues/bookings", {
        method: "POST",
        body: JSON.stringify({ venueId: target.id, ...form }),
      });
      setBookOpen(false);
      await load();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "预约失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelBooking(id: string) {
    if (!confirm("确定取消这个预约吗？")) return;
    try {
      await api(`/venues/bookings/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "取消失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载场地…" />;

  const activeBookings = bookings.filter((b) => b.status === "active");

  return (
    <div>
      <PageHeader
        title="场地预约"
        description="教室、自习室、体育场馆在线预约，自动检测时段冲突。也可以对智能助手说「帮我预约明天下午 2 点到 4 点的自习室」。"
      />
      <ErrorBanner message={error} />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {venues.map((v) => (
          <Card key={v.id} className="p-4">
            <div className="flex items-start justify-between">
              <div className="flex items-center gap-2">
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                  <Building2 className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-semibold text-slate-900">{v.name}</p>
                  <p className="text-[11px] text-slate-500"><MapPin className="mr-0.5 inline h-3 w-3" />{v.location}</p>
                </div>
              </div>
              <Badge tone={typeTone[v.type] ?? "neutral"}>{typeName[v.type] ?? v.type}</Badge>
            </div>
            <div className="mt-3 flex items-center gap-4 text-[11px] text-slate-500">
              <span className="flex items-center gap-1"><Users className="h-3 w-3" />容纳 {v.capacity} 人</span>
              <span className="flex items-center gap-1"><CalendarDays className="h-3 w-3" />开放 {v.openFrom}~{v.openTo}</span>
              <span>在约 {v.activeBookings} 单</span>
            </div>
            <Button size="sm" className="mt-3 w-full" onClick={() => openBooking(v)}>
              <Plus className="h-3.5 w-3.5" /> 预约
            </Button>
          </Card>
        ))}
      </div>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">我的预约（{activeBookings.length}）</h2>
        {bookings.length === 0 ? (
          <EmptyState icon={<CalendarDays className="h-8 w-8" />} title="暂无预约记录" />
        ) : (
          <div className="mt-3 grid gap-2">
            {bookings.map((b) => (
              <div key={b.id} className={`flex items-center justify-between rounded-md border border-slate-100 px-4 py-3 ${b.status === "cancelled" ? "opacity-50" : ""}`}>
                <div>
                  <p className="text-[13px] font-medium text-slate-800">{b.venueName}</p>
                  <p className="mt-0.5 text-[11px] text-slate-500">
                    {formatDate(b.date)} {b.startTime}~{b.endTime}{b.purpose ? ` · ${b.purpose}` : ""}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {b.status === "cancelled" ? <Badge tone="neutral">已取消</Badge> : <Badge tone="success">生效中</Badge>}
                  {b.status === "active" ? (
                    <Button variant="ghost" size="sm" onClick={() => cancelBooking(b.id)}>
                      <X className="h-3.5 w-3.5 text-rose-500" />
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={bookOpen} onClose={() => setBookOpen(false)} title={target ? `预约：${target.name}` : "预约场地"}>
        <div className="grid gap-3">
          <div>
            <label className={labelClass}>日期</label>
            <input
              type="date"
              className={fieldClass}
              value={form.date}
              onChange={(e) => {
                setForm({ ...form, date: e.target.value });
                if (target) void refreshAvailability(target.id, e.target.value);
              }}
            />
          </div>
          {availability.length > 0 ? (
            <div className="rounded-md bg-amber-50 px-3 py-2 text-[11px] text-amber-700">
              当天已被预约：{availability.map((a) => `${a.startTime}~${a.endTime}（${a.by}）`).join("、")}
            </div>
          ) : form.date ? (
            <div className="rounded-md bg-emerald-50 px-3 py-2 text-[11px] text-emerald-700">当天暂无其他预约</div>
          ) : null}
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>开始时间</label>
              <input type="time" className={fieldClass} value={form.startTime} onChange={(e) => setForm({ ...form, startTime: e.target.value })} />
            </div>
            <div>
              <label className={labelClass}>结束时间</label>
              <input type="time" className={fieldClass} value={form.endTime} onChange={(e) => setForm({ ...form, endTime: e.target.value })} />
            </div>
          </div>
          <div>
            <label className={labelClass}>用途（可选）</label>
            <input className={fieldClass} value={form.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} placeholder="例如：小组讨论" />
          </div>
          {target ? <p className="text-[11px] text-slate-400">开放时间 {target.openFrom}~{target.openTo} · 容纳 {target.capacity} 人</p> : null}
          {formError ? <p className="rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-600">{formError}</p> : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setBookOpen(false)}>取消</Button>
            <Button size="sm" loading={submitting} onClick={submitBooking}>确认预约</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
