"use client";

import { useMemo } from "react";
import { Download, FolderInput, MoreHorizontal, Trash2 } from "lucide-react";
import { downloadNote } from "@/lib/export";
import { NOVEL_KIND, collectSubtreeIds } from "@/lib/novel";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNotes, type FolderMeta, type NoteMeta } from "@/components/workspace/notes-provider";
import { cn } from "@/lib/utils";
import { formatRelative } from "@/lib/date";

/** 文件夹路径映射：id → "父 / 子" 显示名（用于移动菜单） */
function folderPaths(folders: FolderMeta[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const paths = new Map<string, string>();
  const walk = (f: FolderMeta): string => {
    if (paths.has(f.id)) return paths.get(f.id)!;
    const parent = f.parentId ? byId.get(f.parentId) : null;
    const p = parent ? `${walk(parent)} / ${f.name}` : f.name;
    paths.set(f.id, p);
    return p;
  };
  folders.forEach(walk);
  return paths;
}

/** 移动笔记到文件夹的子菜单（列出非小说的文件夹 + 移出） */
function MoveSubmenu({ note }: { note: NoteMeta }) {
  const { folders, moveNote } = useNotes();
  const paths = useMemo(() => folderPaths(folders), [folders]);
  // 移动目标排除小说子树（笔记与小说模块隔离）
  const movable = useMemo(() => {
    const ids = new Set<string>();
    folders
      .filter((f) => f.kind === NOVEL_KIND)
      .forEach((r) =>
        collectSubtreeIds(folders, r.id).forEach((id) => ids.add(id)),
      );
    return folders.filter((f) => !ids.has(f.id));
  }, [folders]);

  return (
    <DropdownMenuSub>
      <DropdownMenuSubTrigger>
        <FolderInput className="mr-2 size-3.5" />
        移动到…
      </DropdownMenuSubTrigger>
      <DropdownMenuSubContent className="max-h-64 overflow-y-auto">
        {folders.length === 0 && (
          <div className="px-2 py-1.5 text-xs text-muted-foreground">
            还没有文件夹
          </div>
        )}
        {movable.map((f) => (
          <DropdownMenuItem
            key={f.id}
            disabled={note.folderId === f.id}
            onClick={() => void moveNote(note.id, f.id)}
          >
            {paths.get(f.id)}
          </DropdownMenuItem>
        ))}
        {movable.length > 0 && <DropdownMenuSeparator />}
        <DropdownMenuItem
          disabled={!note.folderId}
          onClick={() => void moveNote(note.id, null)}
        >
          移到根目录（移出文件夹）
        </DropdownMenuItem>
      </DropdownMenuSubContent>
    </DropdownMenuSub>
  );
}

/** 正常模式笔记条目 */
export function NoteItem({
  note,
  indented,
}: {
  note: NoteMeta;
  indented?: boolean;
}) {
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
        "group relative flex w-full cursor-pointer items-start justify-between gap-1 rounded-lg text-left transition-colors",
        indented ? "pl-6 pr-1.5" : "px-3",
        "py-2.5",
        active
          ? "bg-sidebar-accent text-sidebar-accent-foreground"
          : "hover:bg-muted/70",
      )}
    >
      {active && (
        <span className="absolute inset-y-2 left-0 w-0.5 rounded-full bg-primary" />
      )}
      <div className="min-w-0 flex-1">
        <div className="flex items-baseline justify-between gap-2">
          <span className="truncate text-sm font-medium">{title}</span>
          <span className="shrink-0 text-[11px] text-muted-foreground/70 group-hover:hidden">
            {formatRelative(note.updatedAt)}
          </span>
        </div>
        <div className="truncate text-xs text-muted-foreground group-hover:hidden">
          {note.excerpt || "空白笔记"}
        </div>
      </div>
      {/* 常驻占位 + 透明度切换：菜单打开（trigger data-state=open）时锚点不会消失 */}
      <div className="flex shrink-0 items-center gap-0.5 pt-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              title="更多操作"
              className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
            >
              <MoreHorizontal className="size-3.5" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-44">
            <MoveSubmenu note={note} />
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => downloadNote(note)}>
              <Download className="mr-2 size-3.5" />
              导出 .md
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
