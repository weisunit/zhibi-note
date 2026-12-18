"use client";

import { Download, MoreHorizontal, Trash2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNotes, type NoteMeta } from "@/components/workspace/notes-provider";
import { downloadNote } from "@/lib/export";
import { cn } from "@/lib/utils";

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  return new Date(iso).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
}

/** 小说章节条目：打开 + 导出 .md / .txt + 删除 */
export function NovelNoteItem({ note }: { note: NoteMeta }) {
  const { selectedId, select, deleteNote } = useNotes();
  const active = selectedId === note.id;
  const title = note.title.trim() || "无标题";

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => select(note.id)}
      onKeyDown={(e) => e.key === "Enter" && select(note.id)}
      className={cn(
        "group relative flex w-full cursor-pointer items-center justify-between gap-1 rounded-lg text-left transition-colors",
        "pl-10 pr-1.5 py-2",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "hover:bg-muted/70",
      )}
    >
      {active && (
        <span className="absolute inset-y-1.5 left-1.5 w-0.5 rounded-full bg-primary" />
      )}
      <span className="truncate text-[13px] font-medium">{title}</span>
      <span className="shrink-0 text-[11px] text-muted-foreground/70 group-hover:hidden">
        {formatRelative(note.updatedAt)}
      </span>
      <div className="ml-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="更多操作"
              onClick={(e) => e.stopPropagation()}
              className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-40">
            <DropdownMenuItem onClick={() => void downloadNote(note)}>
              <Download className="mr-2 size-3.5" />
              导出 .md
            </DropdownMenuItem>
            <DropdownMenuItem onClick={() => void exportTxt(note)}>
              <Download className="mr-2 size-3.5" />
              导出 .txt
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              className="text-destructive focus:text-destructive"
              onClick={() => void deleteNote(note.id)}
            >
              <Trash2 className="mr-2 size-3.5" />
              移入回收站
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <button
          type="button"
          title="移入回收站"
          onClick={(e) => {
            e.stopPropagation();
            void deleteNote(note.id);
          }}
          className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
        >
          <Trash2 className="size-3.5" />
        </button>
      </div>
    </div>
  );
}

/** 单章导出 txt：按需拉全文 → mdToTxt → 下载 */
async function exportTxt(note: NoteMeta) {
  const { mdToTxt } = await import("@/lib/md-to-txt");
  let contentMd = note.contentMd;
  if (contentMd === undefined) {
    const res = await fetch(`/api/notes/${note.id}`);
    if (!res.ok) return;
    const { note: full } = (await res.json()) as { note: NoteMeta };
    contentMd = full.contentMd ?? "";
  }
  const txt = mdToTxt(contentMd);
  const name = (note.title.trim() || "无标题").replace(/[\\/:*?"<>|\n]/g, "-");
  const blob = new Blob([txt], { type: "text/plain;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = `${name}.txt`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
