import { NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

/**
 * 从回收站恢复文件夹：同一 deletedAt 的子孙文件夹与笔记一并恢复。
 */
export async function POST(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const db = getDb();
  const [folder] = await db
    .select()
    .from(folders)
    .where(eq(folders.id, id));
  if (!folder || !folder.deletedAt) {
    return NextResponse.json({ error: "not in trash" }, { status: 404 });
  }

  const allFolders = await db
    .select({ id: folders.id, parentId: folders.parentId })
    .from(folders);
  const ids = collectDescendantIds(allFolders, id);

  // 文件夹与笔记均按"与文件夹同一删除时间"匹配恢复，
  // 避免误恢复用户此前单独删除的内容
  const restoredFolders = await db
    .update(folders)
    .set({ deletedAt: null })
    .where(and(inArray(folders.id, ids), eq(folders.deletedAt, folder.deletedAt)))
    .returning({ id: folders.id });
  const restoredNotes = await db
    .update(notes)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(inArray(notes.folderId, ids), eq(notes.deletedAt, folder.deletedAt)))
    .returning({ id: notes.id });

  return NextResponse.json({
    ok: true,
    folder,
    restoredFolders: restoredFolders.length,
    restoredNotes: restoredNotes.length,
  });
}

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
