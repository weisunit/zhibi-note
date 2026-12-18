"use client";

import { useCallback, useEffect, useImperativeHandle, useRef, useState } from "react";
import { useTheme } from "next-themes";
import { BlockNoteView } from "@blocknote/mantine";
import { useCreateBlockNote } from "@blocknote/react";
import { zh } from "@blocknote/core/locales";
import { Button } from "@/components/ui/button";
import { type NoteFull, type NoteMeta } from "@/components/workspace/notes-provider";
import { readLastEdit, writeLastEdit } from "@/lib/last-edit";
import { countWords } from "@/lib/excerpt";
import { clearDraft, getDraft, type Draft } from "@/lib/draft-store";
import { SYNC } from "@/lib/offline";
import { NoteSaver, needsRecovery, type SaveState } from "@/lib/note-saver";
import { cn } from "@/lib/utils";

export type EditorHandle = { insertLink: (note: NoteMeta) => void; flushSave: () => void; changeTitle: (title: string) => void };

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

/**
 * 编辑器表面：BlockNote 实例 + 防抖自动保存（标题+内容同一请求）+ 乐观锁。
 * 仅在编辑模式下挂载（阅读态零开销）。
 */
export function EditSurface({
  note: initialNote,
  onTitle,
  onLock,
  onSaved,
  onStateChange,
  onWordCount,
  zen,
  onExitZen,
  ref,
}: {
  note: NoteFull;
  onTitle: (value: string) => void;
  onLock: (value: boolean) => void;
  onSaved: (id: string, updated: NoteMeta) => void;
  onStateChange: (state: SaveState) => void;
  onWordCount?: (n: number) => void;
  /** 沉浸模式：打字机滚动 + 段落聚焦 */
  zen?: boolean;
  onExitZen?: () => void;
  ref?: React.Ref<EditorHandle | null>;
}) {
  const [note] = useState(initialNote);
  const { resolvedTheme } = useTheme();
  const editor = useCreateBlockNote({
    dictionary: zh,
    uploadFile: uploadToBlob,
  });

  const saver = useRef<NoteSaver | null>(null);
  const titleRef = useRef(note.title);
  // 只改标题时保留 Markdown 原文，避免不必要的有损转换。
  const originalMd = useRef<string | null>(note.contentMd);
  const [editable, setEditable] = useState(false);
  const [draftBanner, setDraftBanner] = useState<Draft | null>(null);
  const [conflict, setConflict] = useState<NoteFull | null>(null);
  const [busy, setBusy] = useState(false);
  const [loadError, setLoadError] = useState(false);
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

  const lock = useCallback((value: boolean) => {
    onLock(value);
    setEditable(!value);
  }, [onLock]);

  const display = useCallback(async (source: Pick<Draft, "title" | "contentMd">) => {
    const blocks = await editor.tryParseMarkdownToBlocks(source.contentMd);
    editor.replaceBlocks(editor.document, blocks);
    originalMd.current = source.contentMd;
    titleRef.current = source.title;
    onTitle(source.title);
    onWordCount?.(countWords(source.contentMd));
  }, [editor, onTitle, onWordCount]);

  // 每次进入编辑态只初始化一次。来自缓存的保存回执不能重置正在输入的文档。
  useEffect(() => {
    let cancelled = false;
    const queue = new NoteSaver(note, {
      read: async () => ({
        title: titleRef.current,
        contentMd: originalMd.current ?? await editor.blocksToMarkdownLossy(editor.document),
      }),
      state: (state) => { if (!cancelled) onStateChange(state); },
      queued: (local) => onSaved(note.id, local),
      saved: (updated) => {
        onSaved(note.id, updated);
        if (cancelled) return;
        try {
          writeLastEdit({
            noteId: note.id, mode: "edit", cursor: editor.getTextCursorPosition().block.id,
          });
        } catch {}
      },
      conflict: (current) => {
        if (cancelled) return;
        lock(true);
        setConflict(current);
      },
      count: (md) => { if (!cancelled) onWordCount?.(countWords(md)); },
    });
    saver.current = queue;
    const flush = () => { void queue.flush(); };
    const hide = () => { if (document.hidden) flush(); };
    window.addEventListener("online", flush);
    window.addEventListener(SYNC, flush);
    document.addEventListener("visibilitychange", hide);
    void (async () => {
      const draft = await getDraft(note.id).catch(() => null);
      if (cancelled) return;
      await display(note);
      if (cancelled) return;
      onStateChange("idle");
      if (draft?.pending && draft.expectedUpdatedAt === note.updatedAt) {
        await display(draft);
        if (cancelled) return;
        void queue.resume(draft);
        lock(false);
        return;
      }
      if (needsRecovery(draft, note)) {
        setDraftBanner(draft);
        return;
      }
      const last = readLastEdit();
      if (last?.noteId === note.id && last.cursor) {
        try { editor.setTextCursorPosition(last.cursor, "end"); } catch {}
      }
      lock(false);
    })().catch(() => { if (!cancelled) setLoadError(true); });
    return () => {
      cancelled = true;
      window.removeEventListener("online", flush);
      window.removeEventListener(SYNC, flush);
      document.removeEventListener("visibilitychange", hide);
      queue.close();
      saver.current = null;
    };
  }, [note, editor, display, lock, onSaved, onStateChange, onWordCount]);

  async function chooseVersion(local: boolean) {
    const queue = saver.current;
    if (!queue || busy) return;
    setBusy(true);
    try {
      if (draftBanner) {
        // 初始显示云端，明确恢复时直接提交原始 Markdown，避免格式转换或快照去重。
        if (local) {
          await display(draftBanner);
          void queue.restore(draftBanner);
        } else {
          await clearDraft(draftBanner);
        }
        setDraftBanner(null);
      } else if (conflict) {
        if (!local) await display(conflict);
        setConflict(null);
        void queue.resolveConflict(local);
      }
      lock(false);
    } catch {
      onStateChange("error");
    } finally {
      setBusy(false);
    }
  }

  const scheduleSave = useCallback(() => {
    if (!editable) return;
    originalMd.current = null;
    saver.current?.change();
    if (zen) applyZenFocus();
  }, [editable, applyZenFocus, zen]);

  // ⌘S 手动保存 + Esc 退出沉浸（IME 组合输入期忽略，避免选词误触）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if (e.key === "Escape" && zen) {
        e.preventDefault();
        onExitZen?.();
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void saver.current?.flush();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onExitZen, zen]);

  useImperativeHandle(
    ref,
    () => ({
      insertLink: (target) => {
        if (!editable) return;
        editor.focus();
        editor.insertInlineContent([{ type: "link", href: "#note-" + target.id, content: target.title || target.excerpt || "无标题" }, " "]);
      },
      flushSave: () => { void saver.current?.flush(); },
      changeTitle: (title) => {
        titleRef.current = title;
        saver.current?.change();
      },
    }),
    [editor, editable],
  );

  const alternate = draftBanner ?? conflict;
  return (
    <div ref={rootRef} className="flex h-full flex-col">
      {loadError && <p role="alert">正文加载失败，请重新打开笔记。</p>}
      {alternate && (
        <div role="alert" className="space-y-2 border-b border-border bg-primary/5 px-4 py-3 text-sm">
          <p>{conflict
            ? "云端已修改，自动保存已暂停。下方编辑器保留了你的本地内容。"
            : "发现未同步的草稿。下方编辑器显示云端版本。"}</p>
          <details>
            <summary className="cursor-pointer">{conflict ? "查看云端版本" : "查看本地草稿"}</summary>
            <strong>{alternate.title || "无标题"}</strong>
            <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-words">{alternate.contentMd}</pre>
          </details>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" disabled={busy} onClick={() => void chooseVersion(true)}>
              {conflict ? "用本地稿覆盖云端" : "恢复草稿并同步"}
            </Button>
            <Button size="sm" variant="outline" disabled={busy} onClick={() => void chooseVersion(false)}>
              {conflict ? "放弃本地修改，使用云端" : "丢弃草稿"}
            </Button>
          </div>
        </div>
      )}
      <BlockNoteView
        editor={editor}
        editable={editable}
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
