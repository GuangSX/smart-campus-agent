"use client";

import { useCallback, useEffect, useState } from "react";
import { BookOpen, Pencil, Plus, Search, Sparkles } from "lucide-react";
import { api, formatDateTime } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import type { KnowledgeItem } from "@/lib/types";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  Modal,
  PageHeader,
  Toggle,
  fieldClass,
  labelClass,
} from "@/components/ui";

export default function KnowledgePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  const [items, setItems] = useState<KnowledgeItem[]>([]);
  const [searched, setSearched] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [activeQuery, setActiveQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [editorOpen, setEditorOpen] = useState(false);
  const [editing, setEditing] = useState<{ id?: string; title: string; category: string; content: string; enabled: boolean }>({
    title: "",
    category: "",
    content: "",
    enabled: true,
  });
  const [formError, setFormError] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async (query = "") => {
    try {
      const data = await api<{ items: KnowledgeItem[]; searched: boolean }>(
        query ? `/knowledge?q=${encodeURIComponent(query)}` : "/knowledge",
      );
      setItems(data.items);
      setSearched(data.searched);
      setActiveQuery(query);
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

  function openCreate() {
    setEditing({ title: "", category: "", content: "", enabled: true });
    setFormError("");
    setEditorOpen(true);
  }

  function openEdit(item: KnowledgeItem) {
    setEditing({
      id: item.id,
      title: item.title,
      category: item.category,
      content: item.content,
      enabled: item.enabled,
    });
    setFormError("");
    setEditorOpen(true);
  }

  async function save() {
    setFormError("");
    setSubmitting(true);
    try {
      if (editing.id) {
        await api(`/knowledge/${editing.id}`, {
          method: "PATCH",
          body: JSON.stringify({
            title: editing.title,
            category: editing.category,
            content: editing.content,
            enabled: editing.enabled,
          }),
        });
        setSuccess("知识文档已更新，正文变更会自动提升版本号。");
      } else {
        await api("/knowledge", {
          method: "POST",
          body: JSON.stringify(editing),
        });
        setSuccess("知识文档已创建。");
      }
      setEditorOpen(false);
      await load(activeQuery);
      setTimeout(() => setSuccess(""), 4000);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : "保存失败");
    } finally {
      setSubmitting(false);
    }
  }

  async function toggle(item: KnowledgeItem, enabled: boolean) {
    try {
      await api(`/knowledge/${item.id}`, { method: "PATCH", body: JSON.stringify({ enabled }) });
      setItems((prev) => prev.map((doc) => (doc.id === item.id ? { ...doc, enabled } : doc)));
    } catch (err) {
      setError(err instanceof Error ? err.message : "操作失败");
    }
  }

  if (loading) return <LoadingBlock text="正在加载校园知识库…" />;

  return (
    <div>
      <PageHeader
        title="校园知识库"
        description="学生请假、奖学金、图书馆、宿舍、校园卡等制度与办事指南，检索结果带版本来源。"
        action={
          isAdmin ? (
            <Button onClick={openCreate}>
              <Plus className="h-4 w-4" />
              新建文档
            </Button>
          ) : (
            <Badge tone="brand">
              <BookOpen className="h-3 w-3" />
              {items.length} 篇文档
            </Badge>
          )
        }
      />

      <ErrorBanner message={error} />
      {success ? (
        <div className="mb-4 rounded-md border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
          {success}
        </div>
      ) : null}

      <Card className="mb-4 p-4">
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void load(keyword.trim());
          }}
          className="flex flex-col gap-2 sm:flex-row"
        >
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className={`${fieldClass} pl-9`}
              placeholder="试试：请假需要什么材料？奖学金怎么评？校园卡丢了怎么办？"
              value={keyword}
              onChange={(event) => setKeyword(event.target.value)}
            />
          </div>
          <div className="flex gap-2">
            <Button type="submit">
              <Search className="h-4 w-4" />
              检索
            </Button>
            {searched ? (
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setKeyword("");
                  void load();
                }}
              >
                清除
              </Button>
            ) : null}
          </div>
        </form>
        <p className="mt-2 flex items-center gap-1 text-[10px] text-slate-400">
          <Sparkles className="h-3 w-3" />
          采用中文双字片段匹配，标题权重更高；智能体回答时会引用文档版本。
        </p>
      </Card>

      {searched ? (
        <p className="mb-3 text-xs text-slate-500">
          检索「{activeQuery}」共命中 {items.length} 篇文档
        </p>
      ) : null}

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<BookOpen className="h-10 w-10" />}
            title={searched ? "没有匹配的知识文档" : "知识库暂无内容"}
            description={searched ? "换一个关键词试试，或向辅导员确认。" : "管理员添加文档后会显示在这里。"}
          />
        </Card>
      ) : (
        <div className="grid gap-3 lg:grid-cols-2">
          {items.map((item) => (
            <Card key={item.id} className="flex flex-col p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone="brand">{item.category}</Badge>
                  <Badge tone="neutral">v{item.version}</Badge>
                  {typeof item.score === "number" ? <Badge tone="info">相关度 {item.score}</Badge> : null}
                  {!item.enabled ? <Badge tone="danger">已停用</Badge> : null}
                </div>
                {isAdmin ? (
                  <div className="flex items-center gap-2">
                    <Toggle checked={item.enabled} onChange={(value) => void toggle(item, value)} />
                    <button
                      onClick={() => openEdit(item)}
                      className="rounded-md p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-indigo-600"
                      title="编辑"
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </button>
                  </div>
                ) : null}
              </div>

              <h3 className="mt-2.5 font-display text-[14px] tracking-[0.01em] text-slate-900">{item.title}</h3>
              <p className="mt-1.5 line-clamp-4 flex-1 text-xs leading-relaxed text-slate-500">{item.content}</p>
              {item.updatedAt ? (
                <p className="mt-2 text-[10px] text-slate-400">更新于 {formatDateTime(item.updatedAt)}</p>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={editorOpen}
        title={editing.id ? "编辑知识文档" : "新建知识文档"}
        description="正文变更会提升版本号，智能体引用时展示最新版本。"
        onClose={() => setEditorOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditorOpen(false)}>
              取消
            </Button>
            <Button loading={submitting} onClick={save}>
              保存
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div>
            <label className={labelClass}>标题</label>
            <input
              className={fieldClass}
              value={editing.title}
              onChange={(event) => setEditing({ ...editing, title: event.target.value })}
              placeholder="例如：学生请假管理规定"
            />
          </div>
          <div>
            <label className={labelClass}>分类</label>
            <input
              className={fieldClass}
              value={editing.category}
              onChange={(event) => setEditing({ ...editing, category: event.target.value })}
              placeholder="例如：学籍管理 / 办事指南"
            />
          </div>
          <div>
            <label className={labelClass}>正文</label>
            <textarea
              rows={8}
              className={fieldClass}
              value={editing.content}
              onChange={(event) => setEditing({ ...editing, content: event.target.value })}
              placeholder="填写制度原文或办理流程"
            />
          </div>
          <label className="flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={editing.enabled}
              onChange={(event) => setEditing({ ...editing, enabled: event.target.checked })}
              className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
            />
            启用该文档（停用后智能体检索不到）
          </label>
          {formError ? <p className="text-xs text-rose-600">{formError}</p> : null}
        </div>
      </Modal>
    </div>
  );
}
