"use client";

import { useRef, useState } from "react";
import { Bold, CornerDownLeft, ImageIcon, List, ListOrdered, Underline } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** 精简编辑器：textarea + 基本工具栏（#/加粗/列表）+ 字数，新建与就地编辑复用 */
export function MemoComposer({
  value,
  onChange,
  onSubmit,
  onConfirmConflict,
  onCancel,
  placeholder,
  submitLabel = "发送",
  autoFocus,
  rows = 2,
}: {
  value: string;
  onChange: (v: string) => void;
  onSubmit: () => void;
  onConfirmConflict?: () => void;
  onCancel?: () => void;
  placeholder: string;
  submitLabel?: string;
  autoFocus?: boolean;
  rows?: number;
}) {
  const taRef = useRef<HTMLTextAreaElement>(null);
  const imgInputRef = useRef<HTMLInputElement>(null);
  const [imgBusy, setImgBusy] = useState(false);

  /** 图片上传到 Blob，光标处插入 markdown 图 */
  const handleImage = async (file: File) => {
    if (imgBusy) return;
    setImgBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      if (!res.ok) throw new Error("upload failed");
      const { url } = (await res.json()) as { url: string };
      insert(`\n![](${url})\n`);
    } finally {
      setImgBusy(false);
    }
  };

  /** 光标处插入文本（或包裹选区） */
  const insert = (before: string, after = "") => {
    const el = taRef.current;
    if (!el) return;
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    const next =
      value.slice(0, start) + before + value.slice(start, end) + after + value.slice(end);
    onChange(next);
    requestAnimationFrame(() => {
      el.focus();
      const pos = start + before.length + (end - start) + after.length;
      el.setSelectionRange(pos, pos);
    });
  };

  const words = value.replace(/\s+/g, "").length;

  return (
    <div
      className={cn(
        "rounded-xl border bg-card p-3 shadow-soft transition-colors focus-within:border-primary/50",
        autoFocus && "border-primary/50",
      )}
    >
      <textarea
        ref={taRef}
        autoFocus={autoFocus}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
            e.preventDefault();
            if (value.trim()) onSubmit();
          }
          // IME 组合中（中文候选词）按 Esc 只是取消候选，不能关编辑器丢现场（P2-22）
          if (e.key === "Escape" && !e.nativeEvent.isComposing && onCancel) {
            e.preventDefault();
            onCancel();
          }
        }}
        placeholder={placeholder}
        rows={rows}
        className="w-full resize-none border-none bg-transparent text-sm leading-relaxed outline-none placeholder:text-muted-foreground/60"
      />
      <input
        ref={imgInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void handleImage(file);
          e.target.value = "";
        }}
      />
      <div className="mt-1 flex items-center gap-0.5">
        <button
          type="button"
          title="插入标签"
          onClick={() => insert("#")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <span className="text-sm font-medium">#</span>
        </button>
        <button
          type="button"
          title="上传图片"
          onClick={() => imgInputRef.current?.click()}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <ImageIcon className="size-3.5" />
        </button>
        <span className="mx-1 h-4 w-px bg-border" />
        <button
          type="button"
          title="加粗"
          onClick={() => insert("**", "**")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <Bold className="size-3.5" />
        </button>
        <button
          type="button"
          title="下划线"
          onClick={() => insert("<u>", "</u>")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <Underline className="size-3.5" />
        </button>
        <button
          type="button"
          title="无序列表"
          onClick={() => insert("\n- ")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <List className="size-3.5" />
        </button>
        <button
          type="button"
          title="有序列表"
          onClick={() => insert("\n1. ")}
          className="flex size-7 items-center justify-center rounded-md text-muted-foreground/70 transition-colors hover:bg-muted hover:text-foreground"
        >
          <ListOrdered className="size-3.5" />
        </button>
        <span className="mx-1 h-4 w-px bg-border" />
        <span className="text-[11px] text-muted-foreground/60">
          {words > 0 ? `${words} 字` : "Enter 发送 · Shift+Enter 换行"}
        </span>
        <div className="ml-auto flex items-center gap-2">
          {onCancel && (
            <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={onCancel}>
              取消
            </Button>
          )}
          <Button
            size="sm"
            className="h-7 gap-1"
            disabled={!value.trim()}
            onClick={onConfirmConflict ?? onSubmit}
          >
            <CornerDownLeft className="size-3.5" />
            {submitLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
