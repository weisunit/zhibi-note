import { NextResponse } from "next/server";
import { and, asc, eq, isNotNull, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { UUID_RE, folderRefExists } from "@/lib/validation";

/**
 * 文件夹列表；?trash=1 返回回收站中的文件夹。
 * 附带直属活跃笔记的去空白字数与篇数（小说视图的全书字数由前端对子树累加）。
 */
export async function GET(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const inTrash = new URL(request.url).searchParams.get("trash") === "1";
  const rows = await getDb()
    .select({
      id: folders.id,
      name: folders.name,
      parentId: folders.parentId,
      sortOrder: folders.sortOrder,
      kind: folders.kind,
      meta: folders.meta,
      createdAt: folders.createdAt,
      deletedAt: folders.deletedAt,
      // word_count 冗余列（POST/PATCH/import 增量维护，2026-12-09 迁移回填）：
      // 聚合不再对全库全文做 regexp_replace（P1-17，首屏路径随数据量线性劣化的瓶颈）
      words: sql<number>`coalesce(sum(${notes.wordCount}), 0)`,
      noteCount: sql<number>`count(${notes.id})`,
    })
    .from(folders)
    .leftJoin(
      notes,
      and(eq(notes.folderId, folders.id), isNull(notes.deletedAt)),
    )
    .where(inTrash ? isNotNull(folders.deletedAt) : isNull(folders.deletedAt))
    .groupBy(folders.id)
    .orderBy(asc(folders.sortOrder), asc(folders.createdAt));

  return NextResponse.json({
    folders: rows.map(({ words, noteCount, ...rest }) => ({
      ...rest,
      words: Number(words ?? 0),
      noteCount: Number(noteCount ?? 0),
    })),
  });
}

/** 新建文件夹 */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    parentId?: string;
    /** 仅允许 "memo"（日记容器，惰性创建）；novel 走 /api/novels */
    kind?: string;
  } | null;

  const name = body?.name?.trim();
  if (!name || name.length > 50) {
    return NextResponse.json(
      { error: "文件夹名不能为空且不超过 50 字" },
      { status: 400 },
    );
  }
  if (body?.parentId) {
    if (!UUID_RE.test(body.parentId))
      return NextResponse.json({ error: "invalid parentId" }, { status: 400 });
    // 存在性校验：parent_id 无 FK 约束，乱值会静默产生孤儿节点；
    // 挂靠回收站文件夹会造出「被困」子节点（P1-9）
    if (!(await folderRefExists(body.parentId)))
      return NextResponse.json({ error: "parent not found" }, { status: 400 });
  }
  const kind = body?.kind === "memo" ? "memo" : "folder";

  const [created] = await getDb()
    .insert(folders)
    .values({
      name,
      kind,
      ...(body?.parentId ? { parentId: body.parentId } : {}),
    })
    .returning();

  return NextResponse.json({ folder: created }, { status: 201 });
}
