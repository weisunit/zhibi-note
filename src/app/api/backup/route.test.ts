import { gzipSync, gunzipSync } from "node:zlib";
import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import JSZip from "jszip";
import { ensureSchema } from "@/lib/db/bootstrap";
import { validateSnapshot } from "@/lib/backup";
import { openBackup, restoreBackup } from "@/lib/backup-file";
import { GET, POST } from "./route";
import { POST as create } from "../notes/route";

vi.mock("@/lib/auth", () => ({ hasValidSession: (req: Request) => req.headers.has("x-test") }));
vi.mock("@/lib/db", () => ({ getDb: () => db }));
const pg = new PGlite();
const db = drizzle(pg);
const url = "http://localhost/api/backup";
const headers = { "x-test": "1" };
const snapshot = async () => validateSnapshot(await (await GET(new Request(url, { headers }))).json());
const restore = (data: unknown) => POST(new Request(url, {
  method: "POST", headers: { ...headers, "Content-Type": "application/gzip" }, body: gzipSync(JSON.stringify(data)),
}));

beforeAll(async () => {
  await ensureSchema();
  await pg.exec(`
    insert into folders(name,kind,meta) values ('日记','memo',null),('书','novel','{"intro":"简介"}');
    insert into folders(name,parent_id) select '正文',id from folders where name='书';
    insert into notes(folder_id,title,content_md,is_public,slug)
      select id,'第1章','原始内容',true,'abc' from folders where name='正文';
    insert into note_versions(note_id,title,content_md,saved_at)
      select id,'草稿','原始历史',now() from notes;
    insert into notes(folder_id,title,content_md)
      select id,'','今天' from folders where name='日记';
    insert into notes(title,deleted_at) values ('已删', '2020-01-01');
  `);
}, 30000);
afterAll(() => pg.close());

it("备份读写均要求有效会话", async () => {
  expect((await GET(new Request(url))).status).toBe(401);
  expect((await POST(new Request(url, { method: "POST" }))).status).toBe(401);
});

it("ZIP 经浏览器压缩、恢复后保留目录、回收站和历史，复用日记并关闭分享", async () => {
  const before = await snapshot();
  expect(before.notes).toHaveLength(3);
  const zip = new JSZip();
  zip.file("snapshot.json", JSON.stringify(before));
  const file = new File([await zip.generateAsync({ type: "arraybuffer" })], "执笔.zip");
  const opened = await openBackup(file);
  vi.stubGlobal("fetch", async (_url: string, options: RequestInit) => {
    const request = new Request(url, options);
    request.headers.set("x-test", "1");
    return POST(request);
  });
  try {
    expect(await restoreBackup(opened, false)).toEqual({ folders: 2, notes: 3, versions: 1 });
  } finally { vi.unstubAllGlobals(); }
  const after = await snapshot();
  expect(after.notes).toHaveLength(6);
  expect(after.folders.filter(f => f.kind === "memo")).toHaveLength(1);
  const copies = after.notes.filter(n => !before.notes.some(old => old.id === n.id));
  const chapter = copies.find(n => n.title === "第1章")!;
  const body = after.folders.find(f => f.id === chapter.folderId)!;
  expect(body.name).toBe("正文");
  expect(after.folders.find(f => f.id === body.parentId)?.meta).toEqual({ intro: "简介" });
  expect(after.versions?.find(v => v.noteId === chapter.id)?.contentMd).toBe("原始历史");
  expect(Date.parse(copies.find(n => n.title === "已删")!.deletedAt!)).toBeGreaterThan(Date.now() - 60000);
  expect((await pg.query("select id from notes where is_public")).rows).toHaveLength(1);
});

it("拒绝损坏的目录或重复 ID，数据库不产生半份副本", async () => {
  const data = await snapshot();
  data.folders[0].parentId = data.folders[0].id;
  expect((await restore(data)).status).toBe(400);
  data.folders[0].parentId = null;
  data.notes.push(data.notes[0]);
  expect((await restore(data)).status).toBe(400);
  expect((await snapshot()).notes).toHaveLength(data.notes.length - 1);
});

