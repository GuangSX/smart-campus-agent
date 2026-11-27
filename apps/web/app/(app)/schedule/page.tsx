"use client";

import { useEffect, useState } from "react";
import { CalendarDays, Clock3, MapPin, BookOpen } from "lucide-react";
import { api } from "@/lib/api";
import type { Course } from "@/lib/types";
import { Badge, Card, EmptyState, ErrorBanner, LoadingBlock, PageHeader } from "@/components/ui";

const weekdays = ["周一", "周二", "周三", "周四", "周五", "周六", "周日"];
const periods = [
  { label: "第 1-2 节", time: "08:00 - 09:35", value: 1 },
  { label: "第 3-4 节", time: "10:00 - 11:35", value: 3 },
  { label: "第 5-6 节", time: "14:00 - 15:35", value: 5 },
  { label: "第 7-8 节", time: "16:00 - 17:35", value: 7 },
];

const cardColors = [
  "border-indigo-200 bg-indigo-50/80 text-indigo-900",
  "border-sky-200 bg-sky-50/80 text-sky-900",
  "border-emerald-200 bg-emerald-50/80 text-emerald-900",
  "border-amber-200 bg-amber-50/80 text-amber-900",
  "border-rose-200 bg-rose-50/80 text-rose-900",
  "border-violet-200 bg-violet-50/80 text-violet-900",
];

export default function SchedulePage() {
  const [courses, setCourses] = useState<Course[]>([]);
  const [semester, setSemester] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ semester: string; courses: Course[] }>("/schedule")
      .then((data) => {
        setCourses(data.courses);
        setSemester(data.semester);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "加载失败"))
      .finally(() => setLoading(false));
  }, []);

  if (loading) return <LoadingBlock text="正在加载课表…" />;

  const totalCredits = courses.reduce((sum, course) => sum + course.credits, 0);
  const colorIndex = new Map(courses.map((course, index) => [course.id, index % cardColors.length]));

  function courseAt(weekday: number, period: number) {
    return courses.filter((course) => course.weekday === weekday && course.startPeriod === period);
  }

  return (
    <div>
      <PageHeader
        title="我的课表"
        description={semester ? `${semester} · 共 ${courses.length} 门课程 / ${totalCredits} 学分` : "当前学期课程安排"}
        action={
          <div className="flex gap-2">
            <Badge tone="brand">
              <BookOpen className="h-3 w-3" />
              {courses.length} 门课程
            </Badge>
            <Badge tone="neutral">{totalCredits} 学分</Badge>
          </div>
        }
      />

      <ErrorBanner message={error} />

      {courses.length === 0 ? (
        <Card>
          <EmptyState
            icon={<CalendarDays className="h-10 w-10" />}
            title="当前学期暂无课程"
            description="管理员导入课程后，课表会自动显示在这里。"
          />
        </Card>
      ) : (
        <>
          <Card className="hidden overflow-hidden md:block">
            <div className="overflow-x-auto">
              <div className="min-w-[860px]">
                <div className="grid grid-cols-[110px_repeat(7,minmax(0,1fr))] border-b border-slate-100 bg-slate-50/70">
                  <div className="px-3 py-3 text-[11px] font-medium text-slate-400">节次 / 星期</div>
                  {weekdays.map((day) => (
                    <div key={day} className="border-l border-slate-100 px-2 py-3 text-center text-xs font-medium text-slate-600">
                      {day}
                    </div>
                  ))}
                </div>

                {periods.map((period) => (
                  <div
                    key={period.value}
                    className="grid grid-cols-[110px_repeat(7,minmax(0,1fr))] border-b border-slate-100 last:border-0"
                  >
                    <div className="px-3 py-4">
                      <p className="text-[11px] font-medium text-slate-600">{period.label}</p>
                      <p className="mt-1 flex items-center gap-1 text-[10px] text-slate-400">
                        <Clock3 className="h-2.5 w-2.5" />
                        {period.time}
                      </p>
                    </div>
                    {weekdays.map((_, index) => {
                      const items = courseAt(index + 1, period.value);
                      return (
                        <div key={index} className="min-h-[92px] border-l border-slate-100 p-1.5">
                          {items.length === 0 ? (
                            <div className="h-full rounded-md border border-dashed border-slate-100" />
                          ) : (
                            items.map((course) => (
                              <div
                                key={course.id}
                                className={`mb-1.5 rounded-md border px-2.5 py-2 ${cardColors[colorIndex.get(course.id) ?? 0]}`}
                              >
                                <p className="truncate text-[11px] font-semibold">{course.name}</p>
                                <p className="mt-1 flex items-center gap-1 text-[10px] opacity-80">
                                  <MapPin className="h-2.5 w-2.5" />
                                  {course.location}
                                </p>
                                <p className="mt-0.5 truncate text-[10px] opacity-70">{course.teacherName}</p>
                              </div>
                            ))
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </Card>

          <div className="space-y-4 md:hidden">
            {weekdays.map((day, index) => {
              const dayCourses = courses
                .filter((course) => course.weekday === index + 1)
                .sort((a, b) => a.startPeriod - b.startPeriod);
              if (dayCourses.length === 0) return null;
              return (
                <div key={day}>
                  <p className="mb-2 text-xs font-semibold text-slate-700">{day}</p>
                  <div className="space-y-2">
                    {dayCourses.map((course) => (
                      <Card key={course.id} className="flex items-start gap-3 p-3.5">
                        <div className={`mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-md border text-[10px] font-semibold ${cardColors[colorIndex.get(course.id) ?? 0]}`}>
                          第{course.startPeriod}-{course.endPeriod}节
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-medium text-slate-800">{course.name}</p>
                          <p className="mt-1 text-[10px] text-slate-500">
                            {course.teacherName} · {course.location} · {course.credits} 学分
                          </p>
                        </div>
                      </Card>
                    ))}
                  </div>
                </div>
              );
            })}
          </div>

          <p className="mt-4 text-[11px] text-slate-400">
            课程时间与地点为课堂演示数据，实际以教务处发布为准。
          </p>
        </>
      )}
    </div>
  );
}
