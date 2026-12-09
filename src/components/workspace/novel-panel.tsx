"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  BookOpen,
  ChevronRight,
  Download,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Lightbulb,
  Loader2,
  MoreHorizontal,
  Pencil,
  PenLine,
  Plus,
  Search,
  SearchX,
  Trash2,
  Upload,
} from "lucide-react";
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
import {
  useNotes,
  type FolderMeta,
  type NoteMeta,
} from "@/components/workspace/notes-provider";
import { FolderRow } from "@/components/workspace/note-list-panel";
import {
  BODY_SECTION,
  NOVEL_KIND,
  collectSubtreeIds,
  findBodyFolder,
  nextChapterTitle,
} from "@/lib/novel";
import {
  downloadFolderZip,
  downloadNote,
  downloadNovelZip,
  exportNovelMerged,
} from "@/lib/export";
import { todayDelta } from "@/lib/stats";
import { cn } from "@/lib/utils";

const EXPANDED_KEY = "vn-novels-expanded";
const TXT_MAX_BYTES = 10 * 1024 * 1024;

function formatWords(n: number): string {
  if (n >= 10000) return `${(n / 10000).toFixed(1)} 万字`;
  return `${n} 字`;
}

/** 章节编号数值（第003章 → 3），无编号返回 null */
function chapterNum(title: string): number | null {
  const m = /^第(\d+)章/.exec(title.trim());
  return m ? Number(m[1]) : null;
}

/** 正文倒序：编号大的在前（网文写作习惯：最新章在最上），无编号的排末尾 */
function sortChaptersDesc(list: NoteMeta[]): NoteMeta[] {
  return [...list].sort((a, b) => {
    const na = chapterNum(a.title);
    const nb = chapterNum(b.title);
    if (na === null && nb === null)
      return b.updatedAt.localeCompare(a.updatedAt);
    if (na === null) return 1;
    if (nb === null) return -1;
    return nb - na;
  });
}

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

