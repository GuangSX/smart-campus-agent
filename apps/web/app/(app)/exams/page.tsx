"use client";

import { useCallback, useEffect, useState } from "react";
import { CalendarClock, ClipboardList, MapPin } from "lucide-react";
import { api } from "@/lib/api";
import type { ExamItem } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader } from "@/components/ui";

const formatDate = (s: string) => s.slice(0, 10);

function daysBadge(days: number) {
  if (days < 0) return <Badge tone="neutral">已结束</Badge>;
  if (days === 0) return <Badge tone="danger">今天</Badge>;
  if (days <= 3) return <Badge tone="danger">{days} 天后</Badge>;
  if (days <= 7) return <Badge tone="warning">{days} 天后</Badge>;
  return <Badge tone="info">{days} 天后</Badge>;
}

export default function ExamsPage() {
  const [items, setItems] = useState<ExamItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const data = await api<{ items: ExamItem[] }>("/exams");
      setItems(data.items);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  if (loading) return <LoadingBlock text="正在加载考试安排…" />;

  const upcoming = items.filter((e) => e.daysLeft >= 0);
  const past = items.filter((e) => e.daysLeft < 0);

  return (
    <div>
      <PageHeader
        title="考试中心"
        description="与你相关的考试安排（学生=已选课程，教师=授课课程）。也可以问智能助手「我最近有什么考试」。"
      />
      <ErrorBanner message={error} />

      {items.length === 0 ? (
        <EmptyState icon={<ClipboardList className="h-10 w-10" />} title="近期没有与你相关的考试安排" />
      ) : (
        <>
          <h2 className="mb-2 font-display text-[14px] tracking-[0.01em] text-slate-900">待考（{upcoming.length}）</h2>
          <div className="grid gap-3 md:grid-cols-2">
            {upcoming.map((e) => (
              <Card key={e.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900">{e.courseName}</span>
                      <Badge tone="brand">{e.name}</Badge>
                    </div>
                    <div className="mt-2 space-y-1 text-[12px] text-slate-600">
                      <p className="flex items-center gap-1.5">
                        <CalendarClock className="h-3.5 w-3.5 text-indigo-500" />
                        {formatDate(e.examDate)} {e.startTime} ~ {e.endTime}
                      </p>
                      <p className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-indigo-500" />
                        考场：{e.room} · {e.semester}
                      </p>
                    </div>
                  </div>
                  {daysBadge(e.daysLeft)}
                </div>
              </Card>
            ))}
          </div>

          {past.length > 0 ? (
            <>
              <h2 className="mb-2 mt-6 text-sm font-semibold text-slate-500">已结束（{past.length}）</h2>
              <div className="grid gap-2">
                {past.map((e) => (
                  <Card key={e.id} className="p-3 opacity-60">
                    <div className="flex items-center justify-between text-[12px] text-slate-600">
                      <span>{e.courseName} · {e.name}</span>
                      <span>{formatDate(e.examDate)} {e.startTime} · {e.room}</span>
                    </div>
                  </Card>
                ))}
              </div>
            </>
          ) : null}
        </>
      )}
    </div>
  );
}
