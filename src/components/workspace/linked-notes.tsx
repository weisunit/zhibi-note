"use client";

import { useState } from "react";
import { ArrowUpLeft, Link2, Search } from "lucide-react";
import { MarkdownView } from "@/components/markdown-view";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { stableId, WIKI } from "@/lib/note-links";
import { MEMO_KIND, novelRootOf } from "@/lib/novel";
import { useNotes, type NoteMeta } from "./notes-provider";

function useJump() {
  const { folders, select, setView } = useNotes();
  return (target: NoteMeta) => {
    const memo = folders.some(f => f.id === target.folderId && f.kind === MEMO_KIND);
    setView(memo ? "memos" : novelRootOf(target, folders) ? "novels" : "notes");
    select(target.id);
  };
}

function Targets({ items, choose }: { items: NoteMeta[]; choose: (n: NoteMeta) => void }) {
  const { folders } = useNotes();
  const paths = new Map(folders.map(f => [f.id, f]));
  function path(n: NoteMeta) {
    const names = [];
    let folder = n.folderId ? paths.get(n.folderId) : null;
    while (folder && names.length <= folders.length) {
      names.unshift(folder.name);
      folder = folder.parentId ? paths.get(folder.parentId) : null;
    }
    return names.join(" / ") || "笔记";
  }
  return (
    <div className="max-h-64 overflow-y-auto">
      {items.map(n => (
        <button type="button" key={n.id} onClick={() => choose(n)}
          className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left hover:bg-muted">
          <ArrowUpLeft className="size-4 shrink-0 text-muted-foreground" />
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm">{n.title || n.excerpt || "无标题"}</span>
            <span className="block truncate text-xs text-muted-foreground">{path(n)} · {n.excerpt || "空白笔记"}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function LinkPicker({ source, insert, disabled }: {
  source: NoteMeta; insert: (note: NoteMeta) => void; disabled: boolean;
}) {
  const { notes } = useNotes();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const items = open ? notes.filter(n => n.id !== source.id && (n.title || n.excerpt).toLowerCase().includes(q)) : [];
  return (
    <Dialog open={open} onOpenChange={value => { setOpen(value); setQuery(""); }}>
      <DialogTrigger asChild>
        <button type="button" disabled={disabled} title="插入笔记链接" aria-label="插入笔记链接"
          className="rounded-lg p-1.5 text-muted-foreground hover:bg-muted disabled:opacity-40"><Link2 className="size-4" /></button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>插入笔记链接</DialogTitle>
          <DialogDescription>选择的链接在改名后依然有效。也可以在正文中输入 [[标题]] 或 [[标题|别名]]。</DialogDescription>
        </DialogHeader>
        <div className="relative">
          <Search className="absolute top-2.5 left-3 size-4 text-muted-foreground" />
          <Input value={query} onChange={e => setQuery(e.target.value)} placeholder="搜索笔记、章节或人物" className="pl-9" />
        </div>
        {!items.length && <p className="text-sm text-muted-foreground">没有匹配的笔记</p>}
        <Targets items={items} choose={item => {
          setOpen(false);
          setQuery("");
          requestAnimationFrame(() => insert(item));
        }} />
      </DialogContent>
    </Dialog>
  );
}

export function Backlinks({ id }: { id: string }) {
  const { links } = useNotes();
  const jump = useJump();
  const items = links.incoming.get(id);
  if (!items?.length) return null;
  return (
    <div className="mt-8 space-y-1 border-t pt-4">
      <h3 className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
        <Link2 className="size-3.5" />引用此文 · {items.length}
      </h3>
      <Targets items={items} choose={jump} />
    </div>
  );
}

export function LinkedMarkdown({ note, content, className, tagClick }: {
  note: NoteMeta; content: string; className?: string; tagClick?: (tag: string) => void;
}) {
  const { links, createNote } = useNotes();
  const jump = useJump();
  const [choice, setChoice] = useState<{ title: string; items: NoteMeta[] }>();
  const [failed, setFailed] = useState(false);
  const [busy, setBusy] = useState(false);
  return (
    <>
      <MarkdownView content={content} className={className} wiki tags={!!tagClick} allowRaw={!!tagClick} components={{
        a: ({ href = "", children, title }) => {
          if (tagClick && href.startsWith("#vn-tag/")) {
            let tag;
            try { tag = decodeURIComponent(href.slice(8)); } catch { return children; }
            return <button className="text-primary hover:underline" onClick={() => tagClick(tag)}>{children}</button>;
          }
          const id = stableId(href);
          if (!id && !href.startsWith(WIKI)) return <a href={href} title={title} target="_blank" rel="noreferrer">{children}</a>;
          let name = "";
          try { if (!id) name = decodeURIComponent(href.slice(WIKI.length)); } catch { return children; }
          const items = links.resolve(id ? { id } : { title: name }, note);
          const resolved = items.length === 1;
          return <button type="button" title={resolved ? items[0].title : items.length ? "存在同名笔记" : "目标不存在"}
            className={resolved ? "text-primary underline underline-offset-4" : "text-muted-foreground underline decoration-dashed underline-offset-4"}
            onClick={() => {
              if (resolved) jump(items[0]);
              else { setFailed(false); setChoice({ title: name, items }); }
            }}>{children}</button>;
        },
      }} />
      {choice && (
        <Dialog open onOpenChange={() => setChoice(undefined)}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>{choice.items.length ? "选择同名笔记" : "未找到链接目标"}</DialogTitle>
              <DialogDescription>{choice.title || "笔记可能已移入回收站，请先检查回收站。"}</DialogDescription>
            </DialogHeader>
            {choice.items.length ? <Targets items={choice.items} choose={n => { setChoice(undefined); jump(n); }} /> :
              choice.title && <Button disabled={busy} onClick={async () => {
                setBusy(true);
                try {
                  if (!await createNote(null, choice.title)) setFailed(true);
                  else setChoice(undefined);
                } catch { setFailed(true); } finally { setBusy(false); }
              }}>新建同名笔记</Button>}
            {failed && <p role="alert">创建失败，请重试。</p>}
          </DialogContent>
        </Dialog>
      )}
    </>
  );
}
