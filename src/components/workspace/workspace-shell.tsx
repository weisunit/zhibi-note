"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BookOpen, NotebookPen, PenLine, StickyNote, Trash2 } from "lucide-react";
import type { PanelImperativeHandle } from "react-resizable-panels";
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from "@/components/ui/resizable";
import { FunctionRail } from "@/components/workspace/function-rail";
import { NoteListPanel } from "@/components/workspace/note-list-panel";
import { NovelPanel } from "@/components/workspace/novel-panel";
import { MemoPanel } from "@/components/workspace/memo-panel";
import { EditorPanel } from "@/components/workspace/editor-panel";
import { NotesProvider, useNotes } from "@/components/workspace/notes-provider";
import { ThemeToggle } from "@/components/theme-toggle";
import { SettingsPanel } from "@/components/settings-panel";
import { CommandBar } from "@/components/workspace/command-bar";
import { cn } from "@/lib/utils";

const SIDEBAR_KEY = "vn-sidebar-collapsed";

const DESKTOP = "(min-width: 48rem)";
function subscribeLayout(notify: () => void) {
  const media = window.matchMedia(DESKTOP);
  media.addEventListener("change", notify);
  return () => media.removeEventListener("change", notify);
}

/** 同一时刻只挂载一个编辑器，避免隐藏布局重复恢复、提交同一份离线草稿。 */
export function WorkspaceShell() {
  const desktop = useSyncExternalStore(subscribeLayout,
    () => window.matchMedia(DESKTOP).matches, () => true);
  return (
    <NotesProvider>
      <CommandBar />
      {desktop ? <DesktopWorkspace /> : (
        <div className="flex h-dvh flex-col md:hidden">
          <MobileTopBar />
          <MobileMain />
        </div>
      )}
    </NotesProvider>
  );
}

/** 桌面布局：侧栏收起状态持久化，收起后仅显示编辑区 */
function DesktopWorkspace() {
  const { view } = useNotes();
  const listPanelRef = useRef<PanelImperativeHandle | null>(null);
  const [collapsed, setCollapsed] = useState(false);

  // 恢复上次的收起状态（mount 后同步，避免 SSR hydration 不一致）
  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_KEY) === "1") listPanelRef.current?.collapse();
    } catch {}
  }, [view]);

  const toggleSidebar = useCallback(() => {
    const panel = listPanelRef.current;
    if (!panel) return;
    const next = !panel.isCollapsed();
    if (next) panel.collapse();
    else panel.expand();
    try {
      localStorage.setItem(SIDEBAR_KEY, next ? "1" : "0");
    } catch {}
  }, []);

  // ⌘/Ctrl+\ 收起或展开（避开编辑器的 ⌘B 加粗；IME 组合期忽略）
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.isComposing) return;
      if ((e.metaKey || e.ctrlKey) && e.key === "\\") {
        e.preventDefault();
        toggleSidebar();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleSidebar]);

  return (
    <div className="hidden h-dvh w-full overflow-hidden md:flex">
      <FunctionRail />
      {view === "memos" ? (
        /* 日记：flomo 式全页时间流，无右侧编辑器 */
        <div className="flex-1">
          <MemoPanel />
        </div>
      ) : (
      <ResizablePanelGroup orientation="horizontal" className="flex-1">
        <ResizablePanel
          panelRef={listPanelRef}
          defaultSize="26"
          minSize="18"
          maxSize="42"
          collapsible
          collapsedSize="0"
          className={cn(collapsed && "overflow-hidden")}
          onResize={(size) => setCollapsed(size.asPercentage === 0)}
        >
          {view === "novels" ? (
            <NovelPanel />
          ) : (
            <NoteListPanel onCollapse={toggleSidebar} />
          )}
        </ResizablePanel>
        <ResizableHandle
          className={cn(
            "w-px bg-border transition-colors data-[resize-handle-active]:bg-ring",
            collapsed && "hidden",
          )}
        />
        <ResizablePanel minSize="40">
          <EditorPanel
            onExpandSidebar={collapsed ? toggleSidebar : undefined}
          />
        </ResizablePanel>
      </ResizablePanelGroup>
      )}
    </div>
  );
}

/** 手机顶栏：品牌 + 视图切换 + 主题/设置 */
function MobileTopBar() {
  const { view, setView, select, trash, trashedFolders } = useNotes();
  const trashCount = trash.length + trashedFolders.length;

  const items = [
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
    <header className="flex h-12 shrink-0 items-center gap-1 border-b border-sidebar-border bg-sidebar px-3">
      <div className="mr-1 flex size-8 items-center justify-center rounded-xl bg-gradient-to-br from-primary to-primary/75 text-primary-foreground shadow-soft">
        <PenLine className="size-4" strokeWidth={1.75} />
      </div>
      {items.map(({ icon: Icon, label, active, onClick, badge }) => (
        <button
          key={label}
          type="button"
          title={label}
          onClick={() => { select(null); onClick(); }}
          className={cn(
            "relative flex size-8 items-center justify-center rounded-lg transition-all active:scale-95",
            active
              ? "bg-sidebar-accent text-sidebar-accent-foreground"
              : "text-muted-foreground hover:bg-sidebar-accent/60",
          )}
        >
          <Icon className="size-4" strokeWidth={1.75} />
          {badge !== undefined && (
            <span className="absolute -top-0.5 -right-0.5 flex h-3.5 min-w-3.5 items-center justify-center rounded-full bg-primary px-0.5 text-[9px] font-medium text-primary-foreground">
              {badge}
            </span>
          )}
        </button>
      ))}
      <div className="ml-auto flex items-center gap-0.5">
        <ThemeToggle />
        <SettingsPanel />
      </div>
    </header>
  );
}

/** 手机主区：无选中显示列表（小说/笔记/回收站），选中显示编辑器（带返回） */
function MobileMain() {
  const { selectedId, view, select } = useNotes();
  return (
    <div className="min-h-0 flex-1">
      {view === "memos" ? (
        <MemoPanel />
      ) : selectedId ? (
        <EditorPanel onBack={() => select(null)} />
      ) : view === "novels" ? (
        <NovelPanel />
      ) : (
        <NoteListPanel />
      )}
    </div>
  );
}
