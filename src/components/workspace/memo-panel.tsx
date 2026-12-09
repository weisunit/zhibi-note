"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  Bold,
  CornerDownLeft,
  ImageIcon,
  List,
  ListOrdered,
  Loader2,
  Underline,
  MoreHorizontal,
  Pencil,
  Search,
  SearchX,
  StickyNote,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useNotes,
  type NoteMeta,
  MEMO_KIND,
} from "@/components/workspace/notes-provider";
import { Calendar } from "@/components/ui/calendar";
import { zhCN } from "date-fns/locale";
import { MarkdownView } from "@/components/markdown-view";
import { cn } from "@/lib/utils";
import { localDayKey, todayKey } from "@/lib/date";

/** 日记视图：flomo 式——大输入框即存 + 按天分组时间流 + 热力图统计 + #标签过滤 */

function formatTime(iso: string): string {
  const d = new Date(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
}

/** 本地日界：统一走 lib/date（与写作统计同口径，唯一实现） */
function dayKey(iso: string): string {
  return localDayKey(new Date(iso));
}

function formatDay(key: string): string {
  const d = new Date(key + "T00:00:00");
  if (key === todayKey()) return "今天";
  const y = new Date();
  y.setDate(y.getDate() - 1);
  if (key === localDayKey(y)) return "昨天";
  return d.toLocaleDateString("zh-CN", {
    month: "long",
    day: "numeric",
    weekday: "short",
  });
}

/** 内容渲染：Markdown（加粗/下划线/列表/图片）+ #标签高亮可点过滤 */
function ContentWithTags({
  text,
  onTagClick,
}: {
  text: string;
  onTagClick?: (tag: string) => void;
}) {
  const pre = text.replace(
    /#([^\s#。，；、！？,.:;!?()（）[\]{}]+)/g,
    "[#$1](memo-tag://$1)",
  );
  return (
    <MarkdownView
      content={pre}
      allowRaw
      className="text-sm [&_img]:rounded-lg [&_img]:max-w-full"
      components={{
        a: ({ node: _node, href, children, ...props }) => {
          const raw = href ?? "";
          if (raw.startsWith("memo-tag://")) {
            const tag = "#" + decodeURIComponent(raw.slice("memo-tag://".length));
            return (
              <a
                href={tag}
                onClick={(e) => {
                  e.preventDefault();
                  onTagClick?.(tag);
                }}
                className="text-primary hover:underline"
              >
                {children}
              </a>
            );
          }
          return (
            <a href={href} target="_blank" rel="noreferrer" {...props}>
              {children}
            </a>
          );
        },
      }}
    />
  );
}

/** 连续记录天数：日期集合倒推 */
function streakOf(days: Set<string>): number {
  let count = 0;
  const d = new Date();
  // 今天没记也允许从昨天起算
  if (!days.has(d.toISOString().slice(0, 10))) d.setDate(d.getDate() - 1);
  while (days.has(d.toISOString().slice(0, 10))) {
    count += 1;
    d.setDate(d.getDate() - 1);
  }
  return count;
}

export function MemoPanel() {
  const {
    notes,
    folders,
    loading,
    select,
    createNote,
    deleteNote,
    patchLocal,
    ensureMemoContainer,
    fulls,
    loadFull,
  } = useNotes();
  const [text, setText] = useState("");
  const [sending, setSending] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editBusy, setEditBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  /** 时间流过滤：null=默认近 3 天；某日期=只看那天（点日历设置） */
  const [dayFilter, setDayFilter] = useState<string | null>(null);

  /** 近 3 天的本地日期键（默认时间流范围） */
  const recentKeys = useMemo(() => {
    const set = new Set<string>();
    for (let i = 0; i < 3; i++) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      set.add(dayKey(d.toISOString()));
    }
    return set;
  }, []);
  const [creating, setCreating] = useState(false);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  // 全文加载失败提示（就地编辑前拉全文失败时显示，4 秒自动消失）
  const [loadError, setLoadError] = useState<string | null>(null);
  const loadErrorTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (loadErrorTimer.current) clearTimeout(loadErrorTimer.current);
    },
    [],
  );
  const showLoadError = (msg: string) => {
    setLoadError(msg);
    if (loadErrorTimer.current) clearTimeout(loadErrorTimer.current);
    loadErrorTimer.current = setTimeout(() => setLoadError(null), 4000);
  };

  const memoContainer = folders.find((f) => f.kind === MEMO_KIND) ?? null;

  // 惰性建容器（loading 完成后无容器则建一次）
  useEffect(() => {
    if (loading || creating) return;
    if (memoContainer) return;
    setCreating(true);
    void ensureMemoContainer().finally(() => setCreating(false));
  }, [loading, memoContainer, creating, ensureMemoContainer]);

  const memos = useMemo(() => {
    if (!memoContainer) return [];
    const list = notes.filter((n) => n.folderId === memoContainer.id);
    return list.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [notes, memoContainer]);

  // 全部标签（从内容提取，按出现次数排序）
  const allTags = useMemo(() => {
    const counter = new Map<string, number>();
    memos.forEach((m) => {
      const tags = (m.contentMd ?? "").match(
        /#[^\s#。，；、！？,.:;!?()（）[\]{}]+/g,
      );
      (tags ?? []).forEach((t) =>
        counter.set(t, (counter.get(t) ?? 0) + 1),
      );
    });
    return [...counter.entries()].sort((a, b) => b[1] - a[1]);
  }, [memos]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memos.filter((m) => {
      const content = m.contentMd ?? "";
      const tagOk = !tagFilter || content.includes(tagFilter);
      const qOk = !q || content.toLowerCase().includes(q);
      // 默认显示近 3 天；点日历某天则只看那天；搜索/标签过滤时看全部
      const dayOk = dayFilter
        ? dayKey(m.createdAt) === dayFilter
        : !query.trim() && !tagFilter
          ? recentKeys.has(dayKey(m.createdAt))
          : true;
      return tagOk && qOk && dayOk;
    });
  }, [memos, query, tagFilter, dayFilter, recentKeys]);

  // 列表瘦身无全文：日记视图按需拉取（串行，缓存后不再请求）
  useEffect(() => {
    const missing = memos.filter((m) => !fulls[m.id]);
    if (!missing.length) return;
    let cancelled = false;
    void (async () => {
      for (const m of missing) {
        if (cancelled) return;
        await loadFull(m.id);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [memos, fulls, loadFull]);

  // 按天分组
  const groups = useMemo(() => {
    const map = new Map<string, NoteMeta[]>();
    visible.forEach((m) => {
      const key = dayKey(m.createdAt);
      map.set(key, [...(map.get(key) ?? []), m]);
    });
    return [...map.entries()].sort((a, b) => (a[0] < b[0] ? 1 : -1));
  }, [visible]);

  /** 有日记的日期（月历修饰标记） */
  const hasEntryDates = useMemo(
    () =>
      memos.map((m) => new Date(dayKey(m.createdAt) + "T00:00:00")),
    [memos],
  );

  // 热力图数据：近 90 天每日条数
  const heat = useMemo(() => {
    const counter = new Map<string, number>();
    memos.forEach((m) => {
      const k = dayKey(m.createdAt);
      counter.set(k, (counter.get(k) ?? 0) + 1);
    });
    const days: { key: string; count: number }[] = [];
    for (let i = 89; i >= 0; i--) {
      const d = new Date();
      d.setDate(d.getDate() - i);
      days.push({
        key: dayKey(d.toISOString()),
        count: counter.get(dayKey(d.toISOString())) ?? 0,
      });
    }
    return days;
  }, [memos]);

  const streak = useMemo(() => {
    const days = new Set(memos.map((m) => dayKey(m.createdAt)));
    return streakOf(days);
  }, [memos]);

  /** 发送：Enter 直接保存（Shift+Enter 换行由 textarea 默认处理）。
   * busy 用 try/finally 释放：fetch 抛错（断网）时输入不至于永久卡死（P2-23） */
  const handleSend = async () => {
    if (!text.trim() || !memoContainer || sending) return;
    setSending(true);
    try {
      const note = await createNote(memoContainer.id, "");
      if (!note) return;
      // createNote 建的是空内容，补写正文（乐观锁用响应的 updatedAt）
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentMd: text,
          expectedUpdatedAt: note.updatedAt,
        }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        patchLocal(note.id, {
          contentMd: text,
          updatedAt: updated.updatedAt,
        });
        setText("");
      }
    } finally {
      setSending(false);
    }
    select(null); // 发送后留在卡片流，不打开编辑器
    inputRef.current?.focus();
  };

  /** 就地编辑保存（busy 用 try/finally 释放，断网不卡死，P2-23） */
  const handleEditSave = async (note: NoteMeta) => {
    if (!editText.trim()) return;
    setEditBusy(true);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentMd: editText,
          expectedUpdatedAt: note.updatedAt,
        }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        patchLocal(note.id, {
          contentMd: editText,
          updatedAt: updated.updatedAt,
        });
        setEditingId(null);
      }
    } finally {
      setEditBusy(false);
    }
  };

  const hasAny = memos.length > 0;

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="mx-auto flex w-full max-w-6xl min-h-0 flex-1 flex-col gap-8 px-6 py-5 lg:flex-row">
      {/* 左栏：紧凑统计卡（240px） */}
      <aside className="order-2 w-full shrink-0 lg:order-1 lg:w-[280px]">
        <div className="rounded-xl border border-border bg-card p-4 lg:sticky lg:top-5">
          <div className="flex items-baseline gap-5">
            <div>
              <div className="text-lg font-semibold">{memos.length}</div>
              <div className="text-[11px] text-muted-foreground">条</div>
            </div>
            <div>
              <div className="text-lg font-semibold">{streak}</div>
              <div className="text-[11px] text-muted-foreground">连续天</div>
            </div>
          </div>

          {/* 月历：翻任意月，有日记的日期绿阶标记，点击查看当天 */}
          <div className="mt-3 w-full overflow-hidden [&_[data-slot=calendar]]:w-full">
            <Calendar
              locale={zhCN}
              mode="single"
              selected={dayFilter ? new Date(dayFilter + "T00:00:00") : undefined}
              onSelect={(d) => setDayFilter(d ? dayKey(d.toISOString()) : null)}
              modifiers={{ hasEntry: hasEntryDates }}
              modifiersClassNames={{ hasEntry: "bg-primary/25 font-medium text-primary-foreground" }}
              classNames={{
                day_button: "mx-auto size-7 rounded-md text-[11px] hover:bg-muted",
              }}
            />
          </div>

          {/* 热力图：近 90 天记录密度 */}
          <div className="mt-3 grid grid-flow-col grid-rows-7 gap-[3px]">
            {heat.map(({ key, count }) => (
              <span
                key={key}
                title={key + " · " + count + " 条"}
                className={cn(
                  "size-[9px] rounded-[2px]",
                  count === 0 && "bg-muted",
                  count === 1 && "bg-primary/30",
                  count === 2 && "bg-primary/55",
                  count >= 3 && "bg-primary",
                )}
              />
            ))}
          </div>

          {allTags.length > 0 && (
            <div className="mt-3 flex flex-wrap gap-1.5">
              {allTags.slice(0, 16).map(([tag, count]) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => setTagFilter(tagFilter === tag ? null : tag)}
                  className={cn(
                    "rounded-full border px-2 py-0.5 text-[11px] transition-colors",
                    tagFilter === tag
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  {tag} {count}
                </button>
              ))}
            </div>
          )}
        </div>
      </aside>

      {/* 右主列：输入框 + 时间流（内容限宽 640 居中） */}
      <main className="order-1 min-w-0 flex-1 lg:order-2 lg:min-h-0 lg:overflow-y-auto">
      <div className="mx-auto max-w-[640px]">
      {loadError && (
        <div className="mb-2 flex items-center gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-1.5 text-xs text-destructive">
          {loadError}
          <button
            type="button"
            aria-label="关闭提示"
            onClick={() => setLoadError(null)}
            className="ml-auto hover:opacity-70"
          >
            <X className="size-3.5" />
          </button>
        </div>
      )}
      <div className="flex items-center gap-2 pb-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索日记"
            className="h-8 border-none bg-muted pl-8 text-sm shadow-none focus-visible:ring-1"
          />
        </div>
      </div>
      <ScrollArea className="flex-1">
        <div className="pt-2 pb-8">
          {/* 输入框：flomo 式精简工具栏 */}
          <MemoComposer
            value={text}
            onChange={setText}
            onSubmit={() => void handleSend()}
            placeholder="现在的想法是…"
            rows={4}
          />

          {dayFilter ? (
            <div className="mt-4 flex items-center gap-2 text-xs text-muted-foreground">
              <span>正在查看：{formatDay(dayFilter)}</span>
              <button
                type="button"
                onClick={() => setDayFilter(null)}
                className="text-primary hover:underline"
              >
                返回近 3 天 ×
              </button>
            </div>
          ) : (
            <p className="mt-4 text-[11px] text-muted-foreground/60">
              默认显示近 3 天 · 点左栏日历查看任意日期
            </p>
          )}

          {/* 时间流 */}
          <div className="mt-4 space-y-4">
            {loading &&
              Array.from({ length: 4 }).map((_, i) => (
                <Skeleton key={i} className="h-16 rounded-xl" />
              ))}

            {!loading && !hasAny && !creating && (
              <div className="flex flex-col items-center gap-3 py-14 text-center">
                <div className="flex size-14 items-center justify-center rounded-2xl bg-muted">
                  <StickyNote className="size-7 text-muted-foreground/60" strokeWidth={1.25} />
                </div>
                <p className="text-sm font-medium">第一句，从现在开始</p>
                <p className="text-xs text-muted-foreground">
                  在上方写下想法，Enter 即存
                </p>
              </div>
            )}

            {!loading &&
              groups.map(([key, items]) => (
                <div key={key} className="relative pl-4">
                  <span className="absolute bottom-0 left-[3px] top-2 w-px bg-border/70" />
                  <span className="absolute left-0 top-2 size-1.5 rounded-full bg-primary/50 ring-4 ring-background" />
                  <div className="mb-1.5 flex items-center gap-2">
                    <span className="text-xs font-medium text-muted-foreground">
                      {formatDay(key)}
                    </span>
                    <span className="h-px flex-1 bg-border/60" />
                  </div>
                  {items.map((m) => (
                    <div
                      key={m.id}
                      className="group rounded-xl border border-border bg-card px-4 py-3 transition-colors hover:border-primary/30"
                    >
                      {editingId === m.id ? (
                        <MemoComposer
                          value={editText}
                          onChange={setEditText}
                          onSubmit={() => void handleEditSave(m)}
                          onCancel={() => setEditingId(null)}
                          placeholder="编辑日记"
                          submitLabel="保存"
                          autoFocus
                          rows={3}
                        />
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground/70">
                              {formatTime(m.createdAt)}
                            </span>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <button
                                    type="button"
                                    title="更多操作"
                                    className="rounded-md p-1 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
                                  >
                                    <MoreHorizontal className="size-3.5" />
                                  </button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent align="end" className="w-32">
                                  <DropdownMenuItem
                                    onClick={() => {
                                      // 就地编辑必须基于全文：列表条目只有截断摘要，
                                      // 直接打开会拿摘要覆盖原文，先拉全文（P1-4）
                                      void (async () => {
                                        const full = await loadFull(m.id);
                                        if (!full) {
                                          showLoadError(
                                            "全文加载失败，请检查网络后重试",
                                          );
                                          return;
                                        }
                                        setEditingId(m.id);
                                        setEditText(full.contentMd ?? "");
                                      })();
                                    }}
                                  >
                                    <Pencil className="mr-2 size-3.5" />
                                    编辑
                                  </DropdownMenuItem>
                                  <DropdownMenuItem
                                    className="text-destructive focus:text-destructive"
                                    onClick={() => void deleteNote(m.id)}
                                  >
                                    <Trash2 className="mr-2 size-3.5" />
                                    删除
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            </div>
                          </div>
                          <div className="whitespace-pre-wrap text-sm leading-relaxed">
                            <ContentWithTags
                              text={fulls[m.id]?.contentMd ?? m.contentMd ?? ""}
                              onTagClick={(t) =>
                                setTagFilter(tagFilter === t ? null : t)
                              }
                            />
                          </div>
                        </>
                      )}
                    </div>
                  ))}
                </div>
              ))}

            {!loading &&
              visible.length === 0 &&
              hasAny &&
              (query || tagFilter || dayFilter) && (
                <div className="flex flex-col items-center gap-2 py-10 text-center text-muted-foreground">
                  <SearchX className="size-5 text-muted-foreground/50" />
                  <p className="text-xs">没有匹配的日记</p>
                </div>
              )}
          </div>
        </div>
      </ScrollArea>
      </div>
      </main>
      </div>
      </div>
  );
}

