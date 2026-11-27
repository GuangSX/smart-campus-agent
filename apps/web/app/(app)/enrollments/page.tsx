"use client";

import { useCallback, useEffect, useState } from "react";
import { BookMarked, Minus, Plus, Users } from "lucide-react";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { MyEnrollment, OpenCourse } from "@/lib/types";
import { Badge, Button, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader, StatCard } from "@/components/ui";

const weekdayName = ["", "周一", "周二", "周三", "周四", "周五", "周六", "周日"];

export default function EnrollmentsPage() {
  const { user } = useAuth();
  const [open, setOpen] = useState<OpenCourse[]>([]);
  const [mine, setMine] = useState<MyEnrollment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [o, m] = await Promise.all([
        api<{ items: OpenCourse[] }>("/courses/open"),
        api<{ items: MyEnrollment[] }>("/enrollments/mine"),
      ]);
      setOpen(o.items);
      setMine(m.items);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function enroll(courseId: string) {
    setBusy(courseId);
    try {
      await api("/enrollments", { method: "POST", body: JSON.stringify({ courseId }) });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "选课失败");
    } finally {
      setBusy(null);
    }
  }

  async function drop(courseId: string) {
    if (!confirm("确定退选这门课吗？")) return;
    setBusy(courseId);
    try {
      await api(`/enrollments/${courseId}`, { method: "DELETE" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "退课失败");
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <LoadingBlock text="正在加载选课信息…" />;

  const myCredits = mine.reduce((s, e) => s + e.credits, 0);
  const myElectives = mine.filter((e) => e.elective);

  if (user && user.role !== "student") {
    return (
      <div>
        <PageHeader title="选课管理" description="开放选修课的选课与退课。" />
        <EmptyState
          icon={<BookMarked className="h-8 w-8" />}
          title="选课功能仅面向学生"
          description="教师与管理员没有选课、退课权限。"
        />
      </div>
    );
  }

  return (
    <div>
      <PageHeader
        title="选课管理"
        description="开放选修课的选课与退课。系统自动校验容量与时间冲突；也可以直接对智能助手说「帮我选人工智能导论」。"
      />
      <ErrorBanner message={error} />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="已选课程" value={mine.length} icon={<BookMarked className="h-5 w-5" />} />
        <StatCard label="总学分" value={myCredits} icon={<Users className="h-5 w-5" />} accent="emerald" />
        <StatCard label="其中选修" value={myElectives.length} hint="选修课可自助退选" icon={<Plus className="h-5 w-5" />} accent="amber" />
      </div>

      <Card className="p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">开放选课（{open.length}）</h2>
        <div className="mt-3 grid gap-3">
          {open.map((c) => {
            const full = c.enrolled >= c.capacity;
            return (
              <div key={c.id} className="flex items-center gap-4 rounded-md border border-slate-100 p-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">{c.name}</span>
                    <Badge tone="neutral">{c.code}</Badge>
                    <Badge tone="brand">{c.credits} 学分</Badge>
                    {full ? <Badge tone="danger">已满</Badge> : c.capacity - c.enrolled <= 5 ? <Badge tone="warning">仅剩 {c.capacity - c.enrolled} 席</Badge> : null}
                  </div>
                  <p className="mt-1 text-[12px] text-slate-500">
                    {c.teacher} · {weekdayName[c.weekday]} 第{c.startPeriod}-{c.endPeriod}节 · {c.location}
                  </p>
                  <div className="mt-2 h-1.5 w-56 overflow-hidden rounded-full bg-slate-100">
                    <div
                      className={`h-full ${full ? "bg-rose-400" : "bg-indigo-400"}`}
                      style={{ width: `${Math.min(100, Math.round((c.enrolled / c.capacity) * 100))}%` }}
                    />
                  </div>
                  <p className="mt-1 text-[10px] text-slate-400">已选 {c.enrolled}/{c.capacity}</p>
                </div>
                {c.mine ? (
                  <Button variant="secondary" size="sm" loading={busy === c.id} onClick={() => drop(c.id)}>
                    <Minus className="h-3.5 w-3.5" /> 退课
                  </Button>
                ) : (
                  <Button size="sm" disabled={full} loading={busy === c.id} onClick={() => enroll(c.id)}>
                    <Plus className="h-3.5 w-3.5" /> {full ? "已满" : "选课"}
                  </Button>
                )}
              </div>
            );
          })}
          {open.length === 0 ? <EmptyState icon={<BookMarked className="h-8 w-8" />} title="当前没有开放选课的课程" /> : null}
        </div>
      </Card>

      <Card className="mt-4 p-5">
        <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">我的全部课程（{mine.length}）</h2>
        <div className="mt-3 overflow-x-auto">
          <table className="w-full text-left text-[13px]">
            <thead>
              <tr className="border-b border-slate-100 text-[11px] text-slate-400">
                <th className="py-2 pr-4 font-medium">课程</th>
                <th className="py-2 pr-4 font-medium">教师</th>
                <th className="py-2 pr-4 font-medium">时间</th>
                <th className="py-2 pr-4 font-medium">地点</th>
                <th className="py-2 pr-4 font-medium">学分</th>
                <th className="py-2 font-medium">类型</th>
              </tr>
            </thead>
            <tbody>
              {mine.map((e) => (
                <tr key={e.id} className="border-b border-slate-50">
                  <td className="py-2.5 pr-4 font-medium text-slate-800">{e.name}</td>
                  <td className="py-2.5 pr-4 text-slate-600">{e.teacher}</td>
                  <td className="py-2.5 pr-4 text-slate-600">{weekdayName[e.weekday]} 第{e.startPeriod}-{e.endPeriod}节</td>
                  <td className="py-2.5 pr-4 text-slate-600">{e.location}</td>
                  <td className="py-2.5 pr-4 text-slate-600">{e.credits}</td>
                  <td className="py-2.5">{e.elective ? <Badge tone="brand">选修</Badge> : <Badge tone="neutral">必修</Badge>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
