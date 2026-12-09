"use client";

import dynamic from "next/dynamic";
import { useEffect, useRef, useState } from "react";
import { CloudOff, PanelLeftOpen, Pen, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import {
  useNotes,
  type NoteFull,
  type NoteMeta,
} from "@/components/workspace/notes-provider";
import { novelRootOf } from "@/lib/novel";

// BlockNote 依赖 DOM，仅客户端加载
const BlockNoteWorkspace = dynamic(
  () => import("@/components/workspace/blocknote-workspace"),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full flex-col bg-card">
        <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
          <Skeleton className="h-4 w-40" />
        </header>
        <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-8">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    ),
  },
);

/** 右栏编辑区：空状态 或 编辑工作区（手机布局时带返回回调，侧栏收起时带展开按钮） */
export function EditorPanel({
  onBack,
  onExpandSidebar,
}: {
  onBack?: () => void;
  onExpandSidebar?: () => void;
}) {
  const { notes, selectedId, createNote } = useNotes();
  const note = notes.find((n) => n.id === selectedId) ?? null;


  if (!note) {
    return (
      <div className="flex h-full flex-col bg-card">
        <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-4">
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
          <div className="text-sm text-muted-foreground">未选择笔记</div>
        </header>
        <div className="flex flex-1 items-center justify-center">
          <EmptyState onCreate={() => void createNote()} />
        </div>
      </div>
    );
  }

  return <NoteLoader key={note.id} meta={note} onBack={onBack} onExpandSidebar={onExpandSidebar} />;
}

/**
 * 全文加载器：列表已瘦身不携带正文，选中后按需拉取（GET /api/notes/[id]）。
 * 新建笔记的响应自带全文，直接透传不重复请求。
 */
function NoteLoader({
  meta,
  onBack,
  onExpandSidebar,
}: {
  meta: NoteMeta;
  onBack?: () => void;
  onExpandSidebar?: () => void;
}) {
  const { folders, loadFull } = useNotes();
  const foldersRef = useRef(folders);
  foldersRef.current = folders;

  const [full, setFull] = useState<NoteFull | null>(null);
  const [loadState, setLoadState] = useState<"loading" | "error">("loading");
  const [retryTick, setRetryTick] = useState(0);

  useEffect(() => {
    // 新建/恢复等场景响应已带全文，直接透传
    if (meta.contentMd !== undefined) {
      setFull(meta as NoteFull);
      return;
    }
    let cancelled = false;
    setLoadState("loading");
    void (async () => {
      try {
        const fetched = await loadFull(meta.id);
        if (!fetched) throw new Error("load failed");
        if (!cancelled) setFull(fetched);
      } catch {
        if (!cancelled) setLoadState("error");
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [meta.id, retryTick, loadFull]);

  if (loadState === "error" && !full) {
    return (
      <div className="flex h-full flex-col bg-card">
        <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
          <div className="text-sm text-muted-foreground">加载失败</div>
        </header>
        <div className="flex flex-1 items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <CloudOff className="size-6 text-muted-foreground/60" />
            <Button
              size="sm"
              variant="outline"
              onClick={() => setRetryTick((t) => t + 1)}
            >
              重试
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!full) {
    return (
      <div className="flex h-full flex-col bg-card">
        <header className="flex h-12 shrink-0 items-center border-b border-border px-4">
          <Skeleton className="h-4 w-40" />
        </header>
        <div className="mx-auto w-full max-w-3xl space-y-4 px-6 py-8">
          <Skeleton className="h-6 w-2/3" />
          <Skeleton className="h-4 w-full" />
          <Skeleton className="h-4 w-5/6" />
          <Skeleton className="h-4 w-3/4" />
        </div>
      </div>
    );
  }

  return (
    <BlockNoteWorkspace
      key={full.id}
      note={full}
      onBack={onBack}
      onExpandSidebar={onExpandSidebar}
      isNovelChapter={
        !!novelRootOf({ folderId: full.folderId }, foldersRef.current)
      }
    />
  );
}

function EmptyState({ onCreate }: { onCreate: () => void }) {
  return (
    <div className="flex flex-col items-center gap-4 text-center">
      <div className="relative">
        <div className="flex size-16 items-center justify-center rounded-2xl bg-muted">
          <Pen className="size-8 text-muted-foreground/60" strokeWidth={1.25} />
        </div>
        <div className="absolute -bottom-1 -right-1 flex size-6 items-center justify-center rounded-full bg-primary text-primary-foreground shadow-soft">
          <PenLine className="size-3" strokeWidth={2} />
        </div>
      </div>
      <div className="space-y-1">
        <p className="text-sm font-medium">墨水与纸，从这里开始</p>
        <p className="max-w-52 text-xs leading-relaxed text-muted-foreground">
          从左侧选择一篇笔记，或新建一篇开始书写
        </p>
      </div>
      <Button size="sm" variant="outline" className="mt-1" onClick={onCreate}>
        新建笔记
      </Button>
    </div>
  );
}
