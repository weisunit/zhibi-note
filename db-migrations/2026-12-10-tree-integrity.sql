-- 2026-12-10 树完整性与索引粒度迁移（用户已确认；沿用 2026-12-09 约束迁移同模式：手写 SQL 直连 Neon，逐条幂等）
-- 注意：neon-http 无事务，逐条执行；每条可安全重复。

-- 0) 预检（执行前手动跑，结果必须为 0 行——有悬空先修复，否则 FK 添加失败）：
-- SELECT f.id, f.name, f.parent_id FROM folders f
--   LEFT JOIN folders p ON p.id = f.parent_id
--   WHERE f.parent_id IS NOT NULL AND p.id IS NULL;

-- 1) folders.parent_id 自引用 FK：悬空 parentId 不再能写进库（此前无任何约束，防环全靠应用层）。
--    ON DELETE set null 与 notes.folder_id 同语义：父文件夹被彻底删除而子文件夹仍在保留期时，
--    子文件夹落根，进入「被困内容」恢复流程（既有产品行为，见 schema.ts 注释）。
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'folders_parent_fk'
      AND conrelid = 'folders'::regclass
  ) THEN
    ALTER TABLE "folders" ADD CONSTRAINT "folders_parent_fk"
      FOREIGN KEY ("parent_id") REFERENCES "public"."folders"("id")
      ON DELETE set null ON UPDATE no action;
  END IF;
END $$;

-- 2) parent_id 索引：子节点查询/子树排除按 parent_id 走索引
CREATE INDEX IF NOT EXISTS folders_parent_idx ON folders (parent_id);

-- 3) 回收站部分索引：只含已删行，精确服务回收站视图（deleted_at 倒序）
--    与定时清理（deleted_at < cutoff）。全量 notes_deleted_idx 暂留（写放大可忽略，稳妥优先）。
CREATE INDEX IF NOT EXISTS notes_trash_idx ON notes (deleted_at) WHERE deleted_at IS NOT NULL;

-- 4) 活跃笔记按文件夹过滤的部分索引：小说/日记面板、子树排除查询
--    （folder_id 过滤 + deleted_at IS NULL）专用；主列表为表达式排序，本就不走普通索引。
CREATE INDEX IF NOT EXISTS notes_active_folder_idx ON notes (folder_id) WHERE deleted_at IS NULL;
