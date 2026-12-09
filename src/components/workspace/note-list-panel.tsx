"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Download,
  FilePlus,
  Folder,
  FolderInput,
  FolderOpen,
  FolderPlus,
  MoreHorizontal,
  PanelLeftClose,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  SearchX,
  StickyNote,
  Trash,
  Trash2,
  Upload,
} from "lucide-react";
import {
  downloadFolderZip,
  downloadNote,
} from "@/lib/export";
import { MEMO_KIND, NOVEL_KIND, collectSubtreeIds } from "@/lib/novel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Skeleton } from "@/components/ui/skeleton";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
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
import {
  useNotes,
  type FolderMeta,
  type NoteMeta,
} from "@/components/workspace/notes-provider";
import { cn } from "@/lib/utils";

// 记录「已展开」的文件夹：默认全折叠，用户展开过的记入 localStorage
const EXPANDED_KEY = "vn-folders-expanded";

function formatRelative(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const min = Math.floor(diff / 60000);
  if (min < 1) return "刚刚";
  if (min < 60) return `${min} 分钟前`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} 小时前`;
  const day = Math.floor(hr / 24);
  if (day < 7) return `${day} 天前`;
  return new Date(iso).toLocaleDateString("zh-CN", {
    month: "short",
    day: "numeric",
  });
}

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
function NoteItem({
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
function FolderDialog({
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

/** 中栏：搜索 + 新建 + 树形列表（文件夹/笔记/回收站三种内容） */
export function NoteListPanel({ onCollapse }: { onCollapse?: () => void }) {
  const {
    view,
    setView,
    notes,
    trash,
    trashedFolders,
    folders,
    loading,
    createNote,
    emptyTrash,
    addFolder,
    renameFolder,
    removeFolder,
    importFiles,
  } = useNotes();
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [confirmingEmpty, setConfirmingEmpty] = useState(false);
  const [deletingFolder, setDeletingFolder] = useState<FolderMeta | null>(null);
  const [renamingFolder, setRenamingFolder] = useState<FolderMeta | null>(null);
  const [creatingFolder, setCreatingFolder] = useState(false);
  const uploadInputRef = useRef<HTMLInputElement>(null);
  const uploadTargetRef = useRef<string | null>(null);

  const triggerUpload = (folderId: string | null) => {
    uploadTargetRef.current = folderId;
    uploadInputRef.current?.click();
  };

  const handleUploadChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (files && files.length) {
      await importFiles(files, uploadTargetRef.current);
    }
    // 允许重复选择同一文件
    e.target.value = "";
  };

  // 恢复展开状态（默认全折叠）
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = localStorage.getItem(EXPANDED_KEY);
        if (saved && !cancelled) {
          setExpanded(new Set(JSON.parse(saved) as string[]));
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const toggleExpand = (id: string) => {
    setExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  /** 新建文件夹后自动展开它 */
  const revealFolder = (id: string) => {
    setExpanded((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      try {
        localStorage.setItem(EXPANDED_KEY, JSON.stringify([...next]));
      } catch {}
      return next;
    });
  };

  const list = view === "notes" ? notes : trash;
  // 笔记视图与小说/日记模块隔离：排除小说根与日记容器及其全部子孙
  const novelSubtreeIds = useMemo(() => {
    const ids = new Set<string>();
    folders
      .filter((f) => f.kind === NOVEL_KIND || f.kind === MEMO_KIND)
      .forEach((r) =>
        collectSubtreeIds(folders, r.id).forEach((id) => ids.add(id)),
      );
    return ids;
  }, [folders]);
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    // 本地过滤基于标题 + 前 200 字摘要；全文搜索走 ⌘K（服务端 /api/search）
    // 回收站视图不过滤小说（删除的东西都应在回收站可见）；笔记视图隔离小说
    return list.filter(
      (n) =>
        (view === "trash" ||
          !n.folderId ||
          !novelSubtreeIds.has(n.folderId)) &&
        (n.title.toLowerCase().includes(q) ||
          n.excerpt.toLowerCase().includes(q)),
    );
  }, [list, query, view, novelSubtreeIds]);

  /** 回收站三区归属（使用者视角：书/文件夹、日记、笔记各归其位）：
   * 软删文件夹按顶层根组块（书块内联其下被删章节）；folderId 落在活跃日记
   * 容器子树的是日记；其余为普通笔记。 */
  const trashGroups = useMemo(() => {
    const memoRoot = folders.find((f) => f.kind === MEMO_KIND) ?? null;
    const memoSubtree = memoRoot
      ? collectSubtreeIds(folders, memoRoot.id)
      : new Set<string>();

    const trashedIds = new Set(trashedFolders.map((f) => f.id));
    const roots = trashedFolders
      .filter((f) => !f.parentId || !trashedIds.has(f.parentId))
      .sort(
        (a, b) =>
          new Date(b.deletedAt ?? 0).getTime() -
          new Date(a.deletedAt ?? 0).getTime(),
      );
    // 子树必须用「活跃 ∪ 软删」合集：软删的文件夹已从活跃列表移除，
    // 只查 folders 会让书块的子树只剩它自己，章节全部错认成普通笔记
    const allFolders = [...folders, ...trashedFolders];
    const blocks = roots.map((root) => {
      const ids = collectSubtreeIds(allFolders, root.id);
      return {
        root,
        notesIn: trash.filter((n) => n.folderId && ids.has(n.folderId)),
      };
    });
    const blockIds = new Set<string>();
    blocks.forEach((b) => {
      collectSubtreeIds(allFolders, b.root.id).forEach((id) =>
        blockIds.add(id),
      );
    });

    const diaries = trash.filter(
      (n) => n.folderId && memoSubtree.has(n.folderId),
    );
    const diaryIds = new Set(diaries.map((n) => n.id));
    const plain = trash.filter(
      (n) =>
        !diaryIds.has(n.id) &&
        !(n.folderId && blockIds.has(n.folderId)),
    );
    return { blocks, diaries, plain };
  }, [trash, trashedFolders, folders]);

  // 树：根文件夹 + 各文件夹直属笔记 + 根级笔记
  const childrenOf = useMemo(() => {
    const map = new Map<string | null, FolderMeta[]>();
    folders.forEach((f) => {
      const arr = map.get(f.parentId) ?? [];
      arr.push(f);
      map.set(f.parentId, arr);
    });
    return map;
  }, [folders]);

  const notesIn = useMemo(() => {
    const map = new Map<string | null, NoteMeta[]>();
    notes.forEach((n) => {
      const arr = map.get(n.folderId) ?? [];
      arr.push(n);
      map.set(n.folderId, arr);
    });
    return map;
  }, [notes]);

  const renderFolder = (folder: FolderMeta, depth: number): React.ReactNode => {
    const isCollapsed = !expanded.has(folder.id);
    const subFolders = childrenOf.get(folder.id) ?? [];
    const subNotes = notesIn.get(folder.id) ?? [];
    return (
      <FolderRow
        key={folder.id}
        folder={folder}
        depth={depth}
        collapsed={isCollapsed}
        onToggle={() => toggleExpand(folder.id)}
        onRename={() => setRenamingFolder(folder)}
        onDelete={() => setDeletingFolder(folder)}
        onCreateNote={() => void createNote(folder.id)}
        onUpload={() => triggerUpload(folder.id)}
        onExportZip={() => void downloadFolderZip(folder, notes, folders)}
      >
        {subFolders.map((f) => renderFolder(f, depth + 1))}
        {subNotes.map((n) => (
          <NoteItem key={n.id} note={n} indented />
        ))}
      </FolderRow>
    );
  };

  const rootFolders = (childrenOf.get(null) ?? []).filter(
    (f) => !novelSubtreeIds.has(f.id),
  );
  const rootNotes = (notesIn.get(null) ?? []).filter(
    (n) => !n.folderId || !novelSubtreeIds.has(n.folderId),
  );

  const isEmpty =
    !loading &&
    !filtered &&
    (view === "trash"
      ? trash.length === 0
      : notes.length === 0 && folders.length === 0);

  return (
    <div className="flex h-full flex-col bg-background">
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        {view === "notes" ? (
          <>
            <div className="relative flex-1">
              <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
              <Input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="搜索笔记"
                className="h-8 border-none bg-muted pl-8 text-sm shadow-none focus-visible:ring-1"
              />
            </div>
            {onCollapse && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 shrink-0 rounded-lg text-muted-foreground"
                title="收起侧栏 (⌘\\)"
                onClick={onCollapse}
              >
                <PanelLeftClose className="size-4" />
              </Button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  size="icon"
                  className="size-8 shrink-0 rounded-lg"
                  title="新建"
                >
                  <Plus className="size-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-40">
                <DropdownMenuItem onClick={() => void createNote()}>
                  <FilePlus className="mr-2 size-3.5" />
                  新建笔记
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => setCreatingFolder(true)}>
                  <FolderPlus className="mr-2 size-3.5" />
                  新建文件夹
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={() => triggerUpload(null)}>
                  <Upload className="mr-2 size-3.5" />
                  上传 Markdown
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        ) : (
          <>
            <div className="flex flex-1 items-center gap-2 px-1">
              <Trash className="size-4 text-muted-foreground" />
              <span className="text-sm font-medium">
                回收站
                {trash.length > 0 && (
                  <span className="ml-1.5 text-xs text-muted-foreground">
                    {trash.length} 篇
                  </span>
                )}
              </span>
            </div>
            {onCollapse && (
              <Button
                size="icon"
                variant="ghost"
                className="size-8 shrink-0 rounded-lg text-muted-foreground"
                title="收起侧栏 (⌘\\)"
                onClick={onCollapse}
              >
                <PanelLeftClose className="size-4" />
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              className="h-8 shrink-0 text-xs text-muted-foreground hover:text-destructive"
              disabled={trash.length === 0}
              onClick={() => setConfirmingEmpty(true)}
            >
              清空
            </Button>
          </>
        )}
      </div>
      <Separator />
      {/* 隐藏的 Markdown 上传入口（文件夹菜单 / 根级菜单触发） */}
      <input
        ref={uploadInputRef}
        type="file"
        accept=".md,.markdown"
        multiple
        className="hidden"
        onChange={(e) => void handleUploadChange(e)}
      />
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-0.5 p-2">
          {loading &&
            Array.from({ length: 6 }).map((_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}

          {filtered && (
            <>
              {filtered.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-muted-foreground">
                  <SearchX className="size-5 text-muted-foreground/50" />
                  <p className="text-xs">没有匹配「{query}」的笔记</p>
                </div>
              ) : (
                filtered.map((n) => <NoteItem key={n.id} note={n} />)
              )}
            </>
          )}

          {!filtered && view === "notes" && (
            <>
              {rootFolders.map((f) => renderFolder(f, 0))}
              {rootFolders.length > 0 && rootNotes.length > 0 && (
                <div className="mx-2 my-1 border-t border-border/60" />
              )}
              {rootNotes.map((n) => (
                <NoteItem key={n.id} note={n} />
              ))}
              {isEmpty && (
                <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-muted-foreground">
                  <p className="text-xs leading-relaxed">
                    还没有笔记
                    <br />
                    点右上角 + 新建笔记或文件夹
                  </p>
                </div>
              )}
            </>
          )}

          {!filtered && view === "trash" && (
            <>
              {trash.length === 0 && trashedFolders.length === 0 ? (
                <p className="px-3 py-12 text-center text-xs text-muted-foreground">
                  回收站是空的
                </p>
              ) : (
                <>
                  {trashGroups.blocks.length > 0 && (
                    <>
                      <p className="px-3 pt-1 pb-1 text-[11px] font-medium text-muted-foreground/70">
                        书籍 / 文件夹
                      </p>
                      {trashGroups.blocks.map((b) => (
                        <TrashFolderBlock
                          key={b.root.id}
                          root={b.root}
                          notesIn={b.notesIn}
                        />
                      ))}
                    </>
                  )}
                  {trashGroups.diaries.length > 0 && (
                    <>
                      <div
                        className={
                          trashGroups.blocks.length > 0
                            ? "mx-2 my-1 border-t border-border/60"
                            : ""
                        }
                      />
                      <p className="px-3 pt-1 pb-1 text-[11px] font-medium text-muted-foreground/70">
                        日记
                      </p>
                      {trashGroups.diaries.map((n) => (
                        <TrashItem key={n.id} note={n} kind="memo" />
                      ))}
                    </>
                  )}
                  {trashGroups.plain.length > 0 && (
                    <>
                      <div
                        className={
                          trashGroups.blocks.length > 0 ||
                          trashGroups.diaries.length > 0
                            ? "mx-2 my-1 border-t border-border/60"
                            : ""
                        }
                      />
                      <p className="px-3 pt-1 pb-1 text-[11px] font-medium text-muted-foreground/70">
                        笔记
                      </p>
                      {trashGroups.plain.map((n) => (
                        <TrashItem key={n.id} note={n} />
                      ))}
                    </>
                  )}
                </>
              )}
            </>
          )}
        </div>
      </ScrollArea>

      {view === "trash" && (
        <div className="border-t border-border px-3 py-2">
          <button
            type="button"
            onClick={() => {
              setView("notes");
              setQuery("");
            }}
            className="text-xs text-muted-foreground hover:text-foreground"
          >
            ← 返回笔记
          </button>
        </div>
      )}

      {/* 清空回收站确认 */}
      <AlertDialog open={confirmingEmpty} onOpenChange={setConfirmingEmpty}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>清空回收站？</AlertDialogTitle>
            <AlertDialogDescription>
              回收站中的 {trash.length} 篇笔记和 {trashedFolders.length}{" "}
              个文件夹将被永久删除，无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void emptyTrash()}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              全部彻底删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 删除文件夹确认 */}
      <AlertDialog
        open={!!deletingFolder}
        onOpenChange={(v) => !v && setDeletingFolder(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除文件夹「{deletingFolder?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              文件夹将连同其中的笔记和子文件夹一起移入回收站，30 天内可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletingFolder) void removeFolder(deletingFolder.id);
                setDeletingFolder(null);
              }}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 新建文件夹 */}
      {creatingFolder && (
        <FolderDialog
          title="新建文件夹"
          onClose={() => setCreatingFolder(false)}
          onSubmit={async (name) => {
            const folder = await addFolder(name);
            if (folder) revealFolder(folder.id);
            return folder !== null;
          }}
        />
      )}

      {/* 重命名文件夹 */}
      {renamingFolder && (
        <FolderDialog
          initialName={renamingFolder.name}
          title="重命名文件夹"
          onClose={() => setRenamingFolder(null)}
          onSubmit={(name) => renameFolder(renamingFolder.id, name)}
        />
      )}
    </div>
  );
}

/** 回收站中的书籍/文件夹块：根行（恢复=连带内容 / 彻底删除），
 * 可展开内联查看其下被删章节（缩进列表，归属一目了然） */
function TrashFolderBlock({
  root,
  notesIn,
}: {
  root: FolderMeta;
  notesIn: NoteMeta[];
}) {
  const { restoreFolder, deleteFolderPermanent } = useNotes();
  const [confirming, setConfirming] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const isNovel = root.kind === NOVEL_KIND;
  const RootIcon = isNovel ? BookOpen : Folder;

  return (
    <>
      <div className="group flex w-full items-center justify-between gap-1 rounded-lg px-3 py-2.5 text-left hover:bg-muted/70">
        <button
          type="button"
          onClick={() => notesIn.length > 0 && setExpanded((v) => !v)}
          className="flex min-w-0 flex-1 items-center gap-1.5 text-left"
        >
          <ChevronRight
            className={`size-3.5 shrink-0 text-muted-foreground/50 transition-transform ${
              expanded && notesIn.length > 0 ? "rotate-90" : ""
            } ${notesIn.length === 0 ? "invisible" : ""}`}
          />
          <RootIcon className="size-4 shrink-0 text-primary/50" />
          <span className="truncate text-sm font-medium text-muted-foreground">
            {root.name}
          </span>
          {notesIn.length > 0 && (
            <span className="shrink-0 text-[11px] text-muted-foreground/50">
              {notesIn.length} 篇
            </span>
          )}
          <span className="shrink-0 text-[11px] text-muted-foreground/60">
            {root.deletedAt && formatRelative(root.deletedAt)}
          </span>
        </button>
        <div className="flex shrink-0 gap-0.5">
          <button
            type="button"
            title={isNovel ? "恢复整本书（连带内容）" : "恢复文件夹（连带内容）"}
            onClick={() => void restoreFolder(root.id)}
            className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
          >
            <RotateCcw className="size-3.5" />
          </button>
          <button
            type="button"
            title="彻底删除"
            onClick={() => setConfirming(true)}
            className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>

      {expanded &&
        notesIn.map((n) => (
          <TrashItem key={n.id} note={n} indented hideTime />
        ))}

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              彻底删除{isNovel ? "书籍" : "文件夹"}「{root.name}」？
            </AlertDialogTitle>
            <AlertDialogDescription>
              其下的全部笔记与子文件夹将被永久删除，无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void deleteFolderPermanent(root.id)}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              彻底删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** 回收站条目：恢复 / 彻底删除。
 * 父级（书/文件夹）仍在回收站时，恢复接口返回 409 + 顶层软删祖先，
 * 弹窗引导用户改为一键恢复整本书（P0-6 交互闭环）。 */
function TrashItem({
  note,
  kind,
  indented,
  hideTime,
}: {
  note: NoteMeta;
  kind?: "memo";
  indented?: boolean;
  hideTime?: boolean;
}) {
  const { restoreNote, deletePermanent, restoreFolder } = useNotes();
  const [confirming, setConfirming] = useState(false);
  const [blockedRoot, setBlockedRoot] = useState<{
    id: string;
    name: string;
  } | null>(null);
  const [blockedBusy, setBlockedBusy] = useState(false);
  const title = note.title.trim();
  // 日记无标题，用内容摘要代替「无标题」
  const display =
    title ||
    (kind === "memo"
      ? note.excerpt.slice(0, 40) || "空日记"
      : "无标题");

  return (
    <>
      <div
        className={`group flex w-full items-start justify-between gap-1 rounded-lg px-3 py-2.5 text-left hover:bg-muted/70 ${
          indented ? "ml-5 border-l border-border/60 pl-3" : ""
        }`}
      >
        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2">
            <span className="flex min-w-0 items-baseline gap-1.5">
              {kind === "memo" && (
                <StickyNote className="size-3.5 shrink-0 self-center text-primary/50" />
              )}
              <span className="truncate text-sm font-medium text-muted-foreground">
                {display}
              </span>
            </span>
            {!hideTime && (
              <span className="shrink-0 text-[11px] text-muted-foreground/60">
                {note.deletedAt && `删除于 ${formatRelative(note.deletedAt)}`}
              </span>
            )}
          </div>
        </div>
        <div className="flex shrink-0 gap-0.5">
          <button
            type="button"
            title="恢复"
            onClick={() => {
              void restoreNote(note.id).then((r) => {
                if (r.blockedRoot) setBlockedRoot(r.blockedRoot);
              });
            }}
            className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
          >
            <RotateCcw className="size-3.5" />
          </button>
          <button
            type="button"
            title="彻底删除"
            onClick={(e) => {
              e.stopPropagation();
              setConfirming(true);
            }}
            className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-destructive/10 hover:text-destructive"
          >
            <Trash2 className="size-3.5" />
          </button>
        </div>
      </div>

      {/* 父级在回收站：引导一键恢复整本书/文件夹 */}
      <AlertDialog
        open={!!blockedRoot}
        onOpenChange={(v) => !v && setBlockedRoot(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              该条目属于回收站中的「{blockedRoot?.name}」
            </AlertDialogTitle>
            <AlertDialogDescription>
              单独恢复会产生失去归属的笔记。恢复它需要先恢复整个书籍/文件夹（连带其下全部内容）。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={blockedBusy}
              onClick={() => {
                if (!blockedRoot) return;
                setBlockedBusy(true);
                void restoreFolder(blockedRoot.id).finally(() => {
                  setBlockedBusy(false);
                  setBlockedRoot(null);
                });
              }}
            >
              恢复整本
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={confirming} onOpenChange={setConfirming}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>彻底删除笔记？</AlertDialogTitle>
            <AlertDialogDescription>
              「{display}」将被永久删除，无法恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => void deletePermanent(note.id)}
              className="bg-destructive text-white hover:bg-destructive/90"
            >
              彻底删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