it("支持 GitHub 镜像 ZIP 的子目录、旧版路径和 Markdown 正文", async () => {
  const data = await snapshot();
  const entry = data.notes.find(n => n.title === "第1章")!;
  const folder = data.folders.find(f => f.id === entry.folderId)!;
  const path = "notes/书/正文/第1章.md";
  const zip = new JSZip();
  zip.file("repo-main/manifest.json", JSON.stringify({
    exportedAt: data.exportedAt, folders: data.folders.filter(f => f.id === folder.id || f.id === folder.parentId),
    notes: { active: [{ id: entry.id, title: entry.title, path, folder: "书/正文" }], trashed: [] },
  }));
  zip.file("repo-main/" + path, `---\nid: ${entry.id}\ncreated: ${entry.createdAt}\nupdated: ${entry.updatedAt}\n---\n**正文**`);
  const file = new File([await zip.generateAsync({ type: "arraybuffer" })], "repo.zip");
  expect((await openBackup(file)).data.notes[0]).toMatchObject({ folderId: folder.id, contentMd: "**正文**" });
});

it("断网创建用相同 ID 重放时不重复插入", async () => {
  const id = crypto.randomUUID();
  const retry = () => create(new Request(url, { headers, method: "POST", body: JSON.stringify({ id, title: "离线" }) }));
  expect((await retry()).status).toBe(201);
  expect((await retry()).status).toBe(409);
  expect((await snapshot()).notes.filter(n => n.id === id)).toHaveLength(1);
});

it("可单独导出当前内容并 gzip 传输，数据库历史保持不变", async () => {
  const response = await GET(new Request(url + "?history=0&gzip=1", { headers }));
  expect(response.headers.get("Content-Encoding")).toBe("gzip");
  const data = JSON.parse(gunzipSync(Buffer.from(await response.arrayBuffer())).toString());
  expect(data.versions).toEqual([]);
  expect(data.notes.length).toBeGreaterThan(0);
  expect((await snapshot()).versions!.length).toBeGreaterThan(0);
});

it("用户选择重新上传后，只替换备份中的附件链接并同步历史", async () => {
  const data = await snapshot();
  const old = "https://demo.public.blob.vercel-storage.com/photo.png";
  const next = "https://other.public.blob.vercel-storage.com/restored.png";
  const note = data.notes[0];
  note.contentMd = `![](${old}) ![](${old}.jpg)`;
  data.versions = [{ title: note.title, noteId: note.id, savedAt: note.createdAt, contentMd: old }];
  const zip = new JSZip();
  zip.file("snapshot.json", JSON.stringify({ ...data, assets: { [old]: "assets/1.png" } }));
  zip.file("assets/1.png", "test");
  const file = new File([await zip.generateAsync({ type: "arraybuffer" })], "snapshot.zip");
  const opened = await openBackup(file);
  expect(opened.assets.size).toBe(1);
  let uploads = 0;
  vi.stubGlobal("fetch", async (path: string, options: RequestInit) => {
    if (path === "/api/upload") {
      uploads++;
      return Response.json({ url: next });
    }
    const request = new Request(url, options);
    const restored = JSON.parse(gunzipSync(Buffer.from(await request.arrayBuffer())).toString());
    expect(restored.notes[0].contentMd).toBe(`![](${next}) ![](${old}.jpg)`);
    expect(restored.versions[0].contentMd).toBe(next);
    return Response.json({});
  });
  try {
    await restoreBackup(opened, true);
    expect(uploads).toBe(1);
  } finally { vi.unstubAllGlobals(); }
});

it("恢复正文和历史中的笔记链接都指向新副本", async () => {
  const data = await snapshot();
  const [a,b] = data.notes;
  a.title = "引用来源";
  b.title = "引用目标";
  a.contentMd = "[目标](#note-" + b.id + ")";
  data.versions = [{ title: a.title, noteId: a.id, savedAt: a.createdAt, contentMd: a.contentMd }];
  expect((await restore(data)).ok).toBe(true);
  const after = await snapshot();
  const source = after.notes.find(n => n.title === a.title)!;
  const target = after.notes.find(n => n.title === b.title)!;
  expect(target.id).not.toBe(b.id);
  expect(source.contentMd).toBe("[目标](#note-" + target.id + ")");
  expect(after.versions!.find(v => v.noteId === source.id)?.contentMd).toBe(source.contentMd);
});