/** 中栏小说视图：新建向导 + 小说树（全书字数/写新章节/txt 导入/全书导出） */
export function NovelPanel() {
  const {
    folders,
    notes,
    loading,
    select,
    createNovel,
    createNote,
    deleteNote,
    renameFolder,
    removeFolder,
    refresh,
    addFolder,
    importFiles,
    updateNovelInfo,
    patchLocal,
  } = useNotes();

  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [creating, setCreating] = useState(false);
  const [importing, setImporting] = useState<string | null>(null);
  const [deletingNovel, setDeletingNovel] = useState<FolderMeta | null>(null);
  const [renaming, setRenaming] = useState<FolderMeta | null>(null);
  const [renameName, setRenameName] = useState("");
  const [editingNovel, setEditingNovel] = useState<FolderMeta | null>(null);
  const [creatingSub, setCreatingSub] = useState<FolderMeta | null>(null);
  const [subName, setSubName] = useState("");
  const [ideaNovel, setIdeaNovel] = useState<FolderMeta | null>(null);
  const [ideaText, setIdeaText] = useState("");
  const [ideaBusy, setIdeaBusy] = useState(false);
  const [todayWords, setTodayWords] = useState<Record<string, number>>({});
  const txtInputRef = useRef<HTMLInputElement>(null);
  const txtTargetRef = useRef<string | null>(null);
  const mdInputRef = useRef<HTMLInputElement>(null);
  const mdTargetRef = useRef<string | null>(null);

  // 展开状态持久化（默认全折叠）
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

  const novelRoots = folders.filter((f) => f.kind === NOVEL_KIND);

  /** 一本小说的子树数据：直属笔记、全书字数、正文文件夹、章节数 */
  function novelOf(root: FolderMeta) {
    const ids = collectSubtreeIds(folders, root.id);
    const notesIn = notes.filter((n) => n.folderId && ids.has(n.folderId));
    const words = folders
      .filter((f) => ids.has(f.id) && f.words !== undefined)
      .reduce((sum, f) => sum + (f.words ?? 0), 0);
    const body = findBodyFolder(root.id, folders);
    const chapters = body
      ? notesIn.filter((n) => n.folderId === body.id)
      : [];
    return { ids, notesIn, words, body, chapters };
  }

  // 今日字数：每本小说对当日快照求差（lib/stats IndexedDB）
  // 依赖收敛到 folders/notes（novelRoots 在渲染体内重建，入依赖会无限循环）
  const wordsByNovel = useMemo(() => {
    const roots = folders.filter((f) => f.kind === NOVEL_KIND);
    const m = new Map<string, number>();
    roots.forEach((root) => {
      const ids = collectSubtreeIds(folders, root.id);
      const words = folders
        .filter((f) => ids.has(f.id) && f.words !== undefined)
        .reduce((sum, f) => sum + (f.words ?? 0), 0);
      m.set(root.id, words);
    });
    return m;
  }, [folders, notes]);

  const todayWordsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const out: Record<string, number> = {};
      for (const [id, words] of wordsByNovel) {
        out[id] = await todayDelta(id, words);
      }
      if (cancelled) return;
      // 与上次结果一致时不 setState（避免新对象引用触发渲染循环）
      const prev = todayWordsRef.current;
      const same =
        Object.keys(prev).length === Object.keys(out).length &&
        Object.keys(out).every((k) => prev[k] === out[k]);
      if (!same) {
        todayWordsRef.current = out;
        setTodayWords(out);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [wordsByNovel]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return null;
    return notes.filter(
      (n) => {
        const root = novelRoots.find((r) =>
          collectSubtreeIds(folders, r.id).has(n.folderId ?? ""),
        );
        return root && (n.title.toLowerCase().includes(q) || n.excerpt.toLowerCase().includes(q));
      },
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, notes, folders]);

  /** 「写新章节」：正文文件夹内自动递增编号 */
  const handleNewChapter = async (rootId: string) => {
    const body = findBodyFolder(rootId, folders);
    if (!body) return;
    const title = nextChapterTitle(notes, body.id);
    await createNote(body.id, title);
  };

  /** 导入 txt：编码自适应 + 自动分章，章节写入正文文件夹 */
  const handleTxtImport = async (files: FileList | File[], rootId: string) => {
    const body = findBodyFolder(rootId, folders);
    if (!body) return;
    setImporting(rootId);
    let ok = 0;
    try {
      for (const file of [...files]) {
        if (!/\.txt$/i.test(file.name) || file.size > TXT_MAX_BYTES) continue;
        const buf = await file.arrayBuffer();
        const { decodeTxt, splitChapters } = await import("@/lib/txt-split");
        const chapters = splitChapters(decodeTxt(buf), file.name);
        for (const ch of chapters) {
          const res = await fetch("/api/notes", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              title: ch.title,
              contentMd: ch.content,
              folderId: body.id,
            }),
          });
          if (res.ok) ok += 1;
        }
      }
    } finally {
      setImporting(null);
      txtTargetRef.current = null;
      if (ok > 0) {
        revealFolder(body.id);
        await refresh(); // 拉最新摘要/字数
      }
    }
  };

  const handleRename = async () => {
    if (!renaming || !renameName.trim()) return;
    await renameFolder(renaming.id, renameName.trim());
    setRenaming(null);
  };

  /** 导入 Markdown 到子文件夹（复用笔记视图的导入通道） */
  const handleMdImport = async (files: FileList | File[], folderId: string) => {
    await importFiles(files, folderId);
    mdTargetRef.current = null;
    revealFolder(folderId);
  };

  /** 新建子文件夹（书内自由组织） */
  const handleCreateSub = async () => {
    if (!creatingSub || !subName.trim()) return;
    const created = await addFolder(subName.trim(), creatingSub.id);
    if (created) {
      revealFolder(created.id);
      revealFolder(creatingSub.id);
    }
    setCreatingSub(null);
    setSubName("");
  };

  /** 保存书籍信息（名称/简介/预估字数） */
  const handleEditNovel = async (
    name: string,
    intro: string,
    targetWords: number | null,
  ) => {
    if (!editingNovel) return false;
    const ok = await updateNovelInfo(editingNovel.id, {
      name,
      meta: { ...(editingNovel.meta ?? {}), intro, targetWords: targetWords ?? undefined },
    });
    if (ok) setEditingNovel(null);
    return ok;
  };

  /** 灵感速记：一句话追加到该书的灵感箱（参考资料/灵感速记）末尾 */
  const handleIdea = async (root: FolderMeta, text: string) => {
    const refs = folders.find(
      (f) => f.parentId === root.id && f.name === "参考资料",
    );
    const ideaNote = refs
      ? notes.find((n) => n.folderId === refs.id && n.title === "灵感速记")
      : null;
    if (!ideaNote || !text.trim()) return false;
    const res = await fetch(`/api/notes/${ideaNote.id}`);
    if (!res.ok) return false;
    const { note: full } = (await res.json()) as { note: NoteMeta };
    const line = `\n- ${new Date().toISOString().slice(0, 10)} ${text.trim()}`;
    const contentMd = (full.contentMd ?? "") + line;
    const patch = await fetch(`/api/notes/${ideaNote.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contentMd, expectedUpdatedAt: full.updatedAt }),
    });
    if (!patch.ok) return false;
    const { note: updated } = (await patch.json()) as { note: NoteMeta };
    patchLocal(ideaNote.id, { contentMd, updatedAt: updated.updatedAt });
    return true;
  };

  /** 正文合并导出（按章序升序合并为单个 txt） */
  const handleMergedExport = async (root: FolderMeta) => {
    await exportNovelMerged(root, folders, notes, "txt");
  };

  const handleCreate = async (
    name: string,
    intro: string,
    targetWords: number | null,
  ) => {
    const root = await createNovel(name, intro, targetWords ?? undefined);
    if (root) {
      revealFolder(root.id);
      setCreating(false);
      return true;
    }
    return false;
  };

  const filteredOut = filtered && filtered.length === 0;

  return (
    <div className="flex h-full flex-col bg-background">
      <input
        ref={txtInputRef}
        type="file"
        accept=".txt"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          const rootId = txtTargetRef.current;
          if (files && files.length && rootId) {
            void handleTxtImport(files, rootId);
          }
          e.target.value = "";
        }}
      />
      <input
        ref={mdInputRef}
        type="file"
        accept=".md,.markdown"
        multiple
        className="hidden"
        onChange={(e) => {
          const files = e.target.files;
          const fid = mdTargetRef.current;
          if (files && files.length && fid) {
            void handleMdImport(files, fid);
          }
          e.target.value = "";
        }}
      />
      <div className="flex items-center gap-2 px-3 pt-3 pb-2">
        <div className="relative flex-1">
          <Search className="absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索章节"
            className="h-8 border-none bg-muted pl-8 text-sm shadow-none focus-visible:ring-1"
          />
        </div>
        <Button
          size="sm"
          className="h-8 shrink-0 gap-1"
          onClick={() => setCreating(true)}
        >
          <Plus className="size-4" />
          新建小说
        </Button>
      </div>
      <Separator />
      <ScrollArea className="flex-1">
        <div className="flex flex-col gap-0.5 p-2">
          {loading &&
            Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-12 rounded-lg" />
            ))}

          {!loading && filteredOut && (
            <div className="flex flex-col items-center gap-2 px-3 py-12 text-center text-muted-foreground">
              <SearchX className="size-5 text-muted-foreground/50" />
              <p className="text-xs">没有匹配「{query}」的章节</p>
            </div>
          )}

          {!loading && !filtered && novelRoots.length === 0 && (
            <div className="flex flex-col items-center gap-3 px-3 py-14 text-center">
              <div className="flex size-14 items-center justify-center rounded-2xl bg-muted">
                <BookOpen className="size-7 text-muted-foreground/60" strokeWidth={1.25} />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-medium">第一本书，从一个名字开始</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  新建小说后自动生成
                  <br />
                  参考资料 / 大纲 / 设定 / 正文 结构
                </p>
              </div>
              <Button size="sm" className="mt-1 gap-1" onClick={() => setCreating(true)}>
                <Plus className="size-4" />
                新建小说
              </Button>
            </div>
          )}

          {!loading &&
            !filtered &&
            novelRoots.map((root) => {
              const { ids, notesIn, words, body, chapters } = novelOf(root);
              const isExpanded = expanded.has(root.id);
              const importingThis = importing === root.id;

              return (
                <div key={root.id}>
                  {/* 小说根行 */}
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => toggleExpand(root.id)}
                    onKeyDown={(e) => e.key === "Enter" && toggleExpand(root.id)}
                    className="group flex w-full cursor-pointer items-center gap-1.5 rounded-lg py-2 pr-1.5 pl-3 text-left transition-colors hover:bg-muted/70"
                  >
                    <ChevronRight
                      className={cn(
                        "size-3.5 shrink-0 text-muted-foreground transition-transform",
                        isExpanded && "rotate-90",
                      )}
                    />
                    <BookOpen className="size-4 shrink-0 text-primary/70" />
                    <span className="truncate text-sm font-medium">{root.name}</span>
                    <span
                      className="shrink-0 text-[11px] text-muted-foreground/60"
                      title={
                        (todayWords[root.id] ?? 0) > 0
                          ? `今日 +${formatWords(todayWords[root.id] ?? 0)}`
                          : undefined
                      }
                    >
                      {chapters.length} 章 · {formatWords(words)}
                      {root.meta?.targetWords
                        ? ` · ${Math.min(
                            100,
                            Math.round(
                              (words / root.meta.targetWords) * 100,
                            ),
                          )}%`
                        : ""}
                    </span>
                    <div className="ml-auto flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=open]]:opacity-100">
                      <DropdownMenu>
                        <DropdownMenuTrigger asChild>
                          <button
                            type="button"
                            title="小说操作"
                            onClick={(e) => e.stopPropagation()}
                            className="rounded-md p-1.5 text-muted-foreground/60 hover:bg-accent hover:text-accent-foreground"
                          >
                            {importingThis ? (
                              <Loader2 className="size-3.5 animate-spin" />
                            ) : (
                              <MoreHorizontal className="size-3.5" />
                            )}
                          </button>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-44">
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleNewChapter(root.id);
                            }}
                          >
                            <FilePlus2 className="mr-2 size-3.5" />
                            写新章节
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              txtTargetRef.current = root.id;
                              txtInputRef.current?.click();
                            }}
                          >
                            <Upload className="mr-2 size-3.5" />
                            导入 txt 章节
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              setIdeaNovel(root);
                              setIdeaText("");
                            }}
                          >
                            <Lightbulb className="mr-2 size-3.5" />
                            灵感速记
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              void handleMergedExport(root);
                            }}
                          >
                            <FileText className="mr-2 size-3.5" />
                            导出正文合并 (txt)
                          </DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              void downloadNovelZip(root, folders, notes);
                            }}
                          >
                            <Download className="mr-2 size-3.5" />
                            导出全书 (zip)
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              setEditingNovel(root);
                            }}
                          >
                            <Pencil className="mr-2 size-3.5" />
                            编辑信息
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            onClick={(e) => {
                              e.stopPropagation();
                              setRenaming(root);
                              setRenameName(root.name);
                            }}
                          >
                            <Pencil className="mr-2 size-3.5" />
                            重命名
                          </DropdownMenuItem>
                          <DropdownMenuItem
                            className="text-destructive focus:text-destructive"
                            onClick={(e) => {
                              e.stopPropagation();
                              setDeletingNovel(root);
                            }}
                          >
                            <Trash2 className="mr-2 size-3.5" />
                            删除小说
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>
                  </div>

                  {/* 子树：完整文件夹功能（新建笔记/子文件夹/导入/导出/重命名/删除） */}
                  {isExpanded && (
                    <div>
                      {folders
                        .filter((f) => f.parentId === root.id)
                        .map((sub) => {
                          const subExpanded = expanded.has(sub.id);
                          const direct0 = notesIn.filter((n) => n.folderId === sub.id);
                          // 正文按编号倒序（最新章在最上），其余保持标题升序
                          const direct =
                            sub.name === BODY_SECTION
                              ? sortChaptersDesc(direct0)
                              : direct0;
                          return (
                            <FolderRow
                              key={sub.id}
                              folder={sub}
                              depth={1}
                              collapsed={!subExpanded}
                              onToggle={() => toggleExpand(sub.id)}
                              onRename={() => {
                                setRenaming(sub);
                                setRenameName(sub.name);
                              }}
                              onDelete={() => void removeFolder(sub.id)}
                              onCreateNote={
                                sub.name === BODY_SECTION
                                  ? () => void handleNewChapter(root.id)
                                  : () => void createNote(sub.id)
                              }
                              createNoteLabel={
                                sub.name === BODY_SECTION
                                  ? "写新章节"
                                  : undefined
                              }
                              onUpload={() => {
                                mdTargetRef.current = sub.id;
                                mdInputRef.current?.click();
                              }}
                              onExportZip={() =>
                                void downloadFolderZip(sub, notes, folders)
                              }
                              onCreateSubfolder={() => {
                                setCreatingSub(sub);
                                setSubName("");
                              }}
                            >
                              {direct.map((n) => (
                                <NovelNoteItem key={n.id} note={n} />
                              ))}
                            </FolderRow>
                          );
                        })}
                    </div>
                  )}
                </div>
              );
            })}
        </div>
      </ScrollArea>

      {/* 新建小说向导 */}
      {creating && (
        <CreateNovelDialog
          onClose={() => setCreating(false)}
          onSubmit={(name, intro, targetWords) =>
            handleCreate(name, intro, targetWords)
          }
        />
      )}

      {/* 重命名（小说/子文件夹通用） */}
      {renaming && (
        <SimpleDialog
          title={renaming.kind === NOVEL_KIND ? "重命名小说" : "重命名文件夹"}
          placeholder="名称"
          value={renameName}
          onChange={setRenameName}
          onClose={() => setRenaming(null)}
          onSubmit={handleRename}
        />
      )}

      {/* 新建子文件夹 */}
      {creatingSub && (
        <SimpleDialog
          title={"在「" + creatingSub.name + "」下新建文件夹"}
          placeholder="文件夹名"
          value={subName}
          onChange={setSubName}
          onClose={() => setCreatingSub(null)}
          onSubmit={handleCreateSub}
        />
      )}

      {/* 编辑书籍信息 */}
      {editingNovel && (
        <EditNovelDialog
          novel={editingNovel}
          onClose={() => setEditingNovel(null)}
          onSubmit={handleEditNovel}
        />
      )}

      {/* 灵感速记：一句话追加进灵感箱 */}
      {ideaNovel && (
        <AlertDialog open onOpenChange={(v) => !v && setIdeaNovel(null)}>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>灵感速记 · {ideaNovel.name}</AlertDialogTitle>
              <AlertDialogDescription>
                一句话记下此刻的想法，会带上今天的日期追加到灵感箱。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <textarea
              autoFocus
              value={ideaText}
              placeholder="比如：主角在雨夜捡到那把刀……"
              rows={3}
              onChange={(e) => setIdeaText(e.target.value)}
              className="w-full resize-none rounded-lg border border-border bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
            />
            <AlertDialogFooter>
              <AlertDialogCancel>取消</AlertDialogCancel>
              <AlertDialogAction
                disabled={!ideaText.trim() || ideaBusy}
                onClick={async (e) => {
                  e.preventDefault();
                  setIdeaBusy(true);
                  const ok = await handleIdea(ideaNovel, ideaText);
                  setIdeaBusy(false);
                  if (ok) setIdeaNovel(null);
                }}
              >
                {ideaBusy ? (
                  <Loader2 className="size-4 animate-spin" />
                ) : (
                  "记下"
                )}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      )}

      {/* 删除小说确认 */}
      <AlertDialog
        open={!!deletingNovel}
        onOpenChange={(v) => !v && setDeletingNovel(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除小说「{deletingNovel?.name}」？</AlertDialogTitle>
            <AlertDialogDescription>
              全部章节、大纲、设定会一起进入回收站，30 天内可恢复。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deletingNovel) void removeFolder(deletingNovel.id);
                setDeletingNovel(null);
              }}
            >
              删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

/** 小说章节条目：打开 + 导出 .md / .txt + 删除 */
function NovelNoteItem({ note }: { note: NoteMeta }) {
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

/** 新建小说向导：名称 + 简介 + 预估字数 */
function CreateNovelDialog({
  onClose,
  onSubmit,
}: {
  onClose: () => void;
  onSubmit: (
    name: string,
    intro: string,
    targetWords: number | null,
  ) => Promise<boolean>;
}) {
  const [name, setName] = useState("");
  const [intro, setIntro] = useState("");
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState(false);

  const parsedTarget = /^\d+$/.test(target.trim())
    ? Number(target.trim())
    : null;

  return (
    <AlertDialog open onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>新建小说</AlertDialogTitle>
          <AlertDialogDescription>
            将自动创建「参考资料 / 大纲 / 设定 / 正文」结构与起步模板。
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <Input
            autoFocus
            value={name}
            placeholder="小说名"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) =>
              e.key === "Enter" &&
              !busy &&
              name.trim() &&
              void onSubmit(name.trim(), intro.trim(), parsedTarget)
            }
          />
          <textarea
            value={intro}
            placeholder="一句话简介（选填，会写进总大纲）"
            onChange={(e) => setIntro(e.target.value)}
            rows={2}
            className="w-full resize-none rounded-lg border border-border bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <Input
            value={target}
            inputMode="numeric"
            placeholder="预估总字数（选填，如 300000）"
            onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ""))}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            disabled={!name.trim() || busy}
            onClick={async (e) => {
              e.preventDefault();
              setBusy(true);
              const ok = await onSubmit(
                name.trim(),
                intro.trim(),
                parsedTarget,
              );
              setBusy(ok === false);
            }}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : "创建"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** 编辑书籍信息：名称 / 简介 / 预估字数 */
function EditNovelDialog({
  novel,
  onClose,
  onSubmit,
}: {
  novel: FolderMeta;
  onClose: () => void;
  onSubmit: (
    name: string,
    intro: string,
    targetWords: number | null,
  ) => Promise<boolean>;
}) {
  const [name, setName] = useState(novel.name);
  const [intro, setIntro] = useState(novel.meta?.intro ?? "");
  const [target, setTarget] = useState(
    novel.meta?.targetWords ? String(novel.meta.targetWords) : "",
  );
  const [busy, setBusy] = useState(false);

  const parsedTarget = /^\d+$/.test(target.trim())
    ? Number(target.trim())
    : null;

  return (
    <AlertDialog open onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>编辑书籍信息</AlertDialogTitle>
        </AlertDialogHeader>
        <div className="space-y-3">
          <Input
            autoFocus
            value={name}
            placeholder="小说名"
            onChange={(e) => setName(e.target.value)}
          />
          <textarea
            value={intro}
            placeholder="一句话简介"
            rows={2}
            onChange={(e) => setIntro(e.target.value)}
            className="w-full resize-none rounded-lg border border-border bg-transparent px-3 py-2 text-sm placeholder:text-muted-foreground/60 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          />
          <Input
            value={target}
            inputMode="numeric"
            placeholder="预估总字数（选填，如 300000）"
            onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, ""))}
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction
            disabled={!name.trim() || busy}
            onClick={async (e) => {
              e.preventDefault();
              setBusy(true);
              const ok = await onSubmit(name.trim(), intro.trim(), parsedTarget);
              setBusy(ok === false);
            }}
          >
            {busy ? <Loader2 className="size-4 animate-spin" /> : "保存"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/** 通用单输入对话框（重命名等） */
function SimpleDialog({
  title,
  placeholder,
  value,
  onChange,
  onClose,
  onSubmit,
}: {
  title: string;
  placeholder: string;
  value: string;
  onChange: (v: string) => void;
  onClose: () => void;
  onSubmit: () => Promise<void> | void;
}) {
  // busy 门禁防 Enter 连按/按钮双触发重复提交（P2-24）
  const [busy, setBusy] = useState(false);
  const submit = () => {
    if (busy || !value.trim()) return;
    setBusy(true);
    void Promise.resolve(onSubmit()).finally(() => setBusy(false));
  };
  return (
    <AlertDialog open onOpenChange={(v) => !v && onClose()}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
        </AlertDialogHeader>
        <Input
          autoFocus
          value={value}
          placeholder={placeholder}
          onChange={(e) => onChange(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && submit()}
        />
        <AlertDialogFooter>
          <AlertDialogCancel>取消</AlertDialogCancel>
          <AlertDialogAction disabled={!value.trim() || busy} onClick={submit}>
            确定
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
