import { randomUUID } from "node:crypto";
import { gunzipSync, gzipSync } from "node:zlib";
import { and, eq, isNull, sql } from "drizzle-orm";
import { hasValidSession } from "@/lib/auth";
import { getDb } from "@/lib/db";
import { folders, notes, noteVersions } from "@/lib/db/schema";
import { validateSnapshot, type Snapshot } from "@/lib/backup";
import { remapLinks } from "@/lib/note-links";
import { countWords } from "@/lib/excerpt";

const MAX_BYTES = 64 * 1024 * 1024;

// 同一 SQL 快照，避免导出中途移动笔记导致的父目录缺失。
export async function GET(request: Request) {
  if (!hasValidSession(request)) return Response.json({}, { status: 401 });
  const db = getDb();
  const params = new URL(request.url).searchParams;
  const history = params.get("history") !== "0";
  const result = await db.execute(sql`
    SELECT
      (SELECT json_agg(f) FROM (SELECT id, name, parent_id AS "parentId", sort_order AS "sortOrder",
        kind, meta, created_at AS "createdAt", deleted_at AS "deletedAt" FROM ${folders}) f) AS folders,
      (SELECT json_agg(n) FROM (SELECT id, folder_id AS "folderId", title, content_md AS "contentMd",
        created_at AS "createdAt", updated_at AS "updatedAt", deleted_at AS "deletedAt" FROM ${notes}) n) AS notes,
      (SELECT json_agg(v) FROM (SELECT note_id AS "noteId", title, content_md AS "contentMd",
        saved_at AS "savedAt" FROM ${noteVersions} WHERE ${history}) v) AS versions
  `);
  const row = result.rows[0];
  const data = {
    exportedAt: new Date().toISOString(),
    folders: row.folders ?? [], notes: row.notes ?? [], versions: row.versions ?? [],
  };
  const headers = { "Cache-Control": "private, no-store", "Content-Type": "application/json" };
  if (params.has("gzip")) {
    const raw = Buffer.from(JSON.stringify(data));
    if (raw.length > MAX_BYTES) return Response.json({}, { status: 413 });
    return new Response(new Uint8Array(gzipSync(raw)), { headers: { ...headers, "Content-Encoding": "gzip" } });
  }
  return Response.json(data, { headers });
}

export async function POST(request: Request) {
  if (!hasValidSession(request)) return Response.json({}, { status: 401 });
  if (request.headers.get("content-type") !== "application/gzip") return Response.json({}, { status: 415 });
  let data: Snapshot;
  try {
    const raw = gunzipSync(Buffer.from(await request.arrayBuffer()), { maxOutputLength: MAX_BYTES });
    data = validateSnapshot(JSON.parse(raw.toString()));
  } catch {
    return Response.json({ error: "备份格式无效或解压后超过 64 MB" }, { status: 400 });
  }

  const db = getDb();
  const [memo] = await db.select({ id: folders.id }).from(folders)
    .where(and(eq(folders.kind, "memo"), isNull(folders.deletedAt))).limit(1);
  // 所有 ID 重新分配。日记共用当前容器，避免出现两个互相不可见的时间流。
  let memoId = memo?.id;
  const folderIds = new Map<string, string>();
  const noteIds = new Map(data.notes.map(n => [n.id, randomUUID()]));
  const create = data.folders.filter(f => {
    const id = randomUUID();
    if (f.kind === "memo" && !f.deletedAt) {
      if (memoId) {
        folderIds.set(f.id, memoId);
        return false;
      }
      memoId = id;
    }
    folderIds.set(f.id, id);
    return true;
  });
  // 保留同批删除的关联，重启 30 天的回收期限。
  const deleted = new Map<string, string>();
  const now = Date.now();
  function deletion(when: string | null) {
    if (!when) return null;
    if (!deleted.has(when)) deleted.set(when, new Date(now - deleted.size).toISOString());
    return deleted.get(when);
  }
  const tree = create.map(f => ({
    id: folderIds.get(f.id), name: f.name, parent_id: f.parentId ? folderIds.get(f.parentId) : null,
    kind: f.kind, meta: f.meta, sort_order: f.sortOrder, created_at: f.createdAt, deleted_at: deletion(f.deletedAt),
  }));
  const entries = data.notes.map(n => ({ ...n, contentMd: remapLinks(n.contentMd, noteIds) })).map(n => ({
    id: noteIds.get(n.id), folder_id: n.folderId ? folderIds.get(n.folderId) : null,
    title: n.title, content_md: n.contentMd, word_count: countWords(n.contentMd),
    created_at: n.createdAt, updated_at: n.updatedAt, deleted_at: deletion(n.deletedAt),
  }));
  const history = (data.versions ?? []).map(v => ({
    note_id: noteIds.get(v.noteId), title: v.title, content_md: remapLinks(v.contentMd, noteIds), saved_at: v.savedAt,
  }));
  // 一个语句保证三张表全部成功或全部回滚。分享字段始终使用私有默认值。
  await db.execute(sql`
    WITH restored_folders AS (
      INSERT INTO folders (id,name,parent_id,kind,meta,sort_order,created_at,deleted_at)
      SELECT id,name,parent_id,kind,meta,sort_order,created_at,deleted_at
      FROM jsonb_populate_recordset(null::folders, ${JSON.stringify(tree)}::jsonb)
    ), restored_notes AS (
      INSERT INTO notes (id,folder_id,title,content_md,word_count,created_at,updated_at,deleted_at)
      SELECT id,folder_id,title,content_md,word_count,created_at,updated_at,deleted_at
      FROM jsonb_populate_recordset(null::notes, ${JSON.stringify(entries)}::jsonb)
    )
    INSERT INTO note_versions (note_id,title,content_md,saved_at)
    SELECT note_id,title,content_md,saved_at
    FROM jsonb_populate_recordset(null::note_versions, ${JSON.stringify(history)}::jsonb)
  `);
  return Response.json({ folders: tree.length, notes: entries.length, versions: history.length });
}
