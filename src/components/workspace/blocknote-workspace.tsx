"use client";

import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

import {
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTheme } from "next-themes";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { zh } from "@blocknote/core/locales";
import {
  Check,
  ChevronLeft,
  CloudOff,
  Copy,
  Globe,
  ListTree,
  ChevronDown,
  ChevronUp,
  Loader2,
  Link2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRight,
  Pencil,
  PanelLeftOpen,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { MarkdownView } from "@/components/markdown-view";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  useNotes,
  type NoteFull,
  type NoteMeta,
} from "@/components/workspace/notes-provider";
import { readLastEdit, writeLastEdit } from "@/lib/last-edit";
import { countWords } from "@/lib/excerpt";
import {
  chapterNum,
  collectSubtreeIds,
  findBodyFolder,
  novelRootOf,
} from "@/lib/novel";
import {
  clearDraft,
  getDraft,
  putDraft,
  type Draft,
} from "@/lib/draft-store";
import { cn } from "@/lib/utils";

const SAVE_DEBOUNCE_MS = 1500;
/** 防抖会被连续打字无限重置：距上次成功保存超过该时长则立即强制落库 */
const SAVE_MAX_WAIT_MS = 10000;
/** 字数统计与 IndexedDB 草稿的节流 */
const META_TICK_MS = 500;

/** 上传到 /api/upload → Vercel Blob，返回 URL 插入块 */
async function uploadToBlob(file: File): Promise<string> {
  const fd = new FormData();
  fd.append("file", file);
  const res = await fetch("/api/upload", { method: "POST", body: fd });
  if (!res.ok) {
    const { error } = (await res.json().catch(() => ({}))) as { error?: string };
    throw new Error(error ?? "上传失败");
  }
  const { url } = (await res.json()) as { url: string };
  return url;
}

type SaveState = "idle" | "saving" | "saved" | "error";
type ViewMode = "read" | "edit";

function SaveIndicator({ state }: { state: SaveState }) {
  if (state === "saving") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Loader2 className="size-3 animate-spin" />
        保存中…
      </span>
    );
  }
  if (state === "saved") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <Check className="size-3 text-primary" />
        已保存
      </span>
    );
  }
  if (state === "error") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-destructive">
        <CloudOff className="size-3" />
        保存失败，已回滚到云端版本
      </span>
    );
  }
  return null;
}

