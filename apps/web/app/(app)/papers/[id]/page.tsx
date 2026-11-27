"use client";

import { use, useCallback, useEffect, useState } from "react";
import { AlertCircle, CheckCircle2, FileText, ShieldCheck, TrendingDown, RefreshCw } from "lucide-react";
import Link from "next/link";
import { api, formatDuration } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { PlagiarismCheckRecord } from "@/lib/types";
import { Badge, Button, Card, ErrorBanner, LoadingBlock, PageHeader } from "@/components/ui";

function scoreColor(rate: number) {
  if (rate <= 0.15) return { bg: "bg-emerald-50", text: "text-emerald-700", ring: "ring-emerald-200", label: "安全" };
  if (rate <= 0.3) return { bg: "bg-amber-50", text: "text-amber-700", ring: "ring-amber-200", label: "注意" };
  return { bg: "bg-rose-50", text: "text-rose-700", ring: "ring-rose-200", label: "高危" };
}

function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!));
}

/** 把全文按 highlightRanges 切分，标记重复片段。 */
function buildHighlightedText(fullText: string, ranges: PlagiarismCheckRecord["highlightRanges"]) {
  if (!fullText) return "";
  if (!ranges || ranges.length === 0) return escapeHtml(fullText);

  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const parts: string[] = [];
  let cursor = 0;
  for (const r of sorted) {
    if (r.start > cursor) parts.push(escapeHtml(fullText.slice(cursor, r.start)));
    const text = escapeHtml(fullText.slice(r.start, r.end));
    const severity = r.score >= 0.85 ? "bg-rose-100 text-rose-800 border-b-2 border-rose-400"
      : r.score >= 0.7 ? "bg-amber-100 text-amber-800 border-b-2 border-amber-400"
      : "bg-yellow-100 text-yellow-800 border-b-2 border-yellow-400";
    parts.push(`<mark class="${severity} rounded px-0.5" title="相似度 ${(r.score * 100).toFixed(0)}%">${text}</mark>`);
    cursor = r.end;
  }
  if (cursor < fullText.length) parts.push(escapeHtml(fullText.slice(cursor)));
  return parts.join("");
}

