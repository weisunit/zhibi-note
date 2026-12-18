"use client";

import { useEffect, useMemo, useState } from "react";
import { FileText, Loader2, Search } from "lucide-react";
import {
  CommandDialog,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@/components/ui/command";
import { useNotes } from "@/components/workspace/notes-provider";
import { MEMO_KIND, collectSubtreeIds, novelRootOf } from "@/lib/novel";

type SearchResult = {
  id: string;
  folderId: string | null;
  title: string;
  excerpt: string;
  updatedAt: string;
};

/**
 * Cmd/Ctrl+K 全局快速跳转：
 * 空输入显示最近笔记；有输入时 300ms 防抖调服务端全文搜索（列表已瘦身不带全文）。
 */
export function CommandBar() {
  const { notes, folders, select, setView } = useNotes();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchResult[] | null>(null);
  const q = query.trim();
  const searching = !!q && results === null;

  // Cmd/Ctrl+K 开关；Esc 关闭
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      // IME 组合输入期（拼音候选）忽略，避免选词误触发
      if (e.isComposing) return;
      if (e.key === "k" && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, []);

  // 取消过时的请求，清空输入后不会再显示旧结果。
  useEffect(() => {
    if (!q || !open) return;
    const controller = new AbortController();
    const { signal } = controller;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q)}`, { signal });
        const data = (await res.json()) as { results?: SearchResult[] };
        if (!signal.aborted) setResults(data.results ?? []);
      } catch {
        if (!signal.aborted) setResults([]);
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [q, open]);

  const matched = useMemo<SearchResult[]>(() => {
    if (!open) return [];
    if (q) return results ?? [];
    return [...notes]
      .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
      .slice(0, 12);
  }, [open, q, results, notes]);

  function jump(id: string) {
    setOpen(false);
    setQuery("");
    setResults(null);
    // 跳转归属：小说章节→小说视图，日记→日记视图，普通笔记→笔记视图
    const note = notes.find((n) => n.id === id);
    const memoRoot = folders.find((f) => f.kind === MEMO_KIND);
    const inMemo = !!(
      memoRoot &&
      note?.folderId &&
      collectSubtreeIds(folders, memoRoot.id).has(note.folderId)
    );
    setView(
      note && novelRootOf({ folderId: note.folderId }, folders)
        ? "novels"
        : inMemo
          ? "memos"
          : "notes",
    );
    select(id);
  }

  return (
    <CommandDialog
      open={open}
      shouldFilter={false}
      onOpenChange={setOpen}
      className="md:min-w-[32rem]"
    >
      <CommandInput placeholder="搜索笔记…" value={query} onValueChange={(value) => {
        if (value.trim() !== q) setResults(null);
        setQuery(value);
      }} />
      <CommandList>
        {searching && matched.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            搜索中…
          </div>
        ) : (
          <>
            <CommandEmpty>没有匹配的笔记</CommandEmpty>
            <CommandGroup heading="笔记">
              {matched.map((n) => {
                const root = novelRootOf({ folderId: n.folderId }, folders);
                const memoRoot = folders.find((f) => f.kind === MEMO_KIND);
                const inMemo = !!(
                  memoRoot &&
                  n.folderId &&
                  collectSubtreeIds(folders, memoRoot.id).has(n.folderId)
                );
                return (
                  <CommandItem
                    key={n.id}
                    value={n.id}
                    onSelect={() => jump(n.id)}
                    className="gap-2"
                  >
                    <FileText className="size-4 shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      {inMemo ? "日记 · " : root ? `《${root.name}》` : ""}
                      {n.title.trim() || "无标题"}
                    </span>
                    <span className="ml-auto truncate text-xs text-muted-foreground">
                      {n.excerpt.slice(0, 30)}
                    </span>
                  </CommandItem>
                );
              })}
            </CommandGroup>
          </>
        )}
      </CommandList>
      <div className="flex items-center gap-1.5 border-t border-border px-3 py-2 text-[11px] text-muted-foreground">
        <Search className="size-3" />
        {query.trim() ? "全文搜索（服务端）" : "显示最近笔记；输入关键词全文搜索"}
      </div>
    </CommandDialog>
  );
}
