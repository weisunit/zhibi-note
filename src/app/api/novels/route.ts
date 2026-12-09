import { NextResponse } from "next/server";
import { sql } from "drizzle-orm";
import { getDb } from "@/lib/db";
import { hasValidSession } from "@/lib/auth";
import { NOVEL_KIND, NOVEL_TEMPLATES } from "@/lib/novel";
import { countWords } from "@/lib/excerpt";

/**
 * 新建小说项目：单条 SQL（CTE 链）原子创建
 * 根文件夹(kind=novel) + 参考资料/大纲/设定/正文 四个子文件夹 + 三篇模板笔记。
 * neon-http 不支持交互式事务，用 WITH ... RETURNING 依赖链保证要么全建要么全不建。
 */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const body = (await request.json().catch(() => null)) as {
    name?: string;
    intro?: string;
    targetWords?: number;
  } | null;

  const name = body?.name?.trim();
  if (!name || name.length > 50) {
    return NextResponse.json(
      { error: "小说名不能为空且不超过 50 字" },
      { status: 400 },
    );
  }
  const intro = (body?.intro ?? "").trim().slice(0, 500);
  const targetWords =
    Number.isFinite(Number(body?.targetWords)) && Number(body?.targetWords) > 0
      ? Math.floor(Number(body?.targetWords))
      : null;

  const tpl = (key: string) => {
    const t = NOVEL_TEMPLATES[key];
    let content = t.content;
    if (t.file === "总大纲.md" && intro) {
      content = content.replace("（这本书讲什么，一句话）", intro);
    }
    // 每次创建实例化模板日期（北京时间，服务器在 UTC 直接取会差 8 小时，P2-23）
    content = content.replaceAll(
      "{{TODAY}}",
      new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10),
    );
    return content;
  };

  // 模板内容先实例化成变量：tpl() 每次调用会重新替换 {{TODAY}}，
  // CTE 里多处引用必须同一份内容，word_count 也用同一 JS 口径预算（P1-17）
  const tplOf = (key: string) => {
    const t = tpl(key);
    return { content: t, words: countWords(t) };
  };
  const m1 = tplOf("灵感速记");
  const m2 = tplOf("总大纲");
  const m3 = tplOf("人物卡");
  const m4 = tplOf("世界观");

  const db = getDb();
  const result = await db.execute(sql`
    WITH root AS (
      INSERT INTO folders (name, kind, meta)
      VALUES (${name}, ${NOVEL_KIND}, ${targetWords ? JSON.stringify({ targetWords }) : null}::jsonb)
      RETURNING id
    ), refs AS (
      INSERT INTO folders (name, parent_id, sort_order) SELECT '参考资料', id, 0 FROM root RETURNING id
    ), outline AS (
      INSERT INTO folders (name, parent_id, sort_order) SELECT '大纲', id, 1 FROM root RETURNING id
    ), setting AS (
      INSERT INTO folders (name, parent_id, sort_order) SELECT '设定', id, 2 FROM root RETURNING id
    ), body AS (
      INSERT INTO folders (name, parent_id, sort_order) SELECT '正文', id, 3 FROM root RETURNING id
    ), n1 AS (
      INSERT INTO notes (title, content_md, word_count, folder_id)
      SELECT ${NOVEL_TEMPLATES["灵感速记"].file.replace(/\.md$/, "")}, ${m1.content}, ${m1.words}, refs.id FROM refs RETURNING id
    ), n2 AS (
      INSERT INTO notes (title, content_md, word_count, folder_id)
      SELECT ${NOVEL_TEMPLATES["总大纲"].file.replace(/\.md$/, "")}, ${m2.content}, ${m2.words}, outline.id FROM outline RETURNING id
    ), n3 AS (
      INSERT INTO notes (title, content_md, word_count, folder_id)
      SELECT ${NOVEL_TEMPLATES["人物卡"].file.replace(/\.md$/, "")}, ${m3.content}, ${m3.words}, setting.id FROM setting RETURNING id
    ), n4 AS (
      INSERT INTO notes (title, content_md, word_count, folder_id)
      SELECT ${NOVEL_TEMPLATES["世界观"].file.replace(/\.md$/, "")}, ${m4.content}, ${m4.words}, setting.id FROM setting RETURNING id
    )
    SELECT id FROM root
  `);

  const rows =
    (result as unknown as { rows?: Record<string, unknown>[] }).rows ??
    (result as unknown as Record<string, unknown>[]);
  const rootId = (Array.isArray(rows) ? rows[0] : null)?.id as string | undefined;
  if (!rootId) {
    return NextResponse.json({ error: "创建失败" }, { status: 500 });
  }
  return NextResponse.json(
    { folder: { id: rootId, name, kind: NOVEL_KIND } },
    { status: 201 },
  );
}
