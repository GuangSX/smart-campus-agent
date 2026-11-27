"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarDays, MapPin, Timer, WashingMachine, X } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import type { LaundryBookingInfo, LaundryMachineInfo, LaundryRoomInfo, LaundrySlot } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  fieldClass,
  labelClass,
} from "@/components/ui";

const machineType: Record<string, string> = { washer: "洗衣机", dryer: "烘干机" };

function tomorrow() {
  const date = new Date(Date.now() + 86400000);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export default function LaundryPage() {
  const [rooms, setRooms] = useState<LaundryRoomInfo[]>([]);
  const [bookings, setBookings] = useState<LaundryBookingInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState<LaundryMachineInfo | null>(null);
  const [date, setDate] = useState(tomorrow());
  const [slots, setSlots] = useState<LaundrySlot[]>([]);
  const [slotsLoading, setSlotsLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    try {
      const [roomData, bookingData] = await Promise.all([
        api<{ items: LaundryRoomInfo[] }>("/laundry/rooms"),
        api<{ items: LaundryBookingInfo[] }>("/laundry/bookings/mine"),
      ]);
      setRooms(roomData.items);
      setBookings(bookingData.items);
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

  const loadSlots = useCallback(async (machineCode: string, day: string) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
    setSlotsLoading(true);
    try {
      const data = await api<{ slots: LaundrySlot[] }>(`/laundry/machines/${machineCode}/slots?date=${day}`);
      setSlots(data.slots);
    } catch (err) {
      setSlots([]);
      setFormError(err instanceof Error ? err.message : "时段加载失败");
    } finally {
      setSlotsLoading(false);
    }
  }, []);

  function openMachine(machine: LaundryMachineInfo) {
    setTarget(machine);
    setFormError("");
    setNotice("");
    setOpen(true);
    void loadSlots(machine.code, date);
  }

  async function submitBooking(slot: LaundrySlot) {
    if (!target) return;
    setSubmitting(true);
    setFormError("");
    setNotice("");
    try {
      await api("/laundry/bookings", {
        method: "POST",
        body: JSON.stringify({ machineCode: target.code, date, startHour: slot.startHour }),
      });
      setNotice(`已预约 ${target.code} ${date} ${slot.startHour}:00-${slot.endHour}:00，费用已从校园卡扣除。`);
      await Promise.all([loadSlots(target.code, date), load()]);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "预约失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function cancelBooking(id: string) {
    if (!confirm("确定取消这条洗衣预约吗？费用将退回校园卡。")) return;
    try {
      await api(`/laundry/bookings/${id}`, { method: "DELETE" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "取消失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载洗衣房…" />;

  const activeBookings = bookings.filter((item) => item.status === "ACTIVE");

  return (
    <div>
      <PageHeader
        title="洗衣房预约"
        description="按整点时段预约洗衣机与烘干机，预约即从校园卡扣费，取消自动退款。也可以对智能助手说「帮我约明天 10 点的洗衣机」。"
      />
      <ErrorBanner message={error} />

      <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
        {rooms.map((room) => (
          <Card key={room.id} className="p-4">
            <div className="flex items-center gap-2">
              <div className="flex h-9 w-9 items-center justify-center rounded-md bg-sky-50 text-sky-600">
                <WashingMachine className="h-4 w-4" />
              </div>
              <div>
                <p className="text-sm font-semibold text-slate-900">{room.name}</p>
                <p className="text-[11px] text-slate-500">
                  <MapPin className="mr-0.5 inline h-3 w-3" />
                  {room.building}
                </p>
              </div>
            </div>
            <div className="mt-3 space-y-2">
              {room.machines.map((machine) => (
                <div key={machine.id} className="flex items-center justify-between rounded-md border border-slate-100 px-3 py-2">
                  <div>
                    <p className="text-[12px] font-medium text-slate-800">
                      {machine.code} · {machineType[machine.type] ?? machine.type}
                    </p>
                    <p className="text-[11px] text-slate-400">¥{machine.priceYuan} / 小时</p>
                  </div>
                  <div className="flex items-center gap-2">
                    {machine.status !== "IDLE" ? <Badge tone="warning">维护中</Badge> : null}
                    <Button size="sm" variant="secondary" disabled={machine.status !== "IDLE"} onClick={() => openMachine(machine)}>
                      选时段
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ))}
      </div>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">我的洗衣预约（生效中 {activeBookings.length}）</h2>
        {bookings.length === 0 ? (
          <EmptyState icon={<CalendarDays className="h-8 w-8" />} title="暂无洗衣预约" />
        ) : (
          <div className="mt-3 space-y-2">
            {bookings.map((item) => (
              <div
                key={item.id}
                className={`flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-100 px-3 py-2.5 ${
                  item.status === "CANCELLED" ? "opacity-50" : ""
                }`}
              >
                <div>
                  <p className="text-[13px] font-medium text-slate-800">
                    {item.roomName} · {item.machineCode}
                  </p>
                  <p className="text-[11px] text-slate-500">
                    {item.date} {String(item.startHour).padStart(2, "0")}:00-{String(item.endHour).padStart(2, "0")}:00 · ¥
                    {item.priceYuan} · 创建于 {formatDateTime(item.createdAt)}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {item.status === "ACTIVE" ? <Badge tone="success">生效中</Badge> : <Badge tone="neutral">已取消</Badge>}
                  {item.status === "ACTIVE" ? (
                    <Button variant="secondary" size="sm" onClick={() => cancelBooking(item.id)}>
                      <X className="h-3.5 w-3.5 text-rose-500" /> 取消预约
                    </Button>
                  ) : null}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Modal open={open} onClose={() => setOpen(false)} title={target ? `选择时段：${target.code}` : "选择时段"}>
        <div className="grid gap-3">
          <div>
            <label className={labelClass}>日期</label>
            <input
              type="date"
              className={fieldClass}
              value={date}
              min={tomorrow()}
              onChange={(e) => {
                setDate(e.target.value);
                setNotice("");
                setFormError("");
                if (target) void loadSlots(target.code, e.target.value);
              }}
            />
          </div>
          <div className="flex items-center gap-2 text-[11px] text-slate-400">
            <Timer className="h-3.5 w-3.5" /> 每个时段 1 小时，预约成功后立即扣费
          </div>

          {slotsLoading ? (
            <p className="py-6 text-center text-[12px] text-slate-400">正在加载时段…</p>
          ) : slots.length === 0 ? (
            <p className="py-6 text-center text-[12px] text-slate-400">当天暂无可预约时段</p>
          ) : (
            <div className="grid grid-cols-3 gap-2">
              {slots.map((slot) => {
                const label = `${String(slot.startHour).padStart(2, "0")}:00`;
                const disabled = !slot.available;
                return (
                  <button
                    key={slot.startHour}
                    type="button"
                    disabled={disabled || submitting}
                    onClick={() => void submitBooking(slot)}
                    className={`rounded-md border px-2 py-2 text-[12px] transition ${
                      disabled
                        ? "cursor-not-allowed border-slate-100 bg-slate-50 text-slate-300"
                        : "border-indigo-200 text-indigo-700 hover:border-indigo-400 hover:bg-indigo-50"
                    }`}
                  >
                    {label}
                    {slot.mine ? <span className="ml-1 text-[10px] text-emerald-600">我的</span> : null}
                    {disabled && !slot.mine ? <span className="ml-1 text-[10px]">已约</span> : null}
                  </button>
                );
              })}
            </div>
          )}

          {notice ? <p className="rounded-md bg-emerald-50 px-3 py-2 text-[12px] text-emerald-700">{notice}</p> : null}
          {formError ? <p className="rounded-md bg-rose-50 px-3 py-2 text-[12px] text-rose-600">{formError}</p> : null}
          <div className="flex justify-end">
            <Button variant="secondary" size="sm" onClick={() => setOpen(false)}>
              关闭
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
