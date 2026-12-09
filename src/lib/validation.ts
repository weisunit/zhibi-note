import { and, eq, isNull } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { folders } from "@/lib/db/schema";

export const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 归属校验：folderId/parentId 必须指向存在且未删除的文件夹。
 * 只验格式不验存在的后果：不存在的 UUID 落库 FK 违规 500；
 * 回收站中的文件夹可被挂靠，产生列表可见但父级不存在的「被困」数据（P1-9）。 */
export async function folderRefExists(id: string): Promise<boolean> {
  const db = getDb();
  const [row] = await db
    .select({ id: folders.id })
    .from(folders)
    .where(and(eq(folders.id, id), isNull(folders.deletedAt)))
    .limit(1);
  return Boolean(row);
}

export type MetaCheck =
  | { ok: true; meta: Record<string, unknown> | null }
  | { ok: false };

/** folders.meta 结构校验（P1-10）：白名单键 + 类型 + 长度上限；
 * 数组也按非法处理（typeof [] === "object" 是个坑）。白名单外的键直接丢弃。 */
export function validateFolderMeta(meta: unknown): MetaCheck {
  if (meta === null) return { ok: true, meta: null };
  if (typeof meta !== "object" || Array.isArray(meta)) return { ok: false };
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(meta as Record<string, unknown>)) {
    if (k === "intro" && typeof v === "string") {
      out.intro = v.slice(0, 2000);
    } else if (
      k === "targetWords" &&
      typeof v === "number" &&
      Number.isFinite(v) &&
      v >= 0 &&
      v <= 100_000_000
    ) {
      out.targetWords = Math.floor(v);
    }
  }
  return { ok: true, meta: out };
}
