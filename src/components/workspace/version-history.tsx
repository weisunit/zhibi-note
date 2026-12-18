"use client";

import { useState } from "react";
import { History } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { useNotes, type NoteFull, type NoteMeta } from "./notes-provider";

type Version = { id: string; title: string; savedAt: string; contentMd?: string };

export function VersionHistory({ note, onRestore }: {
  note: NoteMeta;
  onRestore?: (note: NoteFull) => void;
}) {
  const { patchLocal } = useNotes();
  const [open, setOpen] = useState(false);
  const [base, setBase] = useState(note.updatedAt);
  const [list, setList] = useState<Version[]>([]);
  const [selected, setSelected] = useState<Version>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [confirm, setConfirm] = useState(false);
  const url = "/api/notes/" + note.id;

  async function load(id?: string) {
    setBusy(true);
    setError("");
    setConfirm(false);
    setSelected(undefined);
    if (!id) setList([]);
    try {
      const res = await fetch(url + "/versions" + (id ? "?version=" + id : ""));
      if (!res.ok) throw new Error();
      const { versions } = await res.json() as { versions: Version[] };
      if (id && !versions.length) throw new Error();
      if (id) setSelected(versions[0]);
      else setList(versions);
    } catch {
      setError("无法读取历史，请联网后重新打开。");
    } finally {
      setBusy(false);
    }
  }

  async function restore() {
    if (selected?.contentMd === undefined) return;
    setBusy(true);
    try {
      const res = await fetch(url, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: selected.title, contentMd: selected.contentMd, expectedUpdatedAt: base,
        }),
      });
      if (res.status === 409) {
        setError("云端已更新，未覆盖。请刷新页面核对后再试。");
        return;
      }
      if (!res.ok) throw new Error();
      const { note: restored } = await res.json() as { note: NoteFull };
      patchLocal(note.id, restored);
      onRestore?.(restored);
      setOpen(false);
    } catch {
      setError("未能确认恢复结果，请联网后刷新核对。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => {
      if (busy) return;
      setOpen(next);
      if (next) { setBase(note.updatedAt); void load(); }
    }}>
      <DialogTrigger asChild>
        <button type="button" aria-label="历史版本" title="历史版本" className="rounded-md p-1.5 text-muted-foreground hover:bg-muted">
          <History className="size-4" />
        </button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>历史版本</DialogTitle>
          <DialogDescription>保留最近 50 次修改前的标题和正文。恢复时会归档当前版本。</DialogDescription>
        </DialogHeader>
        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
        {busy && <p role="status">处理中…</p>}
        {!busy && !error && !list.length && <p className="py-6 text-center text-muted-foreground">尚无历史版本</p>}
        {list.length > 0 && (
          <div className="grid gap-3 sm:grid-cols-[11rem_1fr]">
            <div className="max-h-36 overflow-y-auto sm:max-h-80">
              {list.map(v => (
                <button key={v.id} disabled={busy} onClick={() => void load(v.id)}
                  aria-pressed={selected?.id === v.id}
                  className="block w-full rounded-lg p-2 text-left text-sm hover:bg-muted aria-pressed:bg-accent">
                  <span className="block truncate">{v.title || "无标题"}</span>
                  <span className="text-xs text-muted-foreground">{new Date(v.savedAt).toLocaleString("zh-CN")}</span>
                </button>
              ))}
            </div>
            <pre className="max-h-[36vh] min-h-28 overflow-auto rounded-lg bg-muted p-3 font-sans text-sm whitespace-pre-wrap break-all sm:max-h-80">
              {selected ? selected.contentMd || "（空白正文）" : "选择左侧版本预览原文"}
            </pre>
          </div>
        )}
        {selected && !error && (
          <div className="flex flex-wrap justify-end gap-2">
            {confirm && <Button variant="outline" onClick={() => setConfirm(false)}>取消</Button>}
            <Button disabled={busy} onClick={() => confirm ? void restore() : setConfirm(true)}>
              {confirm ? "确认替换当前标题和正文" : "恢复此版本"}
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