/** 从 Markdown 提取标题大纲（跳过代码围栏内的行） */
function extractHeadings(contentMd: string): {
  level: number;
  text: string;
  index: number;
}[] {
  const result: { level: number; text: string; index: number }[] = [];
  let inFence = false;
  let headingIndex = 0;
  for (const line of contentMd.split("\n")) {
    if (/^\s*```/.test(line)) {
      inFence = !inFence;
      continue;
    }
    if (inFence) continue;
    const m = line.match(/^(#{1,3})\s+(.+?)\s*$/);
    if (m) {
      result.push({ level: m[1].length, text: m[2], index: headingIndex++ });
    }
  }
  return result;
}

/** 公开分享：开关 + 有效期 + 复制链接 */
const EXPIRY_OPTIONS = [
  { label: "永久", days: null },
  { label: "24 小时", days: 1 },
  { label: "7 天", days: 7 },
  { label: "30 天", days: 30 },
] as const;

function ShareButton({ note }: { note: NoteMeta }) {
  const { patchLocal } = useNotes();
  const [isPublic, setIsPublic] = useState(note.isPublic);
  const [slug, setSlug] = useState(note.slug);
  const [expiresAt, setExpiresAt] = useState<string | null>(
    note.shareExpiresAt,
  );
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const isExpired =
        !!expiresAt && new Date(expiresAt).getTime() < Date.now();
      if (!cancelled) setExpired(isExpired);
    })();
    return () => {
      cancelled = true;
    };
  }, [expiresAt]);

  async function toggle(checked: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: checked }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        setIsPublic(updated.isPublic);
        setSlug(updated.slug);
        setExpiresAt(updated.shareExpiresAt);
        patchLocal(note.id, {
          isPublic: updated.isPublic,
          slug: updated.slug,
          shareExpiresAt: updated.shareExpiresAt,
          updatedAt: updated.updatedAt,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function setExpiry(days: number | null) {
    setBusy(true);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareExpiresDays: days }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        setExpiresAt(updated.shareExpiresAt);
        patchLocal(note.id, {
          shareExpiresAt: updated.shareExpiresAt,
          updatedAt: updated.updatedAt,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const link = `${window.location.origin}/p/${slug}`;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const expiryHint = expired
    ? "链接已过期，选择新的有效期即可恢复"
    : expiresAt
      ? `${new Date(expiresAt).toLocaleString("zh-CN", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })} 失效`
      : "长期有效";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={isPublic ? "已公开，点击管理" : "分享设置"}
          className={cnShareBtn(isPublic)}
        >
          <Globe className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">公开访问</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              开启后任何人可通过链接阅读此笔记
            </p>
          </div>
          <Switch checked={isPublic} disabled={busy} onCheckedChange={(v) => void toggle(v)} />
        </div>

        {isPublic && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                有效期
              </span>
              <span
                className={cn(
                  "text-xs",
                  expired ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {expiryHint}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {EXPIRY_OPTIONS.map(({ label, days }) => {
                const isCurrent = days === null ? expiresAt === null : false;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={busy}
                    onClick={() => void setExpiry(days)}
                    className={cn(
                      "rounded-lg border px-1 py-1.5 text-xs transition-colors",
                      isCurrent
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {expired && (
              <p className="text-xs text-destructive">
                链接已过期，选择新的有效期即可恢复访问
              </p>
            )}
          </div>
        )}

        {isPublic && slug && !expired && (
          <div className="mt-3 flex items-center gap-2">
            <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-muted px-2">
              <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-xs text-muted-foreground">
                /p/{slug}
              </span>
            </div>
            <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => void copyLink()}>
              {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
              {copied ? "已复制" : "复制"}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function cnShareBtn(active: boolean) {
  return [
    "flex size-8 items-center justify-center rounded-lg transition-colors",
    active
      ? "text-primary hover:bg-accent"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  ].join(" ");
}

/** 大纲目录：标题列表 + 点击跳转到正文对应位置 */
function TocPopover({
  contentMd,
  onJump,
}: {
  contentMd: string;
  onJump: (headingIndex: number) => void;
}) {
  const headings = useMemo(() => extractHeadings(contentMd), [contentMd]);
  if (headings.length === 0) return null;

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="大纲目录"
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <ListTree className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="max-h-80 w-64 overflow-y-auto">
        <p className="mb-1.5 text-xs font-medium text-muted-foreground">大纲</p>
        <div className="space-y-0.5">
          {headings.map((h) => (
            <button
              key={h.index}
              type="button"
              onClick={() => onJump(h.index)}
              className={cn(
                "block w-full truncate rounded-md px-2 py-1 text-left text-xs transition-colors hover:bg-muted",
                h.level === 1 && "font-medium text-foreground",
                h.level > 1 && "text-muted-foreground",
              )}
              style={{ paddingLeft: `${(h.level - 1) * 14 + 8}px` }}
            >
              {h.text}
            </button>
          ))}
        </div>
      </PopoverContent>
    </Popover>
  );
}

/**
 * 笔记工作区：默认阅读态（防误触），点「编辑」进入编辑器。
 * 仅客户端挂载 —— BlockNote 依赖 DOM。
 */
export default function BlockNoteWorkspace({
  note,
  onBack,
  onExpandSidebar,
  isNovelChapter,
}: {
  note: NoteFull;
  onBack?: () => void;
  onExpandSidebar?: () => void;
  isNovelChapter?: boolean;
}) {
  const { patchLocal, folders, notes, select, fulls, loadFull } = useNotes();
  // 小说章节默认进编辑（写是主力动作）；上次在这篇上的模式优先
  const [mode, setMode] = useState<ViewMode>(() => {
    const last = readLastEdit();
    if (last?.noteId === note.id) return last.mode;
    return isNovelChapter ? "edit" : "read";
  });
  const [zen, setZen] = useState(false);

  // 章节导航：正文倒序列表里当前章的前后（前=更新的章，后=更旧的章）
  const chapterNav = useMemo(() => {
    if (!isNovelChapter) return null;
    const root = novelRootOf({ folderId: note.folderId }, folders);
    const body = root ? findBodyFolder(root.id, folders) : null;
    if (!root || !body) return null;
    const chapters = notes
      .filter((n) => n.folderId === body.id)
      .sort(
        (a, b) =>
          (chapterNum(b.title) ?? -1) - (chapterNum(a.title) ?? -1),
      );
    const idx = chapters.findIndex((c) => c.id === note.id);
    if (idx < 0) return null;
    return {
      newer: idx > 0 ? chapters[idx - 1] : null,
      older: idx < chapters.length - 1 ? chapters[idx + 1] : null,
    };
  }, [isNovelChapter, note.id, folders, notes]);

  function jumpChapter(target: { id: string }) {
    editSurfaceRef.current?.flushSave();
    select(target.id);
  }

  // 分屏对照：右侧只读参照栏（宽屏）
  const [splitOpen, setSplitOpen] = useState(false);
  const [splitId, setSplitId] = useState<string | null>(null);
  const [splitFull, setSplitFull] = useState<NoteFull | null>(null);

  // 参照候选：本书（小说）或同文件夹（普通笔记）的其他笔记
  const splitCandidates = useMemo(() => {
    const root = novelRootOf({ folderId: note.folderId }, folders);
    const ids = root ? collectSubtreeIds(folders, root.id) : null;
    return notes.filter(
      (n) =>
        !n.deletedAt &&
        n.id !== note.id &&
        (ids ? n.folderId && ids.has(n.folderId) : n.folderId === note.folderId),
    );
  }, [note.id, note.folderId, folders, notes]);

  const splitNote = splitId
    ? (notes.find((n) => n.id === splitId) ?? null)
    : null;

  useEffect(() => {
    let cancelled = false;
    if (!splitId) {
      setSplitFull(null);
      return;
    }
    void (async () => {
      const full = fulls[splitId] ?? (await loadFull(splitId));
      if (!cancelled) setSplitFull(full ?? null);
    })();
    return () => {
      cancelled = true;
    };
  }, [splitId, fulls, loadFull]);

  // 持久化分屏状态
  useEffect(() => {
    try {
      localStorage.setItem("vn-split", splitOpen ? "1" : "0");
    } catch {}
  }, [splitOpen]);
  useEffect(() => {
    try {
      if (splitId) localStorage.setItem("vn-split-note", splitId);
    } catch {}
  }, [splitId]);
  useEffect(() => {
    try {
      if (localStorage.getItem("vn-split") === "1") setSplitOpen(true);
      const sid = localStorage.getItem("vn-split-note");
      if (sid) setSplitId(sid);
    } catch {}
  }, []);

  // Alt+↑/↓ 翻章（编辑模式 ↑↓ 是光标移动，需 Alt 组合；IME 组合期忽略）
  const chapterNavRef = useRef(chapterNav);
  chapterNavRef.current = chapterNav;
  const jumpRef = useRef(jumpChapter);
  jumpRef.current = jumpChapter;
  useEffect(() => {
    if (!isNovelChapter) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || !e.altKey) return;
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const nav = chapterNavRef.current;
      if (!nav) return;
      e.preventDefault();
      const target = e.key === "ArrowUp" ? nav.newer : nav.older;
      if (target) jumpRef.current(target);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isNovelChapter]);
  const [title, setTitle] = useState(note.title);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [wordCount, setWordCount] = useState(countWords(note.contentMd));

  const titleRef = useRef(note.title);
  const editSurfaceRef = useRef<{ flushSave: () => void } | null>(null);
  // 大纲跳转的查询域限定在本实例（页面里有桌面/手机双渲染实例，
  // document 级查询会命中隐藏实例导致桌面跳转失效，P1-5）
  const workspaceRef = useRef<HTMLDivElement>(null);

  function switchMode(next: ViewMode) {
    if (mode === "edit" && next === "read") {
      // 退出编辑前冲刷未保存的修改
      editSurfaceRef.current?.flushSave();
    }
    const prev = readLastEdit();
    writeLastEdit({
      noteId: note.id,
      mode: next,
      cursor: prev?.noteId === note.id ? prev.cursor : undefined,
    });
    setMode(next);
  }

  return (
    <div
      ref={workspaceRef}
      className={cn(
        "flex h-full flex-col bg-card",
        zen && "fixed inset-0 z-50 overflow-hidden bg-background",
      )}
    >
      {zen ? (
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-border/40 px-4">
          <span className="text-xs text-muted-foreground">
            {wordCount} 字 · Esc 退出
          </span>
          <button
            type="button"
            onClick={() => setZen(false)}
            title="退出沉浸模式 (Esc)"
            className="flex size-8 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted"
          >
            <Minimize2 className="size-4" />
          </button>
        </div>
      ) : (
      <header className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-3 md:h-14 md:px-5">
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            title="返回列表"
            className="flex size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted md:hidden"
          >
            <ChevronLeft className="size-5" />
          </button>
        )}
        {onExpandSidebar && (
          <button
            type="button"
            onClick={onExpandSidebar}
            title="展开侧栏 (⌘\\)"
            className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted md:flex"
          >
            <PanelLeftOpen className="size-5" />
          </button>
        )}
        {mode === "edit" ? (
          <Input
            value={title}
            placeholder="无标题"
            onChange={(e) => {
              titleRef.current = e.target.value;
              setTitle(e.target.value);
            }}
            className="h-8 min-w-0 border-none bg-transparent px-0 text-base font-semibold tracking-tight shadow-none focus-visible:ring-0 md:text-lg"
          />
        ) : (
          <h1
            className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight md:text-lg"
            title={title}
          >
            {title.trim() || "无标题"}
          </h1>
        )}
        <div className="flex shrink-0 items-center gap-1">
          {isNovelChapter && chapterNav && (
            <>
              <button
                type="button"
                disabled={!chapterNav.newer}
                onClick={() => chapterNav.newer && jumpChapter(chapterNav.newer)}
                title="上一章（更新的章节）"
                className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted disabled:opacity-30"
              >
                <ChevronUp className="size-4" />
              </button>
              <button
                type="button"
                disabled={!chapterNav.older}
                onClick={() => chapterNav.older && jumpChapter(chapterNav.older)}
                title="下一章（更旧的章节）"
                className="flex size-7 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted disabled:opacity-30"
              >
                <ChevronDown className="size-4" />
              </button>
            </>
          )}
          {isNovelChapter && (
            <span className="hidden shrink-0 text-[11px] text-muted-foreground/70 md:block">
              {wordCount} 字
            </span>
          )}
          <TocPopover
            contentMd={fulls[note.id]?.contentMd ?? note.contentMd}
            onJump={(i) => {
              // 查询域限定在本实例：桌面+手机双渲染实例并存时
              // document 级查询会命中隐藏的手机实例，导致桌面跳转失效（P1-5）
              const root =
                mode === "read"
                  ? workspaceRef.current?.querySelector(".note-prose-read")
                  : workspaceRef.current?.querySelector(".bn-editor");
              const heads = root?.querySelectorAll("h1, h2, h3");
              heads?.[i]?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
          <ShareButton note={note} />
          {mode === "edit" && (
            <div className="hidden w-32 items-center justify-end md:flex">
              <SaveIndicator state={saveState} />
            </div>
          )}
          {mode === "read" ? (
            <Button
              size="sm"
              variant="outline"
              className="h-8 shrink-0 gap-1.5"
              onClick={() => switchMode("edit")}
            >
              <Pencil className="size-3.5" />
              编辑
            </Button>
          ) : (
            <Button
              size="sm"
              className="h-8 shrink-0 gap-1.5"
              onClick={() => switchMode("read")}
            >
              <Check className="size-3.5" />
              完成
            </Button>
          )}
          {mode === "edit" && (
            <button
              type="button"
              onClick={() => setZen(true)}
              title="沉浸模式（全屏写作）"
              className="hidden size-8 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-muted md:flex"
            >
              <Maximize2 className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => setSplitOpen((v) => !v)}
            title="分屏对照（写作时侧看设定/大纲）"
            className={cn(
              "hidden size-8 shrink-0 items-center justify-center rounded-lg transition-colors md:flex",
              splitOpen
                ? "bg-accent text-accent-foreground"
                : "text-muted-foreground hover:bg-muted",
            )}
          >
            <PanelRight className="size-4" />
          </button>
        </div>
      </header>
      )}
      <div className="flex flex-1 overflow-hidden">
        <div className="min-w-0 flex-1 overflow-y-auto">
          {mode === "read" ? (
            <div className="mx-auto max-w-[52rem] px-5 py-6 md:px-8 md:py-8">
              <MarkdownView
                content={fulls[note.id]?.contentMd ?? note.contentMd ?? ""}
                className="note-prose-read"
              />
            </div>
          ) : (
            <div className="mx-auto max-w-[52rem] px-5 py-6 md:px-8 md:py-8">
              <EditSurface
                ref={editSurfaceRef}
                note={note}
                title={title}
                onSaved={(updated) => patchLocal(note.id, updated)}
                onStateChange={setSaveState}
                onWordCount={setWordCount}
                zen={zen}
                onExitZen={() => setZen(false)}
              />
            </div>
          )}
        </div>
        {splitOpen && (
          <aside className="hidden w-80 shrink-0 flex-col border-l border-border bg-muted/20 lg:flex xl:w-96">
            <div className="flex h-10 shrink-0 items-center justify-between gap-1 border-b border-border px-3">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground transition-colors hover:text-foreground"
                  >
                    <span className="truncate">
                      {splitNote
                        ? splitNote.title.trim() || "无标题"
                        : "选择参照笔记"}
                    </span>
                    <ChevronDown className="size-3 shrink-0" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="max-h-72 w-56 overflow-y-auto">
                  {splitCandidates.map((c) => (
                    <DropdownMenuItem
                      key={c.id}
                      onClick={() => setSplitId(c.id)}
                      className="gap-1"
                    >
                      <span className="truncate">
                        {c.title.trim() || "无标题"}
                      </span>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
              <button
                type="button"
                onClick={() => setSplitOpen(false)}
                title="关闭分屏"
                className="shrink-0 rounded-md p-1 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
              >
                <PanelRightClose className="size-3.5" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
              {splitNote ? (
                <MarkdownView
                  content={splitFull?.contentMd ?? ""}
                  className="text-[13px]"
                />
              ) : (
                <p className="text-xs leading-relaxed text-muted-foreground">
                  从上方选择一篇本书笔记作为参照（设定、大纲、人物卡…），写作时随时对照。
                </p>
              )}
            </div>
          </aside>
        )}
      </div>
    </div>
  );
}

/**
 * 编辑器表面：BlockNote 实例 + 防抖自动保存（标题+内容同一请求）+ 乐观锁。
 * 仅在编辑模式下挂载（阅读态零开销）。
 */
function EditSurface({
  note,
  title,
  onSaved,
  onStateChange,
  onWordCount,
  zen,
  onExitZen,
  ref,
}: {
  note: NoteFull
  title: string;
  onSaved: (updated: NoteMeta) => void;
  onStateChange: (state: SaveState) => void;
  onWordCount?: (n: number) => void;
  /** 沉浸模式：打字机滚动 + 段落聚焦 */
  zen?: boolean;
  onExitZen?: () => void;
  ref?: React.Ref<{ flushSave: () => void } | null>;
}) {
  const { resolvedTheme } = useTheme();
  const editor = useCreateBlockNote({
    dictionary: zh,
    uploadFile: uploadToBlob,
  });

  const snapshotRef = useRef("");
  const suppressRef = useRef(true);
  /** 加载完成门禁：挂载异步加载完成前禁止保存（防空内容覆盖原笔记） */
  const loadedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const metaTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const savingRef = useRef(false);
  const dirtyRef = useRef(false);
  const noteRef = useRef(note);
  const titleRef = useRef(title);
  const lastSavedRef = useRef(Date.now());
  const [draftBanner, setDraftBanner] = useState<Draft | null>(null);
  const zenRef = useRef(zen);
  zenRef.current = zen;
  /** 段落聚焦的查询域限定在自身实例（页面里有桌面/手机双渲染实例） */
  const rootRef = useRef<HTMLDivElement>(null);

  /** Zen 打字机滚动：当前块保持视线中心 */
  const applyZenFocus = useCallback(() => {
    try {
      const cur = editor.getTextCursorPosition().block.id;
      rootRef.current
        ?.querySelector(`.bn-editor [data-id="${cur}"]`)
        ?.scrollIntoView({ behavior: "auto", block: "center" });
    } catch {}
  }, [editor]);

  // 段落聚焦：Zen 时用 MutationObserver 守护（库会重建块 DOM 并重置 style，
  // 检测到与期望不符即重应用；rAF 节流 + 无变化不写，避免循环）
  useEffect(() => {
    const scope = rootRef.current;
    if (!scope) return;
    if (!zen) {
      scope
        .querySelectorAll<HTMLElement>(".bn-editor [data-id]")
        .forEach((el) => {
          if (el.style.opacity) el.style.opacity = "";
        });
      return;
    }
    const apply = () => {
      try {
        const cur = editor.getTextCursorPosition().block.id;
        scope
          .querySelectorAll<HTMLElement>(".bn-editor [data-id]")
          .forEach((el) => {
            const want =
              el.getAttribute("data-id") === cur ? "" : "0.35";
            if (el.style.opacity !== want) el.style.opacity = want;
          });
      } catch {}
    };
    apply();
    let raf = 0;
    const obs = new MutationObserver(() => {
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        apply();
      });
    });
    obs.observe(scope, {
      subtree: true,
      childList: true,
      attributes: true,
      attributeFilter: ["style", "class", "data-id"],
    });
    return () => {
      obs.disconnect();
      if (raf) cancelAnimationFrame(raf);
      scope
        .querySelectorAll<HTMLElement>(".bn-editor [data-id]")
        .forEach((el) => {
          if (el.style.opacity) el.style.opacity = "";
        });
    };
  }, [zen, editor]);

  const doSaveRef = useRef<() => Promise<void>>(null);

  useEffect(() => {
    titleRef.current = title;
  }, [title]);

  const doSave = useCallback(async () => {
    const current = noteRef.current;
    if (savingRef.current || !loadedRef.current) return;
    const contentMd = await editor.blocksToMarkdownLossy(editor.document);
    const nextTitle = titleRef.current;
    const snapshot = JSON.stringify([nextTitle, contentMd]);
    if (snapshot === snapshotRef.current) return;

    savingRef.current = true;
    onStateChange("saving");
    try {
      const res = await fetch(`/api/notes/${current.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: nextTitle,
          contentMd,
          expectedUpdatedAt: current.updatedAt,
        }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        snapshotRef.current = snapshot;
        dirtyRef.current = false;
        lastSavedRef.current = Date.now();
        onSaved(updated);
        noteRef.current = { ...current, updatedAt: updated.updatedAt };
        onStateChange("saved");
        onWordCount?.(countWords(contentMd));
        writeLastEdit({
          noteId: current.id,
          mode: "edit",
          cursor: editor.getTextCursorPosition().block.id,
        });
        await clearDraft(current.id); // 保存成功，本地草稿兜底使命完成
      } else if (res.status === 409) {
        const { current: serverNote } = (await res.json()) as {
          current: NoteFull;
        };
        onSaved(serverNote);
        suppressRef.current = true;
        const blocks = await editor.tryParseMarkdownToBlocks(
          serverNote.contentMd,
        );
        editor.replaceBlocks(editor.document, blocks);
        snapshotRef.current = JSON.stringify([
          serverNote.title,
          serverNote.contentMd,
        ]);
        noteRef.current = serverNote;
        suppressRef.current = false;
        onStateChange("error");
      } else {
        onStateChange("error");
        timerRef.current = setTimeout(() => void doSaveRef.current?.(), 5000);
      }
    } catch {
      onStateChange("error");
      timerRef.current = setTimeout(() => void doSaveRef.current?.(), 5000);
    } finally {
      savingRef.current = false;
    }
  }, [editor, onSaved, onStateChange, onWordCount]);

  useEffect(() => {
    doSaveRef.current = doSave;
  }, [doSave]);

  // 挂载：检查本地草稿兜底 → 加载内容 → 恢复上次光标
  useEffect(() => {
    let cancelled = false;
    suppressRef.current = true;
    void (async () => {
      const draft = await getDraft(note.id);
      if (cancelled) return;
      const draftNewer =
        !!draft && draft.savedAt > new Date(note.updatedAt).getTime();
      if (draftNewer && draft) {
        setDraftBanner(draft); // 提示用户恢复，不自动覆盖
      }
      const source = draftNewer && draft ? draft.contentMd : note.contentMd;
      const blocks = await editor.tryParseMarkdownToBlocks(source);
      if (cancelled) return;
      editor.replaceBlocks(editor.document, blocks);
      const restoreTitle = draftNewer && draft ? draft.title : note.title;
      snapshotRef.current = JSON.stringify([restoreTitle, source]);
      if (!draftNewer) {
        // 光标恢复到上次编辑位置（失败静默）
        const last = readLastEdit();
        if (last?.noteId === note.id && last.cursor) {
          try {
            editor.setTextCursorPosition(last.cursor, "end");
          } catch {}
        }
      }
      dirtyRef.current = false;
      suppressRef.current = false;
      loadedRef.current = true;
    })();
    return () => {
      cancelled = true;
      loadedRef.current = false; // 切章后重新加载，门禁重新生效
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id]);

  // 卸载：冲刷未保存修改（先写草稿兜底，防冲刷请求失败丢稿）
  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current);
      if (metaTimerRef.current) clearTimeout(metaTimerRef.current);
      if (dirtyRef.current) {
        void (async () => {
          try {
            const contentMd = await editor.blocksToMarkdownLossy(
              editor.document,
            );
            await putDraft({
              noteId: noteRef.current.id,
              title: titleRef.current,
              contentMd,
              savedAt: Date.now(),
            });
          } catch {}
        })();
        void doSaveRef.current?.();
      }
    },
    [],
  );

  /** 字数统计 + IndexedDB 草稿兜底（与保存链路独立，节流） */
  const scheduleMeta = useCallback(() => {
    if (metaTimerRef.current) clearTimeout(metaTimerRef.current);
    metaTimerRef.current = setTimeout(async () => {
      try {
        const contentMd = await editor.blocksToMarkdownLossy(editor.document);
        onWordCount?.(countWords(contentMd));
        await putDraft({
          noteId: noteRef.current.id,
          title: titleRef.current,
          contentMd,
          savedAt: Date.now(),
        });
      } catch {}
    }, META_TICK_MS);
  }, [editor, onWordCount]);

  /** 恢复本地草稿为当前内容并立即保存入库 */
  const applyDraft = useCallback(
    async (draft: Draft) => {
      suppressRef.current = true;
      const blocks = await editor.tryParseMarkdownToBlocks(draft.contentMd);
      editor.replaceBlocks(editor.document, blocks);
      snapshotRef.current = JSON.stringify([draft.title, draft.contentMd]);
      suppressRef.current = false;
      setDraftBanner(null);
      dirtyRef.current = true;
      void doSaveRef.current?.();
    },
    [editor],
  );

  const scheduleSave = useCallback(() => {
    if (suppressRef.current) return;
    dirtyRef.current = true;
    if (zenRef.current) applyZenFocus();
    scheduleMeta();
    if (timerRef.current) clearTimeout(timerRef.current);
    // maxWait：连续打字时防抖被无限重置，超过上限立即强制落库
    if (Date.now() - lastSavedRef.current >= SAVE_MAX_WAIT_MS) {
      void doSaveRef.current?.();
      return;
    }
    timerRef.current = setTimeout(() => void doSaveRef.current?.(), SAVE_DEBOUNCE_MS);
  }, [scheduleMeta, applyZenFocus]);

  // ⌘S 手动保存 + Esc 退出沉浸（IME 组合输入期忽略，避免选词误触）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape" && zenRef.current) {
        e.preventDefault();
        onExitZen?.();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        if (timerRef.current) clearTimeout(timerRef.current);
        void doSaveRef.current?.();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onExitZen]);

  useImperativeHandle(
    ref,
    () => ({
      flushSave: () => {
        if (!loadedRef.current) return;
        if (timerRef.current) clearTimeout(timerRef.current);
        void doSaveRef.current?.();
      },
    }),
    [],
  );

  return (
    <div ref={rootRef} className="flex h-full flex-col">
      {draftBanner && (
        <div className="flex items-center justify-between gap-2 border-b border-border bg-primary/5 px-4 py-2 text-xs">
          <span className="text-muted-foreground">
            发现 {new Date(draftBanner.savedAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })} 的本地草稿（可能未同步到云端）
          </span>
          <span className="flex shrink-0 gap-2">
            <Button
              size="sm"
              variant="outline"
              className="h-6 px-2 text-xs"
              onClick={() => void applyDraft(draftBanner)}
            >
              恢复草稿
            </Button>
            <Button
              size="sm"
              variant="ghost"
              className="h-6 px-2 text-xs"
              onClick={() => {
                void clearDraft(draftBanner.noteId);
                setDraftBanner(null);
              }}
            >
              丢弃
            </Button>
          </span>
        </div>
      )}
      <BlockNoteView
        editor={editor}
        onChange={scheduleSave}
        theme={resolvedTheme === "dark" ? "dark" : "light"}
        className={cn(
          "note-editor min-h-0 flex-1",
          zen && "zen-editor",
        )}
      />
    </div>
  );
}
