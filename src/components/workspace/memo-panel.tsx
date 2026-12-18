"use client";

import { enqueue, LOCAL } from "@/lib/offline";
import { VersionHistory } from "./version-history";

import { useEffect, useMemo, useRef, useState } from "react";
import { MoreHorizontal, Pencil, Search, SearchX, StickyNote, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Skeleton } from "@/components/ui/skeleton";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useNotes,
  type NoteMeta,
  type NoteFull,
  MEMO_KIND,
} from "@/components/workspace/notes-provider";
import { Calendar } from "@/components/ui/calendar";
import { zhCN } from "date-fns/locale";
import { Backlinks, LinkedMarkdown } from "./linked-notes";
import { YearReview } from "./year-review";
import { tagsOf } from "@/lib/year-review";
import { cn } from "@/lib/utils";
import { localDayKey, todayKey } from "@/lib/date";
import { MemoComposer } from "./memo-composer";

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

/** 连续记录天数：日期集合倒推 */
function streakOf(days: Set<string>): number {
  let count = 0;
  const d = new Date();
  // 今天没记也允许从昨天起算
  if (!days.has(localDayKey(d))) d.setDate(d.getDate() - 1);
  while (days.has(localDayKey(d))) {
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
    select, selectedId,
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
  const [editVersion, setEditVersion] = useState("");
  const [conflict, setConflict] = useState<NoteFull | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  /** 时间流过滤：null=默认近 3 天；某日期=只看那天（点日历设置） */
  const [chosenDay, chooseDay] = useState<string | null>(null);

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
  const [containerFailed, setContainerFailed] = useState(false);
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
    if (loading || memoContainer || containerFailed) return;
    let cancelled = false;
    void ensureMemoContainer().catch(() => null).then((folder) => {
      if (!cancelled && !folder) setContainerFailed(true);
    });
    return () => { cancelled = true; };
  }, [loading, memoContainer, containerFailed, ensureMemoContainer]);

  const memos = useMemo(() => {
    if (!memoContainer) return [];
    const list = notes.filter((n) => n.folderId === memoContainer.id);
    return list.sort(
      (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
    );
  }, [notes, memoContainer]);

  const target = memos.find(m => m.id === selectedId);
  const dayFilter = target ? dayKey(target.createdAt) : chosenDay;
  function setDayFilter(day: string | null) {
    select(null);
    chooseDay(day);
    setQuery("");
    setTagFilter(null);
  }

  function toggleTag(tag: string) {
    if (target) setDayFilter(null);
    setTagFilter(tagFilter === tag ? null : tag);
  }

  // 全部标签（从内容提取，按出现次数排序）
  const allTags = useMemo(() => {
    const counter = new Map<string, number>();
    memos.forEach((m) => {
      tagsOf(fulls[m.id] ?? m).forEach((t) =>
        counter.set(t, (counter.get(t) ?? 0) + 1),
      );
    });
    return [...counter.entries()].sort((a, b) => b[1] - a[1]);
  }, [memos, fulls]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memos.filter((m) => {
      const content = fulls[m.id]?.contentMd ?? m.contentMd ?? "";
      const tagOk = !tagFilter || tagsOf(fulls[m.id] ?? m).includes(tagFilter);
      const qOk = !q || content.toLowerCase().includes(q);
      // 默认显示近 3 天；点日历某天则只看那天；搜索/标签过滤时看全部
      const dayOk = dayFilter
        ? dayKey(m.createdAt) === dayFilter
        : !query.trim() && !tagFilter
          ? recentKeys.has(dayKey(m.createdAt))
          : true;
      return target ? m.id === target.id : tagOk && qOk && dayOk;
    });
  }, [memos, fulls, query, tagFilter, dayFilter, recentKeys, target]);

  // 列表瘦身无全文：日记视图按需拉取（串行，缓存后不再请求）
  useEffect(() => {

    let cancelled = false;
    void (async () => {
      for (const m of memos) {
        if (cancelled) return;
        await loadFull(m.id).catch(() => null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [memos, loadFull]);

  // 从年度回顾或反向链接跳至较早的日期时优先加载，避免排在整年日记之后。
  useEffect(() => {
    if (!dayFilter) return;
    for (const m of memos) {
      if (dayKey(m.createdAt) === dayFilter) void loadFull(m.id).catch(() => null);
    }
  }, [dayFilter, memos, loadFull]);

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
      const note = await createNote(memoContainer.id, "", text);
      if (!note) {
        showLoadError("日记未保存，请重试");
        return;
      }
      setText(previous => previous === text ? "" : previous);
    } catch {
      showLoadError("无法保存日记，请保留原文");
      return;
    } finally {
      setSending(false);
    }
    setDayFilter(null); // 发送后留在卡片流，不打开编辑器
    inputRef.current?.focus();
  };

  /** 就地编辑保存（busy 用 try/finally 释放，断网不卡死，P2-23） */
  const handleEditSave = async (note: NoteMeta) => {
    if (!editText.trim() || editBusy) return;
    setEditBusy(true);
    try {
      const expected = conflict?.updatedAt ?? editVersion;
      const res = navigator.onLine && expected !== LOCAL ? await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          contentMd: editText,
          expectedUpdatedAt: expected,
        }),
      }).catch(() => null) : null;
      if (!res) {
        await enqueue({ ...note, contentMd: editText, updatedAt: expected });
        patchLocal(note.id, { contentMd: editText, updatedAt: expected });
        setEditingId(null);
        setConflict(null);
      } else if (res.status === 409) {
        const { current } = await res.json() as { current: NoteFull };
        setConflict(current);
        patchLocal(note.id, current);
      } else if (res.ok) {
        const { note: updated } = await res.json() as { note: NoteFull };
        patchLocal(note.id, updated);
        setConflict(null);
        setEditingId(null);
      } else {
        showLoadError("日记未保存，请重试");
      }
    } catch {
      showLoadError("日记未保存，请检查网络后重试");
    } finally {
      setEditBusy(false);
    }
  };

  const hasAny = memos.length > 0;

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="mx-auto flex w-full max-w-6xl min-h-0 flex-1 flex-col gap-8 overflow-y-auto px-4 py-5 sm:px-6 lg:flex-row lg:overflow-hidden">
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
                  onClick={() => toggleTag(tag)}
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
      <main className="order-1 min-w-0 shrink-0 lg:flex-1 lg:order-2 lg:min-h-0 lg:overflow-y-auto">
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
            onChange={(e) => { if (target) setDayFilter(null); setQuery(e.target.value); }}
            placeholder="搜索日记"
            className="h-8 border-none bg-muted pl-8 text-sm shadow-none focus-visible:ring-1"
          />
        </div>
        <YearReview memos={memos} fulls={fulls} onDay={setDayFilter} />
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

            {!memoContainer && containerFailed && (
              <button onClick={() => setContainerFailed(false)}>日记加载失败，点击重试</button>
            )}
            {!loading && !hasAny && memoContainer && (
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
                        <fieldset disabled={editBusy} className="min-w-0">
                          {conflict && (
                            <div role="alert" className="mb-2 text-sm">
                              云端日记已修改。下方保留本地稿，取消编辑可使用云端版本。
                              <details>
                                <summary>查看云端版本</summary>
                                <pre className="max-h-48 overflow-auto whitespace-pre-wrap">{conflict.contentMd}</pre>
                              </details>
                            </div>
                          )}
                          <MemoComposer
                            value={editText}
                            onChange={setEditText}
                            onSubmit={() => { if (!conflict) void handleEditSave(m); }}
                            onConfirmConflict={conflict ? () => void handleEditSave(m) : undefined}
                            onCancel={() => setEditingId(null)}
                            placeholder="编辑日记"
                            submitLabel={conflict ? "用本地稿覆盖云端" : "保存"}
                            autoFocus
                            rows={3}
                          />
                        </fieldset>
                      ) : (
                        <>
                          <div className="flex items-center justify-between">
                            <span className="text-[11px] text-muted-foreground/70">
                              {formatTime(m.createdAt)}
                            </span>
                            <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                              <VersionHistory note={fulls[m.id] ?? m} />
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
                                      if (editingId && editingId !== m.id) {
                                        showLoadError("请先保存或取消正在编辑的日记");
                                        return;
                                      }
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
                                        setEditVersion(full.updatedAt);
                                        setConflict(null);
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
                            {fulls[m.id]?.contentMd === undefined && m.contentMd === undefined ?
                              <span className="text-muted-foreground">{m.excerpt}（全文尚未加载）</span> :
                              <LinkedMarkdown note={m}
                              content={fulls[m.id]?.contentMd ?? m.contentMd ?? ""}
                              tagClick={toggleTag}
                            />}
                            <Backlinks id={m.id} />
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
