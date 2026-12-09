import { NextResponse } from "next/server";
import { and, eq, isNotNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders, notes } from "@/lib/db/schema";
import { hasValidSession } from "@/lib/auth";
import { UUID_RE } from "@/lib/validation";

type Params = { params: Promise<{ id: string }> };

/** 从回收站恢复笔记。
 * 父链校验（P0-6）：任一祖先文件夹仍在回收站时拒绝恢复（409 + 顶层软删祖先），
 * 否则会产生列表可见但父级不存在的「被困」笔记。前端收到 409 后引导用户
 * 一键恢复整本书/文件夹。 */
export async function POST(request: Request, { params }: Params) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const { id } = await params;
  if (!UUID_RE.test(id)) {
    return NextResponse.json({ error: "invalid id" }, { status: 400 });
  }

  const db = getDb();
  const [note] = await db
    .select()
    .from(notes)
    .where(and(eq(notes.id, id), isNotNull(notes.deletedAt)));
  if (!note) {
    return NextResponse.json({ error: "not in trash" }, { status: 404 });
  }

  if (note.folderId) {
    const all = await db
      .select({
        id: folders.id,
        name: folders.name,
        parentId: folders.parentId,
        deletedAt: folders.deletedAt,
      })
      .from(folders);
    const byId = new Map(all.map((f) => [f.id, f]));
    let cur: string | null = note.folderId;
    // 沿父链向上找最顶层的软删祖先（连带恢复应以它为根）
    let blockedRoot: { id: string; name: string } | null = null;
    while (cur) {
      const f = byId.get(cur);
      if (!f) break;
      if (f.deletedAt) blockedRoot = { id: f.id, name: f.name };
      cur = f.parentId;
    }
    if (blockedRoot) {
      return NextResponse.json(
        { error: "parent in trash", rootFolder: blockedRoot },
        { status: 409 },
      );
    }
  }

  const [restored] = await db
    .update(notes)
    .set({ deletedAt: null, updatedAt: new Date() })
    .where(and(eq(notes.id, id), isNotNull(notes.deletedAt)))
    .returning();

  if (!restored) {
    return NextResponse.json(
      { error: "not in trash" },
      { status: 404 },
    );
  }
  return NextResponse.json({ note: restored });
}
