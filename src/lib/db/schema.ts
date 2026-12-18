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
  type AnyPgColumn,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

/**
 * 笔记内容只存 Markdown 纯文本（content_md），
 * 编辑器加载时 parse、保存时 serialize，数据随时可导出。
 */
export const folders = pgTable("folders", {
  id: uuid("id").defaultRandom().primaryKey(),
  name: text("name").notNull(),
  /**
   * 父文件夹（自引用 FK，DB 已加，2026-12-10 迁移）。
   * ON DELETE set null：父文件夹被彻底删除而子文件夹仍在保留期时，子文件夹落根，
   * 进入「被困内容」恢复流程——与 notes.folder_id 的 set null 同语义（有意行为）。
   * FK 只挡悬空引用；环检测仍由应用层负责（PG 无内建环约束）。
   */
  parentId: uuid("parent_id").references((): AnyPgColumn => folders.id, {
    onDelete: "set null",
  }),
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
  // parent_id 索引（2026-12-10 迁移）：子节点查询/子树排除
  index("folders_parent_idx").on(t.parentId),
]);

export const notes = pgTable(
  "notes",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    /**
     * 所属文件夹。ON DELETE set null：文件夹被彻底删除而本笔记仍在保留期时，
     * folderId 置空成为「被困内容」（回收站可一键恢复整本）——有意行为，
     * 勿改 cascade（被困恢复语义需整体重设计）。
     */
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
    // 回收站部分索引（2026-12-10 迁移）：回收站视图与定时清理专用，只含已删行
    index("notes_trash_idx").on(t.deletedAt).where(sql`deleted_at IS NOT NULL`),
    // 活跃笔记按文件夹过滤的部分索引（2026-12-10 迁移）：小说/日记面板与子树排除查询
    index("notes_active_folder_idx").on(t.folderId).where(sql`deleted_at IS NULL`),
  ],
);

export type Note = typeof notes.$inferSelect;
export type Folder = typeof folders.$inferSelect;

export const noteVersions = pgTable("note_versions", {
  id: uuid("id").defaultRandom().primaryKey(),
  noteId: uuid("note_id").notNull().references(() => notes.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  contentMd: text("content_md").notNull(),
  savedAt: timestamp("saved_at", { withTimezone: true }).notNull(),
}, (t) => [
  index("note_versions_lookup").on(t.noteId, t.savedAt),
]);
