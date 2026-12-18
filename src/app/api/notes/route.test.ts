import { afterAll, beforeAll, expect, it, vi } from "vitest";
import { PGlite } from "@electric-sql/pglite";
import { drizzle } from "drizzle-orm/pglite";
import { fetchNoteList } from "@/lib/note-list";
import { exportNovelMerged } from "@/lib/export";
import type { FolderMeta } from "@/components/workspace/notes-provider";
import { GET } from "./route";
import { PATCH } from "./[id]/route";

vi.mock("@/lib/auth", () => ({ hasValidSession: () => true }));
vi.mock("@/lib/db", () => ({ getDb: () => db }));

const pg = new PGlite();
const db = drizzle(pg);
const folder = "10000000-0000-4000-8000-000000000000";
beforeAll(async () => {
  await pg.exec(`
    create table notes (
      id uuid primary key default gen_random_uuid(), folder_id uuid,
      title text, content_md text, word_count int, is_public boolean, slug text,
      share_expires_at timestamptz, created_at timestamptz default now(),
      updated_at timestamptz default '2099-01-01 00:00:00.123456+00', deleted_at timestamptz
    );
    create table note_versions (
      id uuid primary key default gen_random_uuid(), note_id uuid references notes(id) on delete cascade,
      title text not null, content_md text not null, saved_at timestamptz not null
    );
    insert into notes (folder_id,title,content_md,deleted_at)
      select '${folder}', '第'||i||'章', '内容'||i,
        case when i>1001 then now() end from generate_series(1,1502) i;
  `);
}, 30000);
afterAll(() => pg.close());

function page(url: string) {
  return GET(new Request("http://localhost" + url));
}

it("跨三页合并 1001 章，保持章节顺序且不缺正文", async () => {
  const list = await fetchNoteList(false, page);
  expect(list).toHaveLength(1001);
  expect(new Set(list!.map(n => n.id)).size).toBe(1001);
  expect(list![9].title).toBe("第10章");
  expect(list![0]).not.toHaveProperty("contentMd");
  const root = { id: "book", name: "小说" } as FolderMeta;
  const body = { id: folder, name: "正文", parentId: root.id } as FolderMeta;
  const contents = new Map(list!.map((n, i) => ["/api/notes/" + n.id, "内容" + (i + 1)]));
  const download = vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:test");
  vi.stubGlobal("document", { createElement: () => ({ click() {} }) });
  vi.stubGlobal("fetch", async (url: string) => Response.json({ note: { contentMd: contents.get(url) } }));
  try {
    await exportNovelMerged(root, [root, body], list!, "txt");
    const text = await (download.mock.calls[0][0] as Blob).text();
    expect(text.match(/内容\d+/g)).toEqual([...contents.values()]);
  } finally {
    download.mockRestore();
    vi.unstubAllGlobals();
  }
});

it("回收站跨页，拒绝无效游标和不完整结果", async () => {
  const trash = await fetchNoteList(true, page);
  expect(trash).toHaveLength(501);
  expect(trash!.every(n => n.deletedAt)).toBe(true);
  expect((await page("/api/notes?after=no")).status).toBe(400);
  expect(await fetchNoteList(false, url => url.includes("after=") ? Promise.resolve(null) : page(url))).toBeNull();
});

function patch(id: string, body: object) {
  return PATCH(new Request("http://localhost/api/notes/" + id, {
    method: "PATCH", body: JSON.stringify(body),
  }), { params: Promise.resolve({ id }) });
}

it("同一版本并发提交只能成功一次，微秒时间可匹配，版本严格递增", async () => {
  const [note] = (await (await page("/api/notes")).json()).notes;
  const results = await Promise.all(["甲", "乙"].map(contentMd =>
    patch(note.id, { contentMd, expectedUpdatedAt: note.updatedAt })));
  expect(results.map(r => r.status).sort()).toEqual([200, 409]);
  const winner = (await results.find(r => r.ok)!.json()).note;
  expect(winner.updatedAt).toBe("2099-01-01T00:00:00.124Z");
  expect((await results.find(r => !r.ok)!.json()).current).toEqual(winner);
  expect((await patch(note.id, { title: "新标题", expectedUpdatedAt: winner.updatedAt })).status).toBe(200);
});

it("拒绝缺失或非法版本，保留分享接口，已删除笔记返回 404", async () => {
  const [note] = (await (await page("/api/notes")).json()).notes;
  const [deleted] = (await (await page("/api/notes?trash=1")).json()).notes;
  expect((await patch(note.id, { contentMd: "无版本" })).status).toBe(428);
  expect((await patch(note.id, { title: "错误", expectedUpdatedAt: "bad" })).status).toBe(400);
  expect((await patch(note.id, { isPublic: true })).status).toBe(200);
  expect((await patch(deleted.id, { title: "修改", expectedUpdatedAt: deleted.updatedAt })).status).toBe(404);
});

it("历史只记录成功的内容修改，恢复可撤销，最多 50 版并随永久删除清除", async () => {
  const { GET: history } = await import("./[id]/versions/route");
  const { rows: [row] } = await pg.query<{ id: string }>(
    "insert into notes(title,content_md) values ('旧标题','原文') returning id");
  const id = row.id;
  const versions = async (suffix = "") => (await (await history(
    new Request("http://localhost/versions" + suffix), { params: Promise.resolve({ id }) },
  )).json()).versions;
  let expectedUpdatedAt = "2099-01-01T00:00:00.123Z";
  async function save(change: object) {
    const res = await patch(id, { ...change, expectedUpdatedAt });
    expect(res.status).toBe(200);
    const { note } = await res.json();
    expectedUpdatedAt = note.updatedAt;
    return note;
  }
  await save({ isPublic: true });
  await save({ contentMd: "原文" });
  expect(await versions()).toHaveLength(0);
  await save({ title: "标题", contentMd: "新文" });
  expect((await patch(id, { title: "冲突", expectedUpdatedAt: "2020-01-01" })).status).toBe(409);
  const list = await versions();
  expect(list).toHaveLength(1);
  expect(list[0]).not.toHaveProperty("contentMd");
  const [old] = await versions("?version=" + list[0].id);
  expect(old.contentMd).toBe("原文");
  expect(await save(old)).toMatchObject({ title: "旧标题", contentMd: "原文", isPublic: true });
  expect((await versions())[0].title).toBe("标题");
  for (let i = 0; i < 51; i++) await save({ title: "版本" + i });
  expect(await versions()).toHaveLength(50);
  await pg.query("delete from notes where id=$1", [id]);
  expect((await pg.query("select id from note_versions where note_id=$1", [id])).rows).toHaveLength(0);
});

it("分页摘要带有全文末尾的转义链接和人物类型，不返回原文", async () => {
  await pg.query("insert into notes(title, content_md) values ($1,$2)", ["人物甲", "# 人物档案\n" + "甲".repeat(250) + "\\[\\[世界\\]\\]"]);
  const list = await fetchNoteList(false, page);
  const card = list!.find(n => n.title === "人物甲");
  expect(card).toMatchObject({ storyKind: "person", refs: [{ title: "世界" }] });
  expect(card).not.toHaveProperty("linkSource");
  expect(card).not.toHaveProperty("contentMd");
});
