import {
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * 笔记内容只存 Markdown 纯文本（content_md），
 * 编辑器加载时 parse、保存时 serialize，数据随时可导出。
 */
export const folders = pgTable("folders", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  parentId: uuid("parent_id"),
  sortOrder: integer("sort_order").notNull().default(0),
  /** 'folder' 普通文件夹 | 'novel' 小说项目根 | 'memo' 日记容器（DB 有 CHECK 约束） */
  kind: text("kind").notNull().default("folder"),
  /** 小说元数据（kind=novel 时）：intro 简介、targetWords 预估字数等 */
  meta: jsonb("meta"),
  createdAt: timestamp("created_at", { withTimezone: true })
    .notNull()
    .defaultNow(),
  /** 软删除：删除文件夹时其下笔记使用同一时间戳，恢复时按此匹配 */
  deletedAt: timestamp("deleted_at", { withTimezone: true }),
  // kind 枚举约束（DB 已加，2026-12-09 迁移）
}, (t) => [
  check("folders_kind_check", sql`${t.kind} in ('folder','novel','memo')`),
]);

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    folderId: uuid("folder_id").references(() => folders.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull().default(""),
    contentMd: text("content_md").notNull().default(""),
    /** 正文字数冗余（POST/PATCH 增量维护）：folders 聚合不再全表 regexp_replace */
    wordCount: integer("word_count").notNull().default(0),
    isPublic: boolean("is_public").notNull().default(false),
    slug: text("slug"),
    /** 分享失效时间：null = 永久有效；过期后链接自动失效 */
    shareExpiresAt: timestamp("share_expires_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    /** 软删除：非空表示在回收站 */
    deletedAt: timestamp("deleted_at", { withTimezone: true }),
  },
  (t) => [
    index("notes_folder_idx").on(t.folderId),
    index("notes_updated_idx").on(t.updatedAt),
    // slug 唯一（DB 已加，2026-12-09 迁移）：脏数据/理论碰撞入库被挡
    uniqueIndex("notes_slug_uniq_idx").on(t.slug),
    index("notes_deleted_idx").on(t.deletedAt),
  ],
);

export type Note = typeof notes.$inferSelect;
export type Folder = typeof folders.$inferSelect;
