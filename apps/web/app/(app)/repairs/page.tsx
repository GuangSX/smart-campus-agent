"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { MapPin, Plus, UserRound, Wrench } from "lucide-react";
import { api, formatDateTime, repairStatusMap } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { RepairItem } from "@/lib/types";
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
  { value: "pending", label: "待受理" },
  { value: "processing", label: "处理中" },
  { value: "resolved", label: "已解决" },
];

const categories = ["宿舍", "教室", "实验室", "网络", "水电", "其他"];

export default function RepairsPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<RepairItem[]>([]);
  const [canHandle, setCanHandle] = useState(false);
  const [filter, setFilter] = useState("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ location: "", category: "宿舍", description: "" });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const [handleTarget, setHandleTarget] = useState<RepairItem | null>(null);
  const [handleForm, setHandleForm] = useState({ status: "processing", handlerComment: "" });
  const [handling, setHandling] = useState(false);

  const load = useCallback(async () => {
    try {
      const data = await api<{ canHandle: boolean; items: RepairItem[] }>("/repairs");
      setItems(data.items);
      setCanHandle(data.canHandle);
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

  const filtered = useMemo(
    () => (filter === "all" ? items : items.filter((item) => item.status === filter)),
    [items, filter],
  );

  async function submitCreate(event: React.FormEvent) {
    event.preventDefault();
    setFormError("");
    setSubmitting(true);
    try {
      await api("/repairs", { method: "POST", body: JSON.stringify(form) });
      setCreateOpen(false);
      setForm({ location: "", category: "宿舍", description: "" });
      setSuccess("报修工单已提交，后勤人员受理后会更新进度。");
      await load();
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "提交失败");
    } finally {
      setSubmitting(false);
    }
  }

  function openHandle(item: RepairItem) {
    setHandleTarget(item);
    setHandleForm({
      status: item.status === "pending" ? "processing" : "resolved",
      handlerComment: item.handlerComment || "",
    });
    setFormError("");
  }

  async function submitHandle() {
    if (!handleTarget) return;
    setHandling(true);
    setFormError("");
    try {
      await api(`/repairs/${handleTarget.id}`, {
        method: "PATCH",
        body: JSON.stringify(handleForm),
      });
      setHandleTarget(null);
      setSuccess("工单状态已更新。");
      await load();
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "更新失败");
    } finally {
      setHandling(false);
    }
  }

  if (loading) return <LoadingBlock text="正在加载报修工单…" />;

  return (
    <div>
      <PageHeader
        title="报修工单"
        description={canHandle ? "受理并更新全校设施报修进度" : "提交与查看本人的校园设施报修"}
        action={
          <Button onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            新建报修
          </Button>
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
          </button>
        ))}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Wrench className="h-10 w-10" />}
            title="暂无报修工单"
            description="宿舍或教学设施出现故障时，可以点击右上角提交报修。"
          />
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {filtered.map((item) => {
            const status = repairStatusMap[item.status] ?? { label: item.status, tone: "neutral" as const };
            return (
              <Card key={item.id} className="flex flex-col p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <div className="flex h-9 w-9 items-center justify-center rounded-md bg-sky-50 text-sky-600">
                      <Wrench className="h-4 w-4" />
                    </div>
                    <div>
                      <p className="text-xs font-semibold text-slate-800">{item.category}故障</p>
                      <p className="text-[10px] text-slate-400">{item.number}</p>
                    </div>
                  </div>
                  <Badge tone={status.tone}>{status.label}</Badge>
                </div>

                <p className="mt-3 text-xs leading-relaxed text-slate-600">{item.description}</p>

                <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500">
                  <span className="flex items-center gap-1">
                    <MapPin className="h-3 w-3 text-slate-400" />
                    {item.location}
                  </span>
                  <span className="flex items-center gap-1">
                    <UserRound className="h-3 w-3 text-slate-400" />
                    {item.reporterName}
                  </span>
                  <span>{formatDateTime(item.createdAt)}</span>
                </div>

                {item.handlerComment ? (
                  <p className="mt-2 rounded-md bg-slate-50 px-3 py-2 text-[11px] text-slate-500">
                    处理说明：{item.handlerComment}
                  </p>
                ) : null}

                {canHandle && item.status !== "resolved" ? (
                  <div className="mt-3 flex justify-end">
                    <Button size="sm" variant="secondary" onClick={() => openHandle(item)}>
                      更新进度
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })}
        </div>
      )}

      <p className="mt-4 text-[11px] text-slate-400">
        {user?.role === "admin" ? "管理员可更新工单状态；所有变更都会写入审计记录。" : "后勤人员受理并处理后，状态会自动更新。"}
      </p>

      <Modal
        open={createOpen}
        title="新建报修工单"
        description="请尽量描述清楚故障位置与现象，便于后勤快速定位。"
        onClose={() => setCreateOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCreateOpen(false)}>
              取消
            </Button>
            <Button type="submit" form="repair-form" loading={submitting}>
              提交报修
            </Button>
          </>
        }
      >
        <form id="repair-form" onSubmit={submitCreate} className="space-y-4">
          <div>
            <label className={labelClass}>报修地点</label>
            <input
              className={fieldClass}
              placeholder="例如：A3-402 宿舍 / 教学楼 B204"
              value={form.location}
              onChange={(event) => setForm({ ...form, location: event.target.value })}
            />
          </div>
          <div>
            <label className={labelClass}>故障类别</label>
            <select
              className={fieldClass}
              value={form.category}
              onChange={(event) => setForm({ ...form, category: event.target.value })}
            >
              {categories.map((category) => (
                <option key={category} value={category}>
                  {category}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={labelClass}>故障描述</label>
            <textarea
              rows={3}
              className={fieldClass}
              placeholder="请描述具体现象，例如：网口指示灯不亮，无法连接校园网。"
              value={form.description}
              onChange={(event) => setForm({ ...form, description: event.target.value })}
            />
          </div>
          {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
        </form>
      </Modal>

      <Modal
        open={Boolean(handleTarget)}
        title="更新工单进度"
        description={handleTarget ? `${handleTarget.number} · ${handleTarget.location}` : undefined}
        onClose={() => setHandleTarget(null)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setHandleTarget(null)}>
              取消
            </Button>
            <Button loading={handling} onClick={submitHandle}>
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className={labelClass}>工单状态</label>
            <select
              className={fieldClass}
              value={handleForm.status}
              onChange={(event) => setHandleForm({ ...handleForm, status: event.target.value })}
            >
              <option value="pending">待受理</option>
              <option value="processing">处理中</option>
              <option value="resolved">已解决</option>
            </select>
          </div>
          <div>
            <label className={labelClass}>处理说明</label>
            <textarea
              rows={3}
              className={fieldClass}
              placeholder="例如：已更换网口模块，网络恢复。"
              value={handleForm.handlerComment}
              onChange={(event) => setHandleForm({ ...handleForm, handlerComment: event.target.value })}
            />
          </div>
          {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
        </div>
      </Modal>
    </div>
  );
}
