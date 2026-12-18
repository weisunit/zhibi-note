import type { FolderMeta, NoteMeta } from "@/components/workspace/notes-provider";
import { chapterNum, collectSubtreeIds, findBodyFolder } from "@/lib/novel";
import { mdToTxt } from "@/lib/md-to-txt";

/** 文件名安全化：去非法字符，避免跨平台问题 */
function sanitize(name: string): string {
  const cleaned = name
    .replace(/[\\/:*?"<>|\n\r\t]/g, "-")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return cleaned || "无标题";
}

export function downloadBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 导出失败提示：返回 true 表示应中止导出（会话过期全空文件无意义） */
function alertExportIssue(unauthorized: boolean, failed: number): boolean {
  if (unauthorized) {
    alert("登录已过期，请重新登录后再导出");
    return true;
  }
  if (failed > 0) {
    alert(`有 ${failed} 篇内容拉取失败，导出文件中对应部分为空，可稍后重试`);
  }
  return false;
}

/** 列表已瘦身不携带全文：导出前按需拉取单篇内容（小并发避免请求风暴）。
 * 不再静默吞失败：返回拉取结果与失败统计，由调用方决定中止或提示（P1-13）。 */
async function fetchContents(
  ids: string[],
): Promise<{
  contents: Map<string, string>;
  failed: number;
  unauthorized: boolean;
}> {
  const contents = new Map<string, string>();
  let failed = 0;
  let unauthorized = false;
  const CONCURRENCY = 5;
  let cursor = 0;
  await Promise.all(
    Array.from({ length: Math.min(CONCURRENCY, ids.length) }, async () => {
      while (cursor < ids.length) {
        const id = ids[cursor++];
        try {
          const res = await fetch(`/api/notes/${id}`);
          if (res.status === 401) {
            unauthorized = true;
            continue;
          }
          if (!res.ok) {
            failed++;
            continue;
          }
          const { note } = (await res.json()) as { note: NoteMeta };
          contents.set(id, note.contentMd ?? "");
        } catch {
          failed++;
        }
      }
    }),
  );
  return { contents, failed, unauthorized };
}

/** 单篇笔记导出为 .md */
export async function downloadNote(note: NoteMeta) {
  let contentMd = note.contentMd;
  if (contentMd === undefined) {
    const { contents, failed, unauthorized } = await fetchContents([note.id]);
    if (alertExportIssue(unauthorized, failed)) return;
    contentMd = contents.get(note.id) ?? "";
  }
  const blob = new Blob([contentMd], {
    type: "text/markdown;charset=utf-8",
  });
  downloadBlob(blob, `${sanitize(note.title || "无标题")}.md`);
}

/** 收集子孙文件夹 id（父先子后，保证路径构建顺序） */
function descendantsInOrder(
  all: { id: string; parentId: string | null }[],
  rootId: string,
): string[] {
  const byParent = new Map<string | null, string[]>();
  all.forEach((f) => {
    const arr = byParent.get(f.parentId) ?? [];
    arr.push(f.id);
    byParent.set(f.parentId, arr);
  });
  const result: string[] = [];
  const walk = (id: string) => {
    result.push(id);
    (byParent.get(id) ?? []).forEach(walk);
  };
  walk(rootId);
  return result;
}

/**
 * 文件夹导出为 zip：目录结构与嵌套层级一致，同目录重名自动加序号。
 * 全文按需拉取后打包。
 */
export async function downloadFolderZip(
  folder: FolderMeta,
  allNotes: NoteMeta[],
  allFolders: FolderMeta[],
) {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  const ids = descendantsInOrder(allFolders, folder.id);
  const idSet = new Set(ids);

  // folderId → zip 内目录路径
  const pathOf = new Map<string, string>();
  const byId = new Map(allFolders.map((f) => [f.id, f]));
  for (const id of ids) {
    if (id === folder.id) {
      pathOf.set(id, sanitize(folder.name));
      continue;
    }
    const f = byId.get(id)!;
    const parentPath = f.parentId ? pathOf.get(f.parentId) ?? "" : "";
    pathOf.set(
      id,
      parentPath ? `${parentPath}/${sanitize(f.name)}` : sanitize(f.name),
    );
  }

  // 同目录重名去重
  const seen = new Map<string, number>();
  const uniqueName = (dir: string, base: string) => {
    const key = `${dir}/${base}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n === 1 ? base : `${base}(${n})`;
  };

  const notesInFolder = allNotes.filter(
    (n) => n.folderId && idSet.has(n.folderId),
  );
  const { contents, failed, unauthorized } = await fetchContents(
    notesInFolder.map((n) => n.id),
  );
  if (alertExportIssue(unauthorized, failed)) return;

  for (const n of notesInFolder) {
    const dir = pathOf.get(n.folderId!) ?? sanitize(folder.name);
    const name = uniqueName(dir, sanitize(n.title || "无标题"));
    zip.file(`${dir}/${name}.md`, contents.get(n.id) ?? "");
  }

  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, `${sanitize(folder.name)}.zip`);
}

/**
 * 小说整本书导出为 zip：内部统一 txt（正文/大纲/设定/参考资料全转纯文本），
 * 目录结构与小说结构一致，阅读器直接可读。
 */
export async function downloadNovelZip(
  root: FolderMeta,
  allFolders: FolderMeta[],
  allNotes: NoteMeta[],
) {
  const JSZip = (await import("jszip")).default;
  const zip = new JSZip();

  const ids = collectSubtreeIds(
    allFolders.map((f) => ({ id: f.id, parentId: f.parentId })),
    root.id,
  );
  const subFolders = allFolders.filter((f) => ids.has(f.id) && f.id !== root.id);

  // 子文件夹路径（根目录一层：正文/大纲/...）
  const pathOf = new Map<string, string>();
  for (const f of subFolders) {
    pathOf.set(f.id, sanitize(f.name));
  }

  // 同目录重名去重
  const seen = new Map<string, number>();
  const uniqueName = (dir: string, base: string) => {
    const key = `${dir}/${base}`;
    const n = (seen.get(key) ?? 0) + 1;
    seen.set(key, n);
    return n === 1 ? base : `${base}(${n})`;
  };

  const notesIn = allNotes.filter(
    (n) => n.folderId && ids.has(n.folderId),
  );
  const { contents, failed, unauthorized } = await fetchContents(
    notesIn.map((n) => n.id),
  );
  if (alertExportIssue(unauthorized, failed)) return;

  for (const n of notesIn) {
    const dir = pathOf.get(n.folderId!) ?? sanitize(root.name);
    const name = uniqueName(dir, sanitize(n.title || "无标题"));
    zip.file(`${dir}/${name}.txt`, mdToTxt(contents.get(n.id) ?? ""));
  }

  const blob = await zip.generateAsync({ type: "blob" });
  downloadBlob(blob, `${sanitize(root.name)}.zip`);
}

/**
 * 小说正文合并导出：章节按编号升序（001→N）合并为单个文件。
 * format=md 保留 Markdown（每章标题转 #），format=txt 走纯文本口径。
 */
export async function exportNovelMerged(
  root: FolderMeta,
  allFolders: FolderMeta[],
  allNotes: NoteMeta[],
  format: "txt" | "md",
) {
  const body = findBodyFolder(root.id, allFolders);
  if (!body) throw new Error("未找到正文文件夹");
  const chapters = allNotes
    .filter((n) => n.folderId === body.id)
    .sort(
      (a, b) =>
        (chapterNum(a.title) ?? Number.MAX_SAFE_INTEGER) -
        (chapterNum(b.title) ?? Number.MAX_SAFE_INTEGER),
    );
  const { contents, failed, unauthorized } = await fetchContents(
    chapters.map((c) => c.id),
  );
  if (alertExportIssue(unauthorized, failed)) return;
  const parts = chapters.map((c) => {
    const title = c.title.trim() || "无标题";
    const content = contents.get(c.id) ?? "";
    return format === "md"
      ? `# ${title}\n\n${content}`
      : // txt 分支同样走 mdToTxt，与 zip 导出口径一致（P1-11）
        `${title}\n\n${mdToTxt(content)}`;
  });
  const doc = parts.join("\n\n\n");
  const blob =
    format === "md"
      ? new Blob([doc], { type: "text/markdown;charset=utf-8" })
      : new Blob([doc], { type: "text/plain;charset=utf-8" });
  downloadBlob(blob, `${sanitize(root.name)}（合并）.${format}`);
}
