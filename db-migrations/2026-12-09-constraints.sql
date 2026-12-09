-- 2026-12-09 约束与冗余列迁移（用户已确认；此前 kind/meta 列迁移同模式：手写 SQL 直连 Neon）
-- 每条幂等，neon-http 无事务，逐条执行；预检已确认：无重复 slug、kind 存量合法（novel/folder/memo）、meta 全为 object。

-- 1) slug 唯一索引（替代原普通索引）：脏数据/理论碰撞入库被挡（P2-18）
--    PG 唯一索引不约束多行 NULL（slug 非公开笔记为 NULL），不影响软删笔记共存。
DROP INDEX IF EXISTS notes_slug_idx;
CREATE UNIQUE INDEX IF NOT EXISTS notes_slug_uniq_idx ON notes (slug);

-- 2) kind 枚举 CHECK（P2-19）
ALTER TABLE folders DROP CONSTRAINT IF EXISTS folders_kind_check;
ALTER TABLE folders ADD CONSTRAINT folders_kind_check CHECK (kind IN ('folder', 'novel', 'memo'));

-- 3) word_count 冗余列 + 存量回填（P1-17：folders 字数聚合不再全表 regexp_replace）
--    口径与 lib/excerpt.ts countWords 对齐：剔 \s + 全角空格(U+3000) + 零宽空格(U+200B)，字符数。
ALTER TABLE notes ADD COLUMN IF NOT EXISTS word_count integer NOT NULL DEFAULT 0;
UPDATE notes
SET word_count = length(
  translate(
    regexp_replace(content_md, '\s+', '', 'g'),
    chr(12288) || chr(8203),
    ''
  )
);
