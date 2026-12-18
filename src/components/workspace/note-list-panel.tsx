"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  FilePlus,
  FolderPlus,
  PanelLeftClose,
  Plus,
  Search,
  SearchX,
  Trash,
  Upload,
} from "lucide-react";
import { downloadFolderZip } from "@/lib/export";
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
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useNotes, type FolderMeta, type NoteMeta } from "@/components/workspace/notes-provider";
import { FolderRow, FolderDialog } from "./folder-row";
import { NoteItem } from "./note-item";
import { TrashFolderBlock, TrashItem } from "./trash-items";

// 记录「已展开」的文件夹：默认全折叠，用户展开过的记入 localStorage
const EXPANDED_KEY = "vn-folders-expanded";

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