/** 精简编辑器：textarea + 基本工具栏（#/加粗/列表）+ 字数，新建与就地编辑复用 */
function MemoComposer({
  value,
  onChange,
  onSubmit,
  onCancel,
  placeholder,
  submitLabel = "发送",
  autoFocus,
  rows = 2,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onCancel?: () => void;
  placeholder: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);

  /** 图片上传到 Blob，光标处插入 markdown 图 */
  const handleImage = async (file: File) => {
    if (imgBusy) return;
    setImgBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error("upload failed");
      const { url } = (await res.json()) as { url: string };
      insert(`\n![](${url})\n`);
    } finally {
      setImgBusy(false);
    }
  };

  /** 光标处插入文本（或包裹选区） */
  const insert = (before: string, after = "") => {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next =
      value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + (end - start) + after.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const words = value.replace(/\s+/g, "").length;

  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-3 shadow-soft transition-colors focus-within:border-primary/50",
        autoFocus && "border-primary/50",
      )}
    >
      <textarea
        ref={taRef}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (value.trim()) onSubmit();
          }
          // IME 组合中（中文候选词）按 Esc 只是取消候选，不能关编辑器丢现场（P2-22）
          if (e.key === "Escape" && !e.nativeEvent.isComposing && onCancel) {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={placeholder}
        rows={rows}
        className="w-full resize-none border-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground/60"
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImage(file);
          e.target.value = "";
        }}
      />
      <div className="mt-1 flex items-center gap-0.5">
        <button
          type="button"
          title="插入标签"
          onClick={() => insert("#")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <span className="text-sm font-medium">#</span>
        </button>
        <button
          type="button"
          title="上传图片"
          onClick={() => imgInputRef.current?.click()}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <ImageIcon className="size-3.5" />
        </button>
        <span className="mx-1 h-4 w-px bg-border" />
        <button
          type="button"
          title="加粗"
          onClick={() => insert("**", "**")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bold className="size-3.5" />
        </button>
        <button
          type="button"
          title="下划线"
          onClick={() => insert("<u>", "</u>")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <Underline className="size-3.5" />
        </button>
        <button
          type="button"
          title="无序列表"
          onClick={() => insert("\n- ")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <List className="size-3.5" />
        </button>
        <button
          type="button"
          title="有序列表"
          onClick={() => insert("\n1. ")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <ListOrdered className="size-3.5" />
        </button>
        <span className="mx-1 h-4 w-px bg-border" />
        <span className="text-[11px] text-muted-foreground/60">
          {words > 0 ? `${words} 字` : "Enter 发送 · Shift+Enter 换行"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {onCancel && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onCancel}>
              取消
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 gap-1"
            disabled={!value.trim()}
            onClick={onSubmit}
          >
            <CornerDownLeft className="size-3.5" />
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
