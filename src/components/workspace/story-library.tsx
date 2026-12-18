"use client";

import { useState } from "react";
import { Globe, Trash2, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { formatStory, parseStory, storyCategories, storyFields, storyKind, type StoryKind } from "@/lib/story";
import { linkMarkdown } from "@/lib/note-links";
import { editing, enqueue, LOCAL } from "@/lib/offline";
import { getDraft } from "@/lib/draft-store";
import { useNotes, type FolderMeta, type NoteFull, type NoteMeta } from "./notes-provider";

type Props = { root: FolderMeta; items: NoteMeta[] };
type Form = { original?: NoteFull; name: string; values: string[] };
const kindOf = (n: NoteMeta) => n.storyKind ?? storyKind(n.contentMd ?? "");

export function StoryLibrary({ root, items }: Props) {
  return <div className="flex gap-1 px-3 py-1">
    <Library root={root} items={items} kind="person" />
    <Library root={root} items={items} kind="world" />
  </div>;
}

function Library({ root, items, kind }: Props & { kind: StoryKind }) {
  const { folders, select, deleteNote, createNote, addFolder, loadFull, links, patchLocal } = useNotes();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [form, setForm] = useState<Form>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [copy, setCopy] = useState(false);
  const [dirty, setDirty] = useState(false);
  const label = kind === "person" ? "人物卡" : "世界观";
  const fields = storyFields[kind];
  const cards = items.filter(n => kindOf(n) === kind);
  const template = items.find(n => n.title === label && !kindOf(n) &&
    folders.some(f => f.id === n.folderId && f.parentId === root.id && f.name === "设定"));
  const filtered = cards.filter(n => (n.title + " " + n.excerpt).toLowerCase().includes(query.trim().toLowerCase()));
  const Icon = kind === "person" ? Users : Globe;

  function reset() {
    setForm(undefined);
    setDirty(false);
    setError("");
    setCopy(false);
    setQuery("");
  }
  function canLeave() {
    return !busy && (!dirty || window.confirm("放弃未保存的修改？"));
  }
  async function remove(n: NoteMeta) {
    const refs = links.incoming.get(n.id)?.length ?? 0;
    if (!window.confirm("将「" + n.title + "」移入回收站？" + (refs ? "有 " + refs + " 篇内容引用了此条目。" : ""))) return;
    setBusy(true);
    setError("");
    try {
      if (editing.has(n.id) || await getDraft(n.id)) return setError("请先保存并同步该条目的草稿。");
      if (!await deleteNote(n.id)) throw new Error();
    } catch { setError("未能移入回收站，请联网后重试。"); }
    finally { setBusy(false); }
  }
  async function edit(id: string) {
    setBusy(true);
    setError("");
    try {
      const original = await loadFull(id);
      if (!original) throw new Error();
      const values = parseStory(kind, original.contentMd);
      if (!values) return setError("此条目的字段结构已更改，请点击标题查看或编辑原文。");
      setForm({ original, name: original.title, values });
    } catch { setError("无法读取条目，请检查网络或离线缓存。"); }
    finally { setBusy(false); }
  }
  function change(i: number, value: string) {
    if (!form) return;
    setDirty(true);
    setForm({ ...form, values: form.values.map((v, j) => i === j ? value : v) });
  }
  async function save() {
    if (!form || busy) return;
    const { original, values } = form;
    const title = form.name.trim();
    if (!title) return setError("请填写名称。");
    if (cards.some(n => n.id !== original?.id && n.title.trim().toLowerCase() === title.toLowerCase()))
      return setError("本书已有同名条目，请换个名称。");
    let contentMd;
    try { contentMd = formatStory(kind, values); }
    catch (e) { return setError((e as Error).message); }
    setBusy(true);
    setError("");
    try {
      if (!original) {
        const folder = folders.find(f => f.parentId === root.id && f.name === "设定") ?? await addFolder("设定", root.id);
        if (!folder || !await createNote(folder.id, title, contentMd, false)) throw new Error();
      } else {
        const draft = await getDraft(original.id);
        if (editing.has(original.id) || (draft && (!draft.pending || draft.contentMd !== original.contentMd || draft.title !== original.title))) {
          setCopy(true);
          return setError("原文仍在编辑或有其他草稿，请先处理原文，或将修改另存为新条目。");
        }
        const res = !draft && navigator.onLine && original.updatedAt !== LOCAL ? await fetch("/api/notes/" + original.id, {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title, contentMd, expectedUpdatedAt: original.updatedAt }),
        }).catch(() => null) : null;
        if (!res) {
          await enqueue({ ...original, title, contentMd });
          patchLocal(original.id, { title, contentMd });
        } else if (res.status === 409) {
          patchLocal(original.id, (await res.json()).current);
          setCopy(true);
          return setError("原文已更新，修改尚未保存。可另存为副本，或返回列表重新编辑。");
        } else if (res.ok) patchLocal(original.id, (await res.json()).note);
        else throw new Error();
      }
      reset();
    } catch { setError("保存失败，请检查网络和本地存储后重试。"); }
    finally { setBusy(false); }
  }

  return <Dialog open={open} onOpenChange={v => {
    if (!v && !canLeave()) return;
    reset();
    setOpen(v);
  }}>
    <DialogTrigger asChild>
      <Button variant="outline" size="sm" className="min-w-0 flex-1 text-xs"><Icon />{label} {cards.length}</Button>
    </DialogTrigger>
    <DialogContent className="max-h-[88dvh] grid-cols-1 overflow-y-auto p-4 sm:max-w-2xl sm:p-6">
      <DialogHeader>
        <DialogTitle>{root.name} · {label}</DialogTitle>
        <DialogDescription>新条目保存在本书「设定」中。点击标题查看原文和引用，可在下方管理条目。</DialogDescription>
      </DialogHeader>
      {!form ? <>
        <div className="flex gap-2">
          <Input placeholder="搜索名称、分类或摘要" value={query} onChange={e => setQuery(e.target.value)} />
          <Button disabled={busy} onClick={() => {
            setError("");
            setForm({ name: "", values: fields.map((_, i) => i ? "" : storyCategories[kind][0]) });
          }}>新建{label}</Button>
        </div>
        {template && <button className="text-left text-xs text-muted-foreground underline" disabled={busy}
          onClick={() => { setOpen(false); select(template.id); }}>打开原有《{label}》笔记</button>}
        {!filtered.length && <p className="py-6 text-center text-sm text-muted-foreground">{cards.length ? "没有匹配的条目" : "还没有" + label + "条目"}</p>}
        {filtered.map(n => <div key={n.id} className="flex items-center gap-1 rounded-xl border p-2 sm:gap-3">
          <button className="min-w-0 flex-1 text-left" disabled={busy} onClick={() => { setOpen(false); select(n.id); }}>
            <strong className="block truncate">{n.title}</strong>
            <span className="line-clamp-2 text-xs text-muted-foreground">{n.excerpt}</span>
          </button>
          <span className="text-xs text-muted-foreground">{links.incoming.get(n.id)?.length ?? 0} 引用</span>
          <Button variant="secondary" size="sm" disabled={busy} onClick={() => void edit(n.id)}>编辑</Button>
          <Button size="icon" variant="ghost" aria-label={"删除" + n.title} disabled={busy} onClick={() => void remove(n)}><Trash2 /></Button>
        </div>)}
      </> : <fieldset disabled={busy} className="space-y-3 text-sm">
        <label className="block">名称<Input value={form.name} onChange={e => { setDirty(true); setForm({ ...form, name: e.target.value }); }} /></label>
        {fields.map((field, i) => <div key={field}>
          <label className="block">{field}
            {i === 0 ? <select className="block w-full rounded-md border bg-background p-2" value={form.values[i]} onChange={e => change(i, e.target.value)}>
              {[...new Set([...storyCategories[kind], form.values[i]])].map(v => <option key={v}>{v}</option>)}
            </select> : <textarea className="block w-full rounded-md border bg-background p-2" rows={2}
              value={form.values[i]} onChange={e => change(i, e.target.value)} />}
          </label>
          {i === fields.length - 2 && <select aria-label="关联本书条目" className="max-w-full bg-background text-xs text-primary" value="" onChange={e => {
            const target = items.find(n => n.id === e.target.value);
            if (target) change(i, [form.values[i], linkMarkdown(target)].filter(Boolean).join("\n\n"));
          }}>
            <option value="">＋ 关联本书条目</option>
            {items.filter(n => kindOf(n) && n.id !== form.original?.id).map(n => <option key={n.id} value={n.id}>{kindOf(n) === "person" ? "人物" : "世界观"} · {n.title}</option>)}
          </select>}
        </div>)}
        <div className="flex flex-wrap justify-end gap-2">
          {copy && <Button variant="secondary" onClick={() => {
            setForm({ ...form, original: undefined, name: form.name + "（副本）" });
            setDirty(true); setCopy(false); setError("");
          }}>转为新条目</Button>}
          <Button variant="outline" onClick={() => { if (canLeave()) reset(); }}>返回列表</Button>
          <Button onClick={() => void save()}>{busy ? "保存中…" : "保存"}</Button>
        </div>
      </fieldset>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </DialogContent>
  </Dialog>;
}
