"use client";

import { useState } from "react";
import { BookOpen, ChevronRight, Folder, RotateCcw, StickyNote, Trash2 } from "lucide-react";
import { NOVEL_KIND } from "@/lib/novel";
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
import { useNotes, type FolderMeta, type NoteMeta } from "@/components/workspace/notes-provider";
import { formatRelative } from "@/lib/date";

/** 回收站中的书籍/文件夹块：根行（恢复=连带内容 / 彻底删除），
 * 可展开内联查看其下被删章节（缩进列表，归属一目了然） */
export function TrashFolderBlock({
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
export function TrashItem({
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
