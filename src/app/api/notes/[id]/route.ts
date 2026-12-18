import { NextResponse } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { customAlphabet } from "nanoid";
import type { PgUpdateSetSource } from "drizzle-orm/pg-core";
import { getDb } from "@/lib/db";
import { notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { countWords } from "@/lib/excerpt";
import { UUID_RE, folderRefExists } from "@/lib/validation";

const newSlug = customAlphabet("23456789abcdefghijkmnpqrstuvwxyz", 12);

type Params = { params: Promise<{ id: string }> };

/** 单篇全文（列表瘦身后的按需获取入口；正文不再随列表传输） */
export async function GET(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }
  const [note] = await getDb()
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), isNull(notes.deletedAt)));
  if (!note) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ note });
}

type PatchBody = {
  title?: string;
  contentMd?: string;
  folderId?: string | null;
  isPublic?: boolean;
  /** 分享有效期（天）；null = 永久，需 isPublic 为 true 才生效 */
  shareExpiresDays?: number | null;
  /** 乐观锁：客户端持有的最后更新时间，不匹配返回 409 防多端覆盖 */
  expectedUpdatedAt?: string;
};

/** 更新笔记（标题/内容/文件夹/公开状态），带乐观锁 */
export async function PATCH(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const body = (await request.json().catch(() => null)) as PatchBody | null;
  if (!body) {
    return NextResponse.json({ error: "invalid body" }, { status: 400 });
  }
  if (body.folderId) {
    if (!UUID_RE.test(body.folderId))
      return NextResponse.json({ error: "invalid folderId" }, { status: 400 });
    // 存在性校验（null=移到根目录，不校验）（P1-9）
    if (!(await folderRefExists(body.folderId)))
      return NextResponse.json({ error: "folder not found" }, { status: 400 });
  }
  // 长度上限：与 POST/导入同口径（P2-6）
  if (body.title !== undefined && body.title.length > 200) {
    return NextResponse.json({ error: "标题不能超过 200 字" }, { status: 400 });
  }
  if (
    body.contentMd !== undefined &&
    body.contentMd.length > 2 * 1024 * 1024
  ) {
    return NextResponse.json({ error: "正文超过 2MB 上限" }, { status: 400 });
  }

  const db = getDb();
  const expected = body.expectedUpdatedAt;
  if (expected === undefined && (body.title !== undefined || body.contentMd !== undefined)) {
    return NextResponse.json({ error: "expectedUpdatedAt required" }, { status: 428 });
  }
  if (expected !== undefined && (typeof expected !== "string" || !Number.isFinite(Date.parse(expected)))) {
    return NextResponse.json({ error: "invalid expectedUpdatedAt" }, { status: 400 });
  }

  // PostgreSQL 默认时间有微秒，JS Date 只保留毫秒。同一毫秒内写入也必须推进版本。
  const version = sql`date_trunc('milliseconds', ${notes.updatedAt})`;
  const patch: PgUpdateSetSource<typeof notes> = {
    updatedAt: sql`greatest(date_trunc('milliseconds', clock_timestamp()), ${version} + interval '1 millisecond')`,
  };
  if (body.title !== undefined) patch.title = body.title;
  if (body.contentMd !== undefined) {
    patch.contentMd = body.contentMd;
    // 字数冗余增量维护（与 folders 聚合同口径，P1-17）
    patch.wordCount = countWords(body.contentMd);
  }
  if (body.folderId !== undefined) patch.folderId = body.folderId;
  if (body.isPublic !== undefined) {
    patch.isPublic = body.isPublic;
    // 设为公开时确保有分享 slug；取消公开保留 slug（幂等）
    if (body.isPublic) patch.slug = sql`coalesce(${notes.slug}, ${newSlug()})`;
    // 关闭公开时清空有效期
    if (!body.isPublic) patch.shareExpiresAt = null;
  }
  if (body.shareExpiresDays !== undefined) {
    if (body.shareExpiresDays === null) {
      patch.shareExpiresAt = null;
    } else {
      const days = Number(body.shareExpiresDays);
      if (!Number.isFinite(days) || days <= 0 || days > 365) {
        return NextResponse.json(
          { error: "有效期需在 1-365 天之间" },
          { status: 400 },
        );
      }
      patch.shareExpiresAt = new Date(Date.now() + days * 86400000);
    }
  }

  // 用同一 SQL 语句锁定旧行、归档、裁剪和写入，两个驱动均无需交互式事务。
  const editing = body.title !== undefined || body.contentMd !== undefined;
  const previous = db.$with("previous").as(db.select().from(notes).where(and(
    eq(notes.id, id), isNull(notes.deletedAt),
    expected ? sql`${version} = ${new Date(expected).toISOString()}::timestamptz` : undefined,
  )).for("update"));
  const archived = db.$with("archived", {}).as(sql`
    INSERT INTO note_versions (note_id, title, content_md, saved_at)
    SELECT id, title, content_md, updated_at FROM previous
    WHERE title IS DISTINCT FROM coalesce(${body.title ?? null}::text, title)
       OR content_md IS DISTINCT FROM coalesce(${body.contentMd ?? null}::text, content_md)
    RETURNING note_id
  `);
  const pruned = db.$with("pruned", {}).as(sql`
    DELETE FROM note_versions WHERE id IN (
      SELECT id FROM note_versions WHERE note_id IN (SELECT note_id FROM archived)
      ORDER BY saved_at DESC, id DESC OFFSET 49
    )
  `);
  const query = editing ? db.with(previous, archived, pruned) : db;
  const [updated] = await query
    .update(notes)
    .set(patch)
    .where(and(
      eq(notes.id, id),
      isNull(notes.deletedAt),
      editing ? sql`exists (select 1 from previous)` : undefined,
      expected ? sql`${version} = ${new Date(expected).toISOString()}::timestamptz` : undefined,
    ))
    .returning();

  if (!updated) {
    const [current] = await db.select().from(notes)
      .where(and(eq(notes.id, id), isNull(notes.deletedAt)));
    if (current) {
      return NextResponse.json({ error: "conflict", current }, { status: 409 });
    }
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ note: updated });
}

/**
 * 删除：默认软删（进回收站）；?permanent=1 彻底删除（仅回收站内允许）。
 */
export async function DELETE(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }
  const permanent =
    new URL(request.url).searchParams.get("permanent") === "1";
  const db = getDb();

  if (permanent) {
    const [existing] = await db
      .select({ deletedAt: notes.deletedAt })
      .from(notes)
      .where(eq(notes.id, id));
    if (!existing || !existing.deletedAt) {
      return NextResponse.json(
        { error: "只能彻底删除回收站中的笔记" },
        { status: 400 },
      );
    }
    await db.delete(notes).where(eq(notes.id, id));
    return NextResponse.json({ ok: true, permanent: true });
  }

  const [deleted] = await db
    .update(notes)
    .set({ deletedAt: new Date() })
    .where(and(eq(notes.id, id), isNull(notes.deletedAt)))
    .returning({ id: notes.id });
  if (!deleted) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
