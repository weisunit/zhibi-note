"use client";

import { useMemo, useState } from "react";
import {
  ChevronRight,
  Download,
  FilePlus,
  Folder,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  Pencil,
  Trash2,
  Upload,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNotes, type FolderMeta, type NoteMeta } from "@/components/workspace/notes-provider";
import { cn } from "@/lib/utils";

/** 文件夹行：折叠 + 新建/上传/重命名/删除菜单 */
export function FolderRow({
  folder,
  depth,
  collapsed,
  onToggle,
  onRename,
  onDelete,
  onCreateNote,
  onUpload,
  onExportZip,
  onCreateSubfolder,
  createNoteLabel,
  children,
}: {
  folder: FolderMeta;
  depth: number;
  collapsed: boolean;
  onToggle: () => void;
  onRename: () => void;
  onDelete: () => void;
  onCreateNote: () => void;
  onUpload: () => void;
  onExportZip: () => void;
  /** 提供时菜单出现「新建子文件夹」 */
  onCreateSubfolder?: () => void;
  /** 菜单里新建笔记项的文案（小说正文显示为「写新章节」） */
  createNoteLabel?: string;
  children: React.ReactNode;
}) {
  const { notes } = useNotes();
  const count = useMemo(
    () => countDescendantNotes(notes, folder),
    [notes, folder],
  );

  return (
    <div>
      <div
        role="button"
        tabIndex={0}
        onClick={onToggle}
        onKeyDown={(e) => e.key === "Enter" && onToggle()}
        className="group flex w-full cursor-pointer items-center gap-1 rounded-lg py-2 pr-1.5 text-left transition-colors hover:bg-muted/70"
        style={{ paddingLeft: 12 + depth * 16 }}
      >
        <ChevronRight
          className={cn(
            "size-3.5 shrink-0 text-muted-foreground transition-transform",
            !collapsed && "rotate-90",
          )}
        />
        {collapsed ? (
          <Folder className="size-4 shrink-0 text-primary/70" />
        ) : (
          <FolderOpen className="size-4 shrink-0 text-primary/70" />
        )}
        <span className="truncate text-sm font-medium">{folder.name}</span>
        {count > 0 && (
          <span className="text-[11px] text-muted-foreground/60">{count}</span>
        )}
        <div className="ml-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                title="文件夹操作"
                onClick={(e) => e.stopPropagation()}
                className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-40">
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onCreateNote();
                }}
              >
                <FilePlus className="mr-2 size-3.5" />
                {createNoteLabel ?? "新建笔记"}
              </DropdownMenuItem>
              {onCreateSubfolder && (
                <DropdownMenuItem
                  onClick={(e) => {
                    e.stopPropagation();
                    onCreateSubfolder();
                  }}
                >
                  <FolderPlus className="mr-2 size-3.5" />
                  新建子文件夹
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onUpload();
                }}
              >
                <Upload className="mr-2 size-3.5" />
                上传 Markdown
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onExportZip();
                }}
              >
                <Download className="mr-2 size-3.5" />
                导出压缩包
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={(e) => {
                  e.stopPropagation();
                  onRename();
                }}
              >
                <Pencil className="mr-2 size-3.5" />
                重命名
              </DropdownMenuItem>
              <DropdownMenuItem
                className="text-destructive focus:text-destructive"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <Trash2 className="mr-2 size-3.5" />
                删除文件夹
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
      {!collapsed && <div>{children}</div>}
    </div>
  );
}

/** 文件夹直属笔记数（子文件夹在渲染树中各自统计） */
function countDescendantNotes(notes: NoteMeta[], folder: FolderMeta): number {
  return notes.filter((n) => n.folderId === folder.id).length;
}

/** 新建/重命名文件夹对话框（条件挂载，name 状态随挂载重置） */
export function FolderDialog({
  initialName,
  title,
  onSubmit,
  onClose,
}: {
  initialName?: string;
  title: string;
  onSubmit: (name: string) => Promise<boolean>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName ?? "");
  const [busy, setBusy] = useState(false);
  const open = true;

  // 提交统一走 submit()：busy 门禁防 Enter 连按与按钮双触发重复创建（P2-24）
  const submit = () => {
    if (busy || !name.trim()) return;
    setBusy(true);
    void onSubmit(name.trim()).then((ok) => {
      setBusy(false);
      if (ok) onClose();
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onClose}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <Input
          value={name}
          autoFocus
          placeholder="文件夹名称"
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && name.trim()) submit();
          }}
        />
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            disabled={!name.trim() || busy}
            onClick={(e) => {
              e.preventDefault();
              submit();
            }}
          >
            确定
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
