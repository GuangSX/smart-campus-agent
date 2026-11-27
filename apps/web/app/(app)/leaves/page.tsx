"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Check, ClipboardCheck, Plus, UserRound, X } from "lucide-react";
import { api, formatDateTime, leaveStatusMap } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { Course, LeaveItem } from "@/lib/types";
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

const filters = [
  { value: "all", label: "全部" },
  { value: "pending", label: "待审批" },
  { value: "approved", label: "已通过" },
  { value: "rejected", label: "已驳回" },
];

export default function LeavesPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<LeaveItem[]>([]);
  const [canReview, setCanReview] = useState(false);
  const [courses, setCourses] = useState<Course[]>([]);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({
    courseName: "",
    type: "病假",
    startDate: "",
    endDate: "",
    reason: "",
  });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [reviewTarget, setReviewTarget] = useState<LeaveItem | null>(null);
  const [reviewStatus, setReviewStatus] = useState<"approved" | "rejected">("approved");
  const [reviewComment, setReviewComment] = useState("");
  const [reviewing, setReviewing] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ canReview: boolean; items: LeaveItem[] }>("/leaves");
      setItems(data.items);
      setCanReview(data.canReview);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    api<{ courses: Course[] }>("/schedule")
      .then((data) => setCourses(data.courses))
      .catch(() => undefined);
  }, [load]);

  const filtered = useMemo(
    () => (filter === "all" ? items : items.filter((item) => item.status === filter)),
    [items, filter],
  );

  const pendingCount = items.filter((item) => item.status === "pending").length;

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    if (!form.startDate || !form.endDate) {
      setFormError("请选择请假起止日期");
      return;
    }
    setSubmitting(true);
    try {
      await api("/leaves", { method: "POST", body: JSON.stringify({ ...form, courseName: form.courseName || undefined }) });
      setCreateOpen(false);
      setForm({ courseName: "", type: "病假", startDate: "", endDate: "", reason: "" });
      setSuccess("请假申请已提交，等待教师或管理员审批。");
      await load();
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  function openReview(item: LeaveItem, status: "approved" | "rejected") {
    setReviewTarget(item);
    setReviewStatus(status);
    setReviewComment(status === "approved" ? "同意，请注意补齐课程内容。" : "");
    setFormError("");
  }

  async function submitReview() {
    if (!reviewTarget) return;
    setFormError("");
    setReviewing(true);
    try {
      await api(`/leaves/${reviewTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify({ status: reviewStatus, reviewComment }),
      });
      setReviewTarget(null);
      setSuccess(reviewStatus === "approved" ? "已通过该请假申请。" : "已驳回该请假申请。");
      await load();
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "审批失败");
    } finally {
      setReviewing(false);
    }
  }

  if (loading) return <LoadingBlock text="正在加载请假记录…" />;

  return (
    <div>
      <PageHeader
        title="请假审批"
        description={
          user?.role === "student"
            ? "提交课程请假并查看审批进度"
            : user?.role === "teacher"
              ? "审批本人任教课程的学生请假"
              : "查看并审批全校请假申请"
        }
        action={
          user?.role === "student" ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              新建请假
            </Button>
          ) : (
            <Badge tone={pendingCount > 0 ? "warning" : "success"}>{pendingCount} 条待审批</Badge>
          )
        }
      />

      <ErrorBanner message={error} />
      {success ? (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {success}
        </div>
      ) : null}

      <div className="mb-4 flex gap-2 overflow-x-auto">
        {filters.map((item) => (
          <button
            key={item.value}
            onClick={() => setFilter(item.value)}
            className={`shrink-0 rounded-full px-3.5 py-1.5 text-xs transition ${
              filter === item.value ? "bg-indigo-600 text-white" : "bg-white text-slate-600 ring-1 ring-slate-200"
            }`}
          >
            {item.label}
            {item.value === "pending" && pendingCount > 0 ? ` (${pendingCount})` : ""}
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardCheck className="h-10 w-10" />}
            title="暂无请假记录"
            description={user?.role === "student" ? "需要请假时，点击右上角新建申请。" : "当前筛选条件下没有申请。"}
          />
        </Card>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const status = leaveStatusMap[item.status] ?? { label: item.status, tone: "neutral" as const };
            return (
              <Card key={item.id} className="p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="brand">{item.type}</Badge>
                      <Badge tone={status.tone}>{status.label}</Badge>
                      <span className="text-[11px] text-slate-400">{item.number}</span>
                    </div>
                    <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span className="flex items-center gap-1">
                        <UserRound className="h-3 w-3 text-slate-400" />
                        {item.studentName}
                        {item.studentNo ? ` · ${item.studentNo}` : ""}
                      </span>
                      <span>{item.courseName}</span>
                      <span>
                        {item.startDate} 至 {item.endDate}
                      </span>
                    </div>
                    <p className="mt-2 text-xs leading-relaxed text-slate-600">事由：{item.reason}</p>
                    {item.reviewComment ? (
                      <p className="mt-1.5 rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                        审批意见：{item.reviewComment}
                        {item.reviewerName ? ` · ${item.reviewerName}` : ""}
                      </p>
                    ) : null}
                    <p className="mt-2 text-[10px] text-slate-400">提交于 {formatDateTime(item.createdAt)}</p>
                  </div>

                  {canReview && item.status === "pending" ? (
                    <div className="flex gap-2">
                      <Button size="sm" onClick={() => openReview(item, "approved")}>
                        <Check className="h-3.5 w-3.5" />
                        通过
                      </Button>
                      <Button size="sm" variant="secondary" onClick={() => openReview(item, "rejected")}>
                        <X className="h-3.5 w-3.5" />
                        驳回
                      </Button>
                    </div>
                  ) : null}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Modal
        open={createOpen}
        title="新建请假申请"
        description="提交后状态为待审批，审批结果以教师处理为准。"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button onClick={submitCreate} loading={submitting} type="submit" form="leave-form">
              提交申请
            </Button>
          </>
        }
      >
        <form id="leave-form" onSubmit={submitCreate} className="space-y-4">
          <div>
            <label className={labelClass}>请假课程</label>
            <select
              className={fieldClass}
              value={form.courseName}
              onChange={(event) => setForm({ ...form, courseName: event.target.value })}
            >
              <option value="">不指定课程</option>
              {courses.map((course) => (
                <option key={course.id} value={course.name}>
                  {course.name} · {course.teacherName}
                </option>
              ))}
            </select>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={labelClass}>请假类型</label>
              <select
                className={fieldClass}
                value={form.type}
                onChange={(event) => setForm({ ...form, type: event.target.value })}
              >
                <option value="病假">病假</option>
                <option value="事假">事假</option>
                <option value="公假">公假</option>
              </select>
            </div>
            <div>
              <label className={labelClass}>开始日期</label>
              <input
                type="date"
                className={fieldClass}
                value={form.startDate}
                onChange={(event) => setForm({ ...form, startDate: event.target.value })}
              />
            </div>
          </div>

          <div>
            <label className={labelClass}>结束日期</label>
            <input
              type="date"
              className={fieldClass}
              value={form.endDate}
              onChange={(event) => setForm({ ...form, endDate: event.target.value })}
            />
          </div>

          <div>
            <label className={labelClass}>请假事由</label>
            <textarea
              rows={3}
              className={fieldClass}
              placeholder="请说明请假原因，例如：发烧前往校医院就诊"
              value={form.reason}
              onChange={(event) => setForm({ ...form, reason: event.target.value })}
            />
          </div>

          {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
        </form>
      </Modal>

      <Modal
        open={Boolean(reviewTarget)}
        title={reviewStatus === "approved" ? "通过请假申请" : "驳回请假申请"}
        description={reviewTarget ? `${reviewTarget.studentName} · ${reviewTarget.courseName}` : undefined}
        onClose={() => setReviewTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReviewTarget(null)}>
              取消
            </Button>
            <Button
              variant={reviewStatus === "approved" ? "primary" : "danger"}
              loading={reviewing}
              onClick={submitReview}
            >
              确认{reviewStatus === "approved" ? "通过" : "驳回"}
            </Button>
          </>
        }
      >
        <label className={labelClass}>审批意见{reviewStatus === "rejected" ? "（必填）" : ""}</label>
        <textarea
          rows={3}
          className={fieldClass}
          value={reviewComment}
          onChange={(event) => setReviewComment(event.target.value)}
          placeholder={reviewStatus === "approved" ? "可选，填写补充说明" : "请说明驳回原因"}
        />
        {formError ? <p className="mt-2 text-xs text-rose-600">{formError}</p> : null}
      </Modal>
    </div>
  );
}
