"use client";

import { BookOpen, NotebookPen, PenLine, StickyNote, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useNotes } from "@/components/workspace/notes-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { SettingsPanel } from "@/components/settings-panel";

/** 左侧功能窄栏：品牌 + 笔记/回收站切换 + 主题/设置 */
export function FunctionRail() {
  const { view, setView, select, trash, trashedFolders } = useNotes();
  const trashCount = trash.length + trashedFolders.length;

  const items: {
    icon: typeof NotebookPen;
    label: string;
    active: boolean;
    onClick: () => void;
    badge?: number;
  }[] = [
    {
      icon: NotebookPen,
      label: "笔记",
      active: view === "notes",
      onClick: () => setView("notes"),
    },
    {
      icon: BookOpen,
      label: "小说",
      active: view === "novels",
      onClick: () => setView("novels"),
    },
    {
      icon: StickyNote,
      label: "日记",
      active: view === "memos",
      onClick: () => setView("memos"),
    },
    {
      icon: Trash2,
      label: "回收站",
      active: view === "trash",
      onClick: () => setView("trash"),
      badge: trashCount > 0 ? trashCount : undefined,
    },
  ];

  return (
    <nav className="flex w-14 flex-col items-center gap-1 border-r border-sidebar-border bg-sidebar py-4">
      <div
        aria-label="执笔"
        className="mb-4 flex size-9 items-center justify-center rounded-2xl bg-gradient-to-br from-primary to-primary/75 text-primary-foreground shadow-soft transition-transform hover:scale-105"
      >
        <PenLine className="size-5" strokeWidth={1.75} />
      </div>
      {items.map(({ icon: Icon, label, active, onClick, badge }) => (
        <button
          key={label}
          type="button"
          title={label}
          onClick={() => { if (view === "memos") select(null); onClick(); }}
          className={cn(
            "relative flex size-9 items-center justify-center rounded-xl transition-all active:scale-95",
            active
              ? "bg-sidebar-accent text-sidebar-accent-foreground shadow-soft"
              : "text-muted-foreground hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground",
          )}
        >
          <Icon className="size-[18px]" strokeWidth={1.75} />
          {badge !== undefined && (
            <span className="absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-medium text-primary-foreground">
              {badge}
            </span>
          )}
        </button>
      ))}
      <div className="mt-auto flex flex-col items-center gap-1">
        <ThemeToggle />
        <SettingsPanel />
      </div>
    </nav>
  );
}
