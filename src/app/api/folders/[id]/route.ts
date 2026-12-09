import { NextResponse } from "next/server";
import { and, eq, isNull, sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { UUID_RE, validateFolderMeta } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

/** 递归收集文件夹的全部子孙 id（含自身） */
function collectDescendantIds(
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
  const stack = [rootId];
  while (stack.length) {
    const id = stack.pop()!;
    result.push(id);
    (byParent.get(id) ?? []).forEach((child) => stack.push(child));
  }
  return result;
}

/** 更新文件夹：重命名（name）或小说元数据（meta，仅 kind=novel 使用） */
export async function PATCH(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    meta?: Record<string, unknown> | null;
  } | null;

  const patch: Partial<typeof folders.$inferInsert> = {};

  if (body?.name !== undefined) {
    const name = body.name.trim();
    if (!name || name.length > 50) {
      return NextResponse.json(
        { error: "文件夹名不能为空且不超过 50 字" },
        { status: 400 },
      );
    }
    patch.name = name;
  }
  if (body?.meta !== undefined) {
    // 白名单键 + 类型校验（数组按非法处理），白名单外的键丢弃（P1-10）
    const check = validateFolderMeta(body.meta);
    if (!check.ok) {
      return NextResponse.json({ error: "invalid meta" }, { status: 400 });
    }
    patch.meta = check.meta;
  }
  if (Object.keys(patch).length === 0) {
    return NextResponse.json({ error: "nothing to update" }, { status: 400 });
  }

  const [updated] = await getDb()
    .update(folders)
    .set(patch)
    .where(and(eq(folders.id, id), isNull(folders.deletedAt)))
    .returning();
  if (!updated) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }
  return NextResponse.json({ folder: updated });
}

/**
 * 删除文件夹：
 * - 默认软删——文件夹与全部子孙文件夹、其下所有笔记使用同一 deletedAt 进回收站；
 * - ?permanent=1 在回收站内彻底删除（硬删文件夹与其下的笔记和子文件夹）。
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

  const allFolders = await db
    .select({ id: folders.id, parentId: folders.parentId })
    .from(folders);
  const ids = collectDescendantIds(allFolders, id);

  if (permanent) {
    // 回收站内彻底删除：必须目标已在回收站（防绕过 30 天反悔期）；
    // 活跃笔记（被恢复过）不连带硬删，交给 FK set null 逃逸到根；
    // 单条 CTE 原子执行（neon-http 无事务，两步写中断会造成不可逆丢失）
    const [target] = await db
      .select({ deletedAt: folders.deletedAt })
      .from(folders)
      .where(eq(folders.id, id));
    if (!target || !target.deletedAt) {
      return NextResponse.json(
        { error: "只能彻底删除回收站中的文件夹" },
        { status: 400 },
      );
    }
    const deleted = await db.execute(sql`
      WITH d_notes AS (
        DELETE FROM notes
        WHERE folder_id IN (${sql.raw(`(${ids.map((x) => `'${x}'`).join(",")}`)})
          AND deleted_at IS NOT NULL
        RETURNING id
      ), d_folders AS (
        DELETE FROM folders
        WHERE id IN (${sql.raw(`(${ids.map((x) => `'${x}'`).join(",")}`)})
        RETURNING id
      )
      SELECT (SELECT count(*) FROM d_notes) AS notes, (SELECT count(*) FROM d_folders) AS folders
    `);
    const rows = (deleted as unknown as { rows?: Record<string, unknown>[] }).rows ?? [];
    return NextResponse.json({
      ok: true,
      permanent: true,
      notes: Number(rows[0]?.notes ?? 0),
      folders: Number(rows[0]?.folders ?? 0),
    });
  }

  const [target] = await db
    .select()
    .from(folders)
    .where(and(eq(folders.id, id), isNull(folders.deletedAt)));
  if (!target) {
    return NextResponse.json({ error: "not found" }, { status: 404 });
  }

  const deletedAt = new Date();
  // 单条 CTE（neon-http 无事务）；文件夹侧过滤 deleted_at IS NULL，
  // 不覆盖已删子孙的回收站倒计时（P1-8），两条 UPDATE 原子执行（P1-18）
  const idList = sql.join(
    ids.map((x) => sql`${x}`),
    sql`, `,
  );
  await db.execute(sql`
    WITH d_folders AS (
      UPDATE folders SET deleted_at = ${deletedAt}
      WHERE id IN (${idList}) AND deleted_at IS NULL
    ), d_notes AS (
      UPDATE notes SET deleted_at = ${deletedAt}
      WHERE folder_id IN (${idList}) AND deleted_at IS NULL
    )
    SELECT 1
  `);
  return NextResponse.json({ ok: true, deletedAt });
}
