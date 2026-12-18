import { getDb } from "./index.ts";
import { sql } from "drizzle-orm";

/**
 * 空库自动建表（新用户一键部署即开即用）：幂等 DDL，重复执行无副作用。
 * 表结构与 drizzle schema（src/lib/db/schema.ts）保持一致；
 * 已有表（老用户）不受影响——CREATE IF NOT EXISTS / ADD COLUMN IF NOT EXISTS。
 */
const STATEMENTS: string[] = [
  `CREATE TABLE IF NOT EXISTS "folders" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "name" text NOT NULL,
    "parent_id" uuid,
    "sort_order" integer DEFAULT 0 NOT NULL,
    "kind" text DEFAULT 'folder' NOT NULL,
    "meta" jsonb,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "deleted_at" timestamp with time zone
  )`,
  `CREATE TABLE IF NOT EXISTS "notes" (
    "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
    "folder_id" uuid,
    "title" text DEFAULT '' NOT NULL,
    "content_md" text DEFAULT '' NOT NULL,
    "word_count" integer DEFAULT 0 NOT NULL,
    "is_public" boolean DEFAULT false NOT NULL,
    "slug" text,
    "share_expires_at" timestamp with time zone,
    "created_at" timestamp with time zone DEFAULT now() NOT NULL,
    "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
    "deleted_at" timestamp with time zone
  )`,
  `CREATE TABLE IF NOT EXISTS note_versions (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    note_id uuid NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
    title text NOT NULL,
    content_md text NOT NULL,
    saved_at timestamptz NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS note_versions_lookup ON note_versions(note_id, saved_at)`,
  `CREATE INDEX IF NOT EXISTS "notes_folder_idx" ON "notes" ("folder_id")`,
  `CREATE INDEX IF NOT EXISTS "notes_updated_idx" ON "notes" ("updated_at")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "notes_slug_uniq_idx" ON "notes" ("slug")`,
  `CREATE INDEX IF NOT EXISTS "notes_deleted_idx" ON "notes" ("deleted_at")`,
  `ALTER TABLE "notes" ADD CONSTRAINT "notes_folder_id_folders_id_fk"
    FOREIGN KEY ("folder_id") REFERENCES "public"."folders"("id")
    ON DELETE set null ON UPDATE no action`,
  // kind 枚举约束（PG 无 ADD CONSTRAINT IF NOT EXISTS，用 DO 块判断）
  `DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'folders_kind_check'
          AND conrelid = 'folders'::regclass
      ) THEN
        ALTER TABLE "folders" ADD CONSTRAINT "folders_kind_check"
          CHECK (kind IN ('folder', 'novel', 'memo'));
      END IF;
    END $$`,
  // parent_id 自引用 FK（2026-12-10 迁移）：挡悬空引用；set null 语义见 schema.ts 注释
  `DO $$
    BEGIN
      IF NOT EXISTS (
        SELECT 1 FROM pg_constraint WHERE conname = 'folders_parent_fk'
          AND conrelid = 'folders'::regclass
      ) THEN
        ALTER TABLE "folders" ADD CONSTRAINT "folders_parent_fk"
          FOREIGN KEY ("parent_id") REFERENCES "public"."folders"("id")
          ON DELETE set null ON UPDATE no action;
      END IF;
    END $$`,
  // 树完整性与索引粒度（2026-12-10 迁移）：详见 db-migrations/2026-12-10-tree-integrity.sql
  `CREATE INDEX IF NOT EXISTS "folders_parent_idx" ON "folders" ("parent_id")`,
  `CREATE INDEX IF NOT EXISTS "notes_trash_idx" ON "notes" ("deleted_at") WHERE deleted_at IS NOT NULL`,
  `CREATE INDEX IF NOT EXISTS "notes_active_folder_idx" ON "notes" ("folder_id") WHERE deleted_at IS NULL`,
];

// 已知可安全忽略的建表期错误：约束/表已存在
const IGNORABLE = /already exists|duplicate object/i;

let done: Promise<void> | null = null;

/** 服务启动时调用一次（instrumentation.register）；失败仅记日志不阻塞启动。 */
export function ensureSchema(): Promise<void> {
  done ??= (async () => {
    try {
      const db = getDb();
      for (const stmt of STATEMENTS) {
        try {
          await db.execute(sql.raw(stmt));
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err);
          if (!IGNORABLE.test(msg)) throw err;
        }
      }
      console.log("[bootstrap] schema ready");
    } catch (err) {
      console.error("[bootstrap] ensureSchema failed:", err);
      done = null; // 失败允许下次启动重试
      throw err;
    }
  })();
  return done;
}
