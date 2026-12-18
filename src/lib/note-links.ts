import { unified } from "unified";
import remarkParse from "remark-parse";
import remarkGfm from "remark-gfm";
import type { Root, RootContent, Text, Link } from "mdast";
import { NOVEL_KIND } from "./novel";
import type { FolderMeta, NoteMeta } from "@/components/workspace/notes-provider";

const parser = unified().use(remarkParse).use(remarkGfm);
const wiki = /\[\[([^\[\]|\n]{1,200})(?:\|([^\[\]|\n]+))?\]\]/g;
const stable = /^#note-([0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12})$/i;
export const WIKI = "#vn-wiki/";
export function stableId(url: string) {
  return stable.exec(url)?.[1].toLowerCase();
}
export function linkMarkdown(note: Pick<NoteMeta, "title" | "id">) {
  const name = (note.title.trim() || "无标题").replace(/[\r\n]/g, " ").replace(/[\\[\]*_`]/g, "\\$&");
  return `[${name}](#note-${note.id})`;
}

// 共用 Markdown 语法树，行内代码、围栏、图片和普通链接内部不产生引用。
function walk(node: Root | RootContent, text: (node: Text) => void, link?: (node: Link) => void) {
  if (node.type === "text") text(node);
  else if (node.type === "link") link?.(node);
  else if ("children" in node && node.type !== "linkReference") {
    for (const child of node.children) walk(child, text, link);
  }
}

export type NoteRef = { id: string } | { title: string };
export function noteRefs(md: string): NoteRef[] {
  if (!md.includes("#note-") && !/\[\\?\[/.test(md)) return [];
  const refs = new Map<string, NoteRef>();
  walk(parser.parse(md), node => {
    for (const m of node.value.matchAll(wiki)) {
      const title = m[1].trim();
      if (title) refs.set("title:" + title, { title });
    }
  }, node => {
    const id = stableId(node.url);
    if (id) refs.set(id, { id });
  });
  return [...refs.values()];
}

const tagPattern = /(?<![\p{L}\p{N}_/])#([\p{L}\p{N}_\p{M}/-]+)/gu;

export function memoTags(md: string) {
  const tags = new Set<string>();
  if (md.includes("#")) walk(parser.parse(md), node => {
    for (const m of node.value.matchAll(tagPattern)) tags.add(m[0]);
  });
  return [...tags];
}

export function remarkWiki() { return inlineLinks(wiki, WIKI); }
export function remarkTags() { return inlineLinks(tagPattern, "#vn-tag/"); }

function inlineLinks(pattern: RegExp, prefix: string) {
  return (tree: Root) => {
    function visit(node: Root | RootContent) {
      if (!("children" in node) || node.type === "link" || node.type === "linkReference") return;
      const children: RootContent[] = [];
      for (const child of node.children) {
        if (child.type !== "text") {
          visit(child);
          children.push(child);
          continue;
        }
        let offset = 0;
        for (const m of child.value.matchAll(pattern)) {
          const title = pattern === wiki ? m[1].trim() : m[0];
          if (!title) continue;
          if (m.index > offset) children.push({ type: "text", value: child.value.slice(offset, m.index) });
          children.push({ type: "link", url: prefix + encodeURIComponent(title),
            children: [{ type: "text", value: m[2]?.trim() || title }] });
          offset = m.index + m[0].length;
        }
        if (offset < child.value.length) children.push({ type: "text", value: child.value.slice(offset) });
      }
      node.children = children;
    }
    visit(tree);
  };
}

// 恢复为副本时只改真实链接的目标，保持 Markdown 原文、示例代码和标签不变。
export function remapLinks(md: string, ids: ReadonlyMap<string, string>) {
  if (!md.includes("#note-")) return md;
  const edits: [number, string][] = [];
  walk(parser.parse(md), () => {}, node => {
    const id = stableId(node.url);
    const next = id && ids.get(id);
    if (!next || !node.position) return;
    const start = node.position.start.offset!;
    const index = md.slice(start, node.position.end.offset).lastIndexOf(node.url);
    if (index >= 0) edits.push([start + index + 6, next]);
  });
  for (const [at, next] of edits.reverse()) md = md.slice(0, at) + next + md.slice(at + 36);
  return md;
}

const key = (title: string) => title.trim().normalize().toLowerCase();
export function buildLinks(notes: NoteMeta[], folders: Pick<FolderMeta, "id" | "kind" | "parentId">[] = []) {
  const paths = new Map(folders.map(f => [f.id, f]));
  function bookOf(n: NoteMeta) {
    let folder = n.folderId ? paths.get(n.folderId) : undefined;
    for (let i = 0; folder && i < paths.size; i++) {
      if (folder.kind === NOVEL_KIND) return folder.id;
      folder = folder.parentId ? paths.get(folder.parentId) : undefined;
    }
  }
  const live = notes.filter(n => !n.deletedAt);
  const byId = new Map(live.map(n => [n.id, n]));
  const titles = new Map<string, NoteMeta[]>();
  for (const n of live) {
    if (!n.title.trim()) continue;
    const name = key(n.title);
    if (!titles.has(name)) titles.set(name, []);
    titles.get(name)!.push(n);
  }
  function resolve(ref: NoteRef, source: NoteMeta): NoteMeta[] {
    if ("id" in ref) {
      const note = byId.get(ref.id);
      return note ? [note] : [];
    }
    const candidates = titles.get(key(ref.title)) ?? [];
    if (candidates.length < 2) return candidates;
    const local = candidates.filter(n => n.folderId === source.folderId);
    if (local.length) return local;
    const book = bookOf(source);
    const inBook = book ? candidates.filter(n => bookOf(n) === book) : [];
    return inBook.length ? inBook : candidates;
  }
  const incoming = new Map<string, NoteMeta[]>();
  for (const source of live) {
    const seen = new Set([source.id]);
    for (const ref of source.refs ?? noteRefs(source.contentMd ?? "")) {
      const targets = resolve(ref, source);
      if (targets.length !== 1 || seen.has(targets[0].id)) continue;
      const id = targets[0].id;
      seen.add(id);
      if (!incoming.has(id)) incoming.set(id, []);
      incoming.get(id)!.push(source);
    }
  }
  return { resolve, incoming };
}