export default function PaperReportPage({ params }: { params: Promise<{ id: string }> }) {
  const { user } = useAuth();
  const [record, setRecord] = useState<PlagiarismCheckRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const resolvedParams = use(params);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const r = await api<PlagiarismCheckRecord>(`/checks/${resolvedParams.id}`);
      setRecord(r);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, [resolvedParams.id]);

  useEffect(() => { void load(); }, [load]);

  // 处理 processing 状态自动轮询
  useEffect(() => {
    if (!record || record.status !== "processing") return;
    const t = setInterval(() => { void load(); }, 3000);
    return () => clearInterval(t);
  }, [record?.status, load]);

  if (loading) return <LoadingBlock text="正在加载查重报告…" />;
  if (!record) return <ErrorBanner message={error || "查重记录不存在"} />;

  if (record.status === "failed") {
    return (
      <div>
        <PageHeader title="查重报告" description="查重过程中出错" />
        <Card className="mt-4 p-6 text-center">
          <AlertCircle className="mx-auto mb-2 h-10 w-10 text-rose-500" />
          <p className="text-sm text-slate-700">查重失败：{record.errorMessage}</p>
          <Link href="/papers">
            <Button variant="secondary" size="sm" className="mt-4">返回论文列表</Button>
          </Link>
        </Card>
      </div>
    );
  }

  if (record.status === "processing") {
    return (
      <div>
        <PageHeader title="查重报告" description="查重进行中，请稍候…" />
        <Card className="mt-4 p-6 text-center">
          <RefreshCw className="mx-auto mb-2 h-10 w-10 animate-spin text-indigo-500" />
          <p className="text-sm text-slate-600">正在嵌入向量并比对语料库，通常 10~30 秒完成…</p>
        </Card>
      </div>
    );
  }

  const col = scoreColor(record.duplicateRate);
  const highlightedHtml = buildHighlightedText(record.fullText, record.highlightRanges);
  const duplicateCount = record.highlightRanges.length;
  const topScore = record.topMatches[0]?.score ?? 0;

  return (
    <div>
      <PageHeader
        title="查重报告"
        description={`${record.paper.title} · ${record.paper.author}`}
        action={
          <div className="flex items-center gap-2">
            <Link href="/papers">
              <Button variant="secondary" size="sm">← 返回论文列表</Button>
            </Link>
          </div>
        }
      />

      <ErrorBanner message={error} />

      {/* 分数卡 */}
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Card className={`p-6 ${col.bg} ring-1 ${col.ring}`}>
          <p className={`text-[11px] font-medium ${col.text}`}>重复率</p>
          <p className={`mt-1 text-4xl font-bold ${col.text}`}>
            {(record.duplicateRate * 100).toFixed(1)}
            <span className="text-lg font-medium">%</span>
          </p>
          <p className={`mt-1 text-xs ${col.text} opacity-70`}>{col.label}</p>
        </Card>
        <Card className="p-6">
          <p className="text-[11px] font-medium text-slate-500">原创性得分</p>
          <p className="mt-1 text-4xl font-bold text-slate-900">
            {(record.overallScore * 100).toFixed(0)}
            <span className="text-lg font-medium text-slate-400">/ 100</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">综合评估分，越高越好</p>
        </Card>
        <Card className="p-6">
          <p className="text-[11px] font-medium text-slate-500">重复片段</p>
          <p className="mt-1 text-[26px] font-semibold tabular text-slate-900">
            {duplicateCount}
            <span className="text-[15px] font-medium text-slate-400"> 段</span>
          </p>
          <p className="mt-1 text-xs text-slate-500">相似候选 {record.topMatches.length} 条 · 阈值 55%</p>
        </Card>
        <Card className="p-6">
          <p className="text-[11px] font-medium text-slate-500">执行耗时</p>
          <p className="mt-1 text-[26px] font-semibold tabular text-slate-900">{formatDuration(record.durationMs)}</p>
          <p className="mt-1 text-xs text-slate-500">{record.paper.wordCount} 字 · 候选 {record.topMatches.length} 条</p>
        </Card>
      </div>

      {duplicateCount === 0 && record.topMatches.length > 0 ? (
        <div className="mt-4 flex items-start gap-2 rounded-md border border-emerald-100 bg-emerald-50/70 px-4 py-3 text-[12px] leading-relaxed text-emerald-700">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            未检出重复片段：最高候选相似度 {(topScore * 100).toFixed(0)}%，低于 55% 判定阈值，因此重复率为 0%。
            右侧列出的是相似度较高的候选来源，仅供参考。
          </p>
        </div>
      ) : null}

      {/* 重复片段高亮 */}
      <div className="mt-4 grid gap-4 lg:grid-cols-5">
        <Card className="p-5 lg:col-span-3">
          <div className="flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-indigo-500" />
            <h2 className="font-display text-[14px] tracking-[0.01em] text-slate-900">重复片段高亮</h2>
          </div>
          <div className="mt-2 flex items-center gap-3 text-[10px] text-slate-400">
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-rose-400" />高相似 (≥85%)</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-amber-400" />中相似 (70~85%)</span>
            <span className="flex items-center gap-1"><span className="inline-block h-2 w-2 rounded bg-yellow-400" />低相似 (55~70%)</span>
          </div>
          {highlightedHtml ? (
            <div
              className="mt-3 max-h-[600px] overflow-y-auto rounded-md bg-slate-50 p-4 text-[13px] leading-7 text-slate-700"
              dangerouslySetInnerHTML={{ __html: highlightedHtml }}
            />
          ) : (
            <p className="mt-3 text-sm text-slate-400">论文原文不可用</p>
          )}
        </Card>

        {/* Top matches */}
        <Card className="flex flex-col p-5 lg:col-span-2">
          <h2 className="flex items-center gap-2 font-display text-[14px] tracking-[0.01em] text-slate-900">
            <FileText className="h-4 w-4 text-violet-500" />
            {duplicateCount > 0 ? `匹配来源 Top ${record.topMatches.length}` : `相似候选 Top ${record.topMatches.length}（未达阈值）`}
          </h2>
          <div className="mt-3 max-h-[520px] flex-1 space-y-2.5 overflow-y-auto pr-1">
            {record.topMatches.map((m, i) => {
              const bar = Math.min(100, Math.round(m.score * 100));
              return (
                <div key={i} className="rounded-md border border-slate-100 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <p className="flex-1 text-[12px] font-medium text-slate-700 line-clamp-2">{m.sourceTitle}</p>
                    <span className={`shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold ${col.bg} ${col.text}`}>
                      {(m.score * 100).toFixed(0)}%
                    </span>
                  </div>
                  <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full bg-indigo-600" style={{ width: `${bar}%` }} />
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-500 line-clamp-2">{m.sourceChunkText}</p>
                  <p className="mt-1 text-[10px] text-slate-400 line-clamp-1">
                    你的原文：「{m.text}」
                  </p>
                </div>
              );
            })}
            {record.topMatches.length === 0 ? (
              <p className="text-[11px] text-slate-400">语料库中没有找到明显重复。</p>
            ) : null}
          </div>
        </Card>
      </div>

      {/* 说明 */}
      <Card className="mt-4 p-5">
        <div className="flex items-start gap-2">
          <TrendingDown className="mt-0.5 h-4 w-4 text-slate-400" />
          <div className="text-[11px] leading-relaxed text-slate-500">
            <p className="font-medium text-slate-600">算法说明</p>
            <p className="mt-1">
              本报告使用三层融合策略：
              <span className="font-medium text-slate-700"> SimHash 指纹</span>（捕获一字不差的重复段落） +
              <span className="font-medium text-slate-700"> n-gram Jaccard 相似度</span>（捕获改写但词序接近的段落） +
              <span className="font-medium text-slate-700"> 本地 Embedding 向量余弦相似度</span>（捕获同义替换/重述）。
              三份结果先做基线校准（SimHash 0.5、向量余弦 0.55），再按 30% / 20% / 50% 加权融合取 topK 候选；
              只有相似度达到 <span className="font-medium text-slate-700">55%</span> 的片段才计为重复，重复率 = 重复字符数 / 总字符数。
            </p>
            <p className="mt-1">
              比对语料库由当前所有已上传论文 + 校园知识库文档组成，不覆盖知网、万方等商业数据库，仅供自查参考。
            </p>
          </div>
        </div>
      </Card>
    </div>
  );
}
