"use client";

import { VersionHistory } from "./version-history";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  ChevronLeft,
  CloudOff,
  ListTree,
  ChevronDown,
  ChevronUp,
  Loader2,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRight,
  Pencil,
  PanelLeftOpen,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { MarkdownView } from "@/components/markdown-view";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNotes, type NoteFull } from "@/components/workspace/notes-provider";
import { readLastEdit, writeLastEdit } from "@/lib/last-edit";
import { countWords } from "@/lib/excerpt";
import { chapterNum, collectSubtreeIds, findBodyFolder, novelRootOf } from "@/lib/novel";
import { type SaveState } from "@/lib/note-saver";
import { cn } from "@/lib/utils";
import { LinkPicker, LinkedMarkdown, Backlinks } from "./linked-notes";
import { EditSurface, type EditorHandle } from "./edit-surface";
import { ShareButton } from "./share-button";
import "@blocknote/core/fonts/inter.css";
import "@blocknote/mantine/style.css";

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
  if (state === "pending") {
    return <span className="text-xs text-muted-foreground">本地已存，待同步</span>;
  }
  if (state === "error") {
    return (
      <span className="flex items-center gap-1.5 text-xs text-destructive">
        <CloudOff className="size-3" />
        保存失败，请先复制原文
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
  }, [isNovelChapter, note.id, note.folderId, folders, notes]);

  const editSurfaceRef = useRef<EditorHandle | null>(null);
  const jumpChapter = useCallback((target: { id: string }) => {
    editSurfaceRef.current?.flushSave();
    select(target.id);
  }, [select]);

  // 分屏对照：右侧只读参照栏（宽屏）
  const [splitOpen, setSplitOpen] = useState(() => {
    try { return localStorage.getItem("vn-split") === "1"; } catch { return false; }
  });
  const [splitId, setSplitId] = useState(() => {
    try { return localStorage.getItem("vn-split-note"); } catch { return null; }
  });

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

  const splitNote = splitCandidates.find((n) => n.id === splitId);
  const referenceId = splitOpen ? splitNote?.id : undefined;
  const splitFull = referenceId ? fulls[referenceId] : undefined;
  useEffect(() => {
    if (referenceId && !splitFull) void loadFull(referenceId).catch(() => null);
  }, [referenceId, splitFull, loadFull]);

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
  // Alt+↑/↓ 翻章（编辑模式 ↑↓ 是光标移动，需 Alt 组合；IME 组合期忽略）
  useEffect(() => {
    if (!isNovelChapter) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing || !e.altKey) return;
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      const nav = chapterNav;
      if (!nav) return;
      e.preventDefault();
      const target = e.key === "ArrowUp" ? nav.newer : nav.older;
      if (target) jumpChapter(target);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [isNovelChapter, chapterNav, jumpChapter]);
  const [title, setTitle] = useState(note.title);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [wordCount, setWordCount] = useState(countWords(note.contentMd));

  const [locked, setLocked] = useState(true);
  // 大纲跳转只查询当前工作区。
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
    if (next === "edit") setLocked(true);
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
            disabled={locked}
            value={title}
            placeholder="无标题"
            onChange={(e) => {
              editSurfaceRef.current?.changeTitle(e.target.value);
              setTitle(e.target.value);
            }}
            className="h-8 min-w-0 border-none bg-transparent px-0 text-base font-semibold tracking-tight shadow-none focus-visible:ring-0 md:text-lg"
          />
        ) : (
          <h1
            className="min-w-0 flex-1 truncate text-base font-semibold tracking-tight md:text-lg"
            title={note.title}
          >
            {note.title.trim() || "无标题"}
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
              const root =
                mode === "read"
                  ? workspaceRef.current?.querySelector(".note-prose-read")
                  : workspaceRef.current?.querySelector(".bn-editor");
              const heads = root?.querySelectorAll("h1, h2, h3");
              heads?.[i]?.scrollIntoView({ behavior: "smooth", block: "start" });
            }}
          />
          {mode === "read" && (
            <VersionHistory note={fulls[note.id] ?? note} onRestore={(restored) => {
              setTitle(restored.title);
              setWordCount(countWords(restored.contentMd));
            }} />
          )}
          {mode === "edit" && <LinkPicker source={note} disabled={locked}
            insert={target => editSurfaceRef.current?.insertLink(target)} />}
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
              <LinkedMarkdown note={note}
                content={fulls[note.id]?.contentMd ?? note.contentMd ?? ""}
                className="note-prose-read"
              />
              <Backlinks id={note.id} />
            </div>
          ) : (
            <div className="mx-auto max-w-[52rem] px-5 py-6 md:px-8 md:py-8">
              <EditSurface
                ref={editSurfaceRef}
                note={fulls[note.id] ?? note}
                onTitle={setTitle}
                onLock={setLocked}
                onSaved={patchLocal}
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
