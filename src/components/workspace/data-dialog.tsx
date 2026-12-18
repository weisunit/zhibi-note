"use client";

import { useEffect, useState } from "react";
import { CloudDownload, HardDrive, RefreshCw } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { enabled, editing, setOffline, SYNC } from "@/lib/offline";
import { clearDraft, listDrafts, type Draft } from "@/lib/draft-store";
import { attachmentUrls } from "@/lib/backup";
import type { OpenBackup } from "@/lib/backup-file";
import { useNotes } from "./notes-provider";

const LAST = "vn-last-download";

export function DataDialog({ close }: { close: () => void }) {
  const { refresh, patchLocal } = useNotes();
  const [cache, setCache] = useState(enabled);
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [file, setFile] = useState<OpenBackup>();
  const [history, setHistory] = useState(true);
  const [upload, setUpload] = useState(false);
  const [busy, setBusy] = useState("");
  const [message, setMessage] = useState("");
  const [last, setLast] = useState(() => {
    try { return localStorage.getItem(LAST); } catch { return null; }
  });
  useEffect(() => {
    const read = () => { void listDrafts().then(rows => setDrafts(rows.filter(d => d.pending)))
      .catch(() => setMessage("无法读取本机草稿")); };
    read();
    window.addEventListener("vn-drafts-change", read);
    return () => window.removeEventListener("vn-drafts-change", read);
  }, []);

  async function run(label: string, action: () => Promise<string>) {
    if (busy) return;
    setBusy(label);
    setMessage("");
    try {
      setMessage(await action());
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "操作失败，请重试。");
    } finally { setBusy(""); }
  }

  async function download() {
    const { downloadBackup } = await import("@/lib/backup-file");
    const { data, missing } = await downloadBackup(history);
    setLast(data.exportedAt);
    try { localStorage.setItem(LAST, data.exportedAt); } catch {}
    return `已生成 ${data.notes.length} 篇笔记的 ZIP。` +
      (missing ? `${missing} 个附件未下载，仅保留原链接。` : "请妥善保管备份文件。");
  }

  async function copy(draft: Draft) {
    if (editing.has(draft.noteId)) return "请先在编辑器中完成编辑或处理冲突。";
    const res = await fetch("/api/notes", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title: (draft.title || "本地稿").slice(0, 195) + "（副本）", contentMd: draft.contentMd }),
    });
    if (!res.ok) return "另存失败，本地稿已保留。";
    await clearDraft(draft);
    const current = await fetch("/api/notes/" + draft.noteId);
    if (current.ok) patchLocal(draft.noteId, (await current.json()).note);
    await refresh();
    return "已另存到普通笔记根目录。";
  }

  const data = file?.data;
  return (
    <Dialog open onOpenChange={open => { if (!open && !busy) close(); }}>
      <DialogContent className="max-h-[88dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>离线与备份</DialogTitle>
          <DialogDescription>本机存储仅适合私人设备。退出浏览器后数据仍会保留。</DialogDescription>
        </DialogHeader>
        <fieldset disabled={!!busy} className="min-w-0 space-y-4 text-sm">
          <section className="space-y-2">
            <label className="flex items-center gap-2 font-medium">
              <HardDrive className="size-4" />离线阅读与编辑
              <Switch className="ml-auto" checked={cache} onCheckedChange={value => void run("更新缓存", async () => {
                await setOffline(value);
                setCache(value);
                return value ? "已开启。请联网打开需要离线编辑的笔记。" : "已清除离线阅读缓存，未同步草稿仍会保留。";
              })} />
            </label>
            <p className="text-xs leading-relaxed text-muted-foreground">
              开启后在此浏览器保存目录和已读正文。请先联网进入编辑器加载资源。草稿独立保存在本机，应用打开时联网自动同步。
            </p>
            <div className="flex items-center justify-between">
              <span>待同步 · {drafts.length} 篇</span>
              <Button size="sm" variant="outline" onClick={() => window.dispatchEvent(new Event(SYNC))}>
                <RefreshCw className="size-3.5" />立即同步
              </Button>
            </div>
            {drafts.map(d => (
              <details key={d.noteId} className="rounded-lg bg-muted p-2">
                <summary className="cursor-pointer truncate">{d.title || "无标题"} · {new Date(d.savedAt).toLocaleString("zh-CN")}</summary>
                <pre className="my-2 max-h-36 overflow-auto whitespace-pre-wrap break-all">{d.contentMd}</pre>
                <p className="mb-2 text-xs">有冲突时可另存为私有笔记，成功后停止重试原稿。</p>
                <Button size="sm" variant="outline" onClick={() => void run("另存中", () => copy(d))}>另存为新笔记</Button>
              </details>
            ))}
          </section>
          <section className="space-y-2 border-t pt-4">
            <h3 className="font-medium">云端数据备份</h3>
            <p className="text-xs leading-relaxed text-muted-foreground">
              包含笔记、文件夹、回收站和可下载的 Blob 附件。请先同步本地稿。ZIP 未加密。
            </p>
            <label className="block text-xs"><input type="checkbox" checked={history}
              onChange={e => setHistory(e.target.checked)} /> 包含历史版本（较大时可取消）</label>
            <Button variant="outline" onClick={() => void run("正在打包…", download)}>
              <CloudDownload className="size-4" />下载备份
            </Button>
            <p className="text-xs text-muted-foreground">本机上次生成 · {last ? new Date(last).toLocaleString("zh-CN") : "暂无记录"}</p>
          </section>
          <section className="space-y-2 border-t pt-4">
            <h3 className="font-medium">从备份恢复</h3>
            <p className="text-xs text-muted-foreground">选择可信的执笔 ZIP、GitHub 备份仓库 ZIP 或导出 JSON。</p>
            <input type="file" accept=".zip,.json" aria-label="选择备份文件" className="block w-full text-xs file:mr-2 file:rounded-md file:bg-muted file:px-3 file:py-2"
              onChange={e => {
                const selected = e.target.files?.[0];
                e.target.value = "";
                if (!selected) return;
                setFile(undefined);
                setUpload(false);
                void run("校验中…", async () => {
                  const { openBackup } = await import("@/lib/backup-file");
                  setFile(await openBackup(selected));
                  return "";
                });
              }} />
            {file && data && (
              <div className="space-y-2 rounded-lg bg-muted p-3 text-xs leading-relaxed">
                <p>{new Date(data.exportedAt).toLocaleString("zh-CN")} · {data.folders.length} 个文件夹 · {data.notes.length} 篇（已删除 {data.notes.filter(n => n.deletedAt).length} 篇）</p>
                <p>{data.versions?.length ?? 0} 条历史 · 附件已打包 {file.assets.size} / {attachmentUrls(data).length}</p>
                <p>将新增私有副本，日记并入时间流，回收站重新保留 30 天。现有内容不变，重复导入会产生副本。</p>
                {file.assets.size > 0 && <label className="block"><input type="checkbox" checked={upload}
                  onChange={e => setUpload(e.target.checked)} /> 重新上传附件到公开 Blob 并替换链接（占用空间，导入失败也可能留下文件）</label>}
                <Button size="sm" onClick={() => void run("恢复中…", async () => {
                  const { restoreBackup } = await import("@/lib/backup-file");
                  const result = await restoreBackup(file, upload);
                  setFile(undefined);
                  await refresh();
                  return `已恢复 ${result.notes} 篇、${result.folders} 个文件夹和 ${result.versions} 条历史。`;
                })}>确认导入副本</Button>
              </div>
            )}
          </section>
        </fieldset>
        {(busy || message) && <p role="status" className="text-sm">{busy || message}</p>}
      </DialogContent>
    </Dialog>
  );
}
