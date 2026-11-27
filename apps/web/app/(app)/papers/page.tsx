"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { FileText, Plus, Search, ShieldCheck, Trash2, Upload, Eye, Loader2 } from "lucide-react";
import Link from "next/link";
import { api } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { PaperListItem } from "@/lib/types";
import { Badge, Button, Card, ErrorBanner, LoadingBlock, PageHeader, StatCard } from "@/components/ui";

function scoreColor(rate: number) {
  if (rate <= 0.15) return { bg: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-200", label: "安全" };
  if (rate <= 0.3) return { bg: "bg-amber-50", text: "text-amber-700", ring: "ring-amber-200", label: "注意" };
  return { bg: "bg-rose-50", text: "text-rose-700", ring: "ring-rose-200", label: "高危" };
}

function statusLabel(s: string) {
  return { pending: "待查重", processing: "查重中", done: "已完成", failed: "失败" }[s] ?? s;
}

export default function PapersPage() {
  const { user } = useAuth();
  const [items, setItems] = useState<PaperListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showUpload, setShowUpload] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [checkingId, setCheckingId] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const [form, setForm] = useState({ title: "", author: user?.name ?? "", summary: "" });
  const [fileBase64, setFileBase64] = useState<{ name: string; data: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ items: PaperListItem[] }>("/papers");
      setItems(res.items);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function onFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 15 * 1024 * 1024) {
      alert("文件不能超过 15 MB");
      return;
    }
    const buf = await f.arrayBuffer();
    const data = Buffer.from(buf).toString("base64");
    setFileBase64({ name: f.name, data });
    if (!form.title) setForm((prev) => ({ ...prev, title: f.name.replace(/\.[^.]+$/, "") }));
  }

  async function handleUpload() {
    if (!fileBase64) { alert("请先选择文件"); return; }
    if (!form.title.trim()) { alert("请填写论文标题"); return; }
    setUploading(true);
    try {
      await api<{ id: string }>("/papers", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          filename: fileBase64.name,
          base64: fileBase64.data,
          title: form.title.trim(),
          author: form.author.trim(),
          summary: form.summary.trim(),
        }),
      });
      setShowUpload(false);
      setFileBase64(null);
      setForm({ title: "", author: user?.name ?? "", summary: "" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "上传失败");
    } finally {
      setUploading(false);
    }
  }

  async function handleCheck(paperId: string) {
    setCheckingId(paperId);
    try {
      await api(`/papers/${paperId}/check`, { method: "POST" });
      // 轮询状态
      for (let i = 0; i < 30; i += 1) {
        await new Promise((r) => setTimeout(r, 2000));
        const detail = await api<any>(`/checks`);
        const found = detail.items.find((c: any) => c.paperId === paperId);
        if (found && found.status !== "processing" && found.status !== "pending") {
          break;
        }
      }
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "查重失败");
    } finally {
      setCheckingId(null);
    }
  }

  async function handleDelete(paperId: string) {
    if (!confirm("确定删除这篇论文及其查重记录吗？")) return;
    try {
      await api(`/papers/${paperId}`, { method: "DELETE" });
      await load();
    } catch (err) {
      alert(err instanceof Error ? err.message : "删除失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载论文库…" />;

  const stats = {
    total: items.length,
    checked: items.filter((i) => i.lastCheck?.status === "done").length,
    flagged: items.filter((i) => (i.lastCheck?.duplicateRate ?? 0) > 0.3).length,
  };

  return (
    <div>
      <PageHeader
        title="论文查重"
        description="上传 PDF / Word / TXT / Markdown，本地与自建语料库做三层查重（SimHash + n-gram + 向量语义相似度）。"
        action={
          <div className="flex items-center gap-2">
            <Button size="sm" onClick={() => setShowUpload(true)}>
              <Upload className="h-3.5 w-3.5" /> 上传论文
            </Button>
          </div>
        }
      />

      <ErrorBanner message={error} />

      <div className="mb-4 grid gap-3 sm:grid-cols-3">
        <StatCard label="论文总数" value={stats.total} icon={<FileText className="h-5 w-5" />} />
        <StatCard label="已查重" value={stats.checked} hint={`${stats.total - stats.checked} 篇待处理`} icon={<Search className="h-5 w-5" />} accent="emerald" />
        <StatCard label="高风险" value={stats.flagged} hint="重复率 > 30%" icon={<ShieldCheck className="h-5 w-5" />} accent="amber" />
      </div>

      {/* 上传弹窗 */}
      {showUpload ? (
        <Card className="mb-4 p-5">
          <h3 className="font-display text-[14px] tracking-[0.01em] text-slate-900">上传新论文</h3>
          <div className="mt-3 grid gap-3 md:grid-cols-2">
            <div>
              <label className="text-[11px] text-slate-500">文件（PDF / Word / TXT / MD，≤15MB）</label>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.doc,.docx,.txt,.md"
                onChange={onFileChange}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
              {fileBase64 ? <p className="mt-1 text-[10px] text-emerald-600">已选择 {fileBase64.name}</p> : null}
            </div>
            <div>
              <label className="text-[11px] text-slate-500">论文标题</label>
              <input
                value={form.title}
                onChange={(e) => setForm({ ...form, title: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                placeholder="例如：基于深度学习的校园行为分析"
              />
            </div>
            <div>
              <label className="text-[11px] text-slate-500">作者</label>
              <input
                value={form.author}
                onChange={(e) => setForm({ ...form, author: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label className="text-[11px] text-slate-500">摘要（可选）</label>
              <textarea
                value={form.summary}
                onChange={(e) => setForm({ ...form, summary: e.target.value })}
                className="mt-1 w-full rounded-md border border-slate-200 px-3 py-2 text-sm"
                rows={2}
                placeholder="一句话描述研究主题"
              />
            </div>
          </div>
          <div className="mt-4 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowUpload(false)}>取消</Button>
            <Button size="sm" loading={uploading} onClick={handleUpload}>
              <Plus className="h-3.5 w-3.5" /> 上传
            </Button>
          </div>
        </Card>
      ) : null}

      {/* 列表 */}
      {items.length === 0 ? (
        <Card className="p-10 text-center text-slate-400">
          <FileText className="mx-auto mb-2 h-10 w-10" />
          <p className="text-sm">还没有论文，点击右上角「上传论文」开始</p>
        </Card>
      ) : (
        <div className="grid gap-3">
          {items.map((p) => {
            const c = p.lastCheck;
            const col = scoreColor(c?.duplicateRate ?? 0);
            return (
              <Card key={p.id} className="p-4">
                <div className="flex items-start gap-4">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-indigo-50 text-indigo-600">
                    <FileText className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <h3 className="truncate font-display text-[14px] tracking-[0.01em] text-slate-900">{p.title}</h3>
                      <Badge tone="neutral">{p.filename.split(".").pop()?.toUpperCase()}</Badge>
                    </div>
                    <p className="mt-0.5 text-[11px] text-slate-500">
                      {p.author} · {p.wordCount} 字 · {p.chunks} 段 · {new Date(p.createdAt).toLocaleString()}
                    </p>
                    {p.summary ? <p className="mt-1 text-[11px] text-slate-500 line-clamp-1">{p.summary}</p> : null}
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {c ? (
                      <div className={`rounded-md px-3 py-1.5 text-center ring-1 ${col.bg} ${col.ring}`}>
                        <p className={`text-[10px] ${col.text}`}>{col.label}</p>
                        <p className={`text-base font-semibold ${col.text}`}>
                          {(c.duplicateRate * 100).toFixed(1)}%
                        </p>
                        <p className="text-[9px] text-slate-400">{statusLabel(c.status)}</p>
                      </div>
                    ) : (
                      <Badge tone="neutral">待查重</Badge>
                    )}
                    <div className="flex gap-1.5">
                      {c ? (
                        <Link href={`/papers/${c.id}`}>
                          <Button variant="secondary" size="sm"><Eye className="h-3 w-3" /> 报告</Button>
                        </Link>
                      ) : null}
                      <Button
                        variant="secondary"
                        size="sm"
                        loading={checkingId === p.id}
                        disabled={c?.status === "processing"}
                        onClick={() => handleCheck(p.id)}
                      >
                        {c?.status === "processing" ? <Loader2 className="h-3 w-3 animate-spin" /> : <Search className="h-3 w-3" />}
                        {c?.status === "processing" ? "" : c ? "重查" : "查重"}
                      </Button>
                      <Button variant="secondary" size="sm" onClick={() => handleDelete(p.id)}>
                        <Trash2 className="h-3 w-3 text-rose-500" />
                      </Button>
                    </div>
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
