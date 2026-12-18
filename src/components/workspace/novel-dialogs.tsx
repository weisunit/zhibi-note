"use client";

import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Input } from "@/components/ui/input";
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
import { type FolderMeta } from "@/components/workspace/notes-provider";

/** 新建小说向导：名称 + 简介 + 预估字数 */
export function CreateNovelDialog({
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
export function EditNovelDialog({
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
export function SimpleDialog({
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
