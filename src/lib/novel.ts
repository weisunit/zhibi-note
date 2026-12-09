import type { FolderMeta, NoteMeta } from "@/components/workspace/notes-provider";

/** 小说项目根的 kind 标记（folders.kind 列） */
export const MEMO_KIND = "memo";
export const NOVEL_KIND = "novel";

/** 小说项目的固定子结构 */
export const NOVEL_SECTIONS = ["参考资料", "大纲", "设定", "正文"] as const;
export const BODY_SECTION = "正文";

/** 小说模板笔记：向导创建时预置，填空即写。
 * 日期用 {{TODAY}} 占位符——模块级常量里的 new Date() 会在冷启动时固化，
 * serverless 实例存活期间新建的书都拿到同一个日期（P2-23）；
 * 占位符由使用方（novels route 的 tpl()）在每次创建时替换。 */
export const NOVEL_TEMPLATES: Record<
  string,
  { file: string; content: string }
> = {
  灵感速记: {
    file: "灵感速记.md",
    content: `# 灵感速记

> 随手记录的灵感、片段、梗。每条前加日期，写完的划掉或移入正文。

- {{TODAY}} （第一条灵感从这里开始）
`,
  },
  总大纲: {
    file: "总大纲.md",
    content: `# 总大纲

## 一句话简介

（这本书讲什么，一句话）

## 第一幕 · 开端

- 主角出场与日常世界：
- 激励事件（打破日常的那件事）：
- 第一转折点：

## 第二幕 · 对抗

- 递进的冲突与代价：
- 中点反转：
- 至暗时刻：

## 第三幕 · 结局

- 高潮：
- 结局与余韵：
`,
  },
  人物卡: {
    file: "人物卡.md",
    content: `# 人物卡

> 每个主要人物一个小节，写作中回查保持一致。

## 主角

- 姓名：
- 外貌特征：
- 性格与口头禅：
- 核心欲望 / 恐惧：
- 人物弧光（从谁变成谁）：
- 与其他角色关系：

## 重要配角

（同上结构复制）
`,
  },
  世界观: {
    file: "世界观.md",
    content: `# 世界观

- 时代与地点：
- 力量体系 / 运行规则（若为奇幻科幻）：
- 关键组织与势力：
- 硬性禁忌（世界不允许发生的事）：
- 与现实世界的差异点：
`,
  },
};

/** 收集子孙文件夹 id（含自身） */
export function collectSubtreeIds(
  folders: Pick<FolderMeta, "id" | "parentId">[],
  rootId: string,
): Set<string> {
  const byParent = new Map<string | null, string[]>();
  folders.forEach((f) => {
    const arr = byParent.get(f.parentId) ?? [];
    arr.push(f.id);
    byParent.set(f.parentId, arr);
  });
  const ids = new Set<string>();
  const stack = [rootId];
  while (stack.length) {
    const cur = stack.pop()!;
    ids.add(cur);
    (byParent.get(cur) ?? []).forEach((c) => stack.push(c));
  }
  return ids;
}

/** 某笔记是否属于某小说项目（folderId 落在该小说子树内） */
export function isNovelChapter(
  note: Pick<NoteMeta, "folderId">,
  folders: Pick<FolderMeta, "id" | "parentId" | "kind">[],
): boolean {
  if (!note.folderId) return false;
  const roots = folders.filter((f) => f.kind === NOVEL_KIND);
  return roots.some((r) => {
    if (r.id === note.folderId) return true;
    return collectSubtreeIds(
      folders,
      r.id,
    ).has(note.folderId!);
  });
}

/** 笔记所属小说的根（用于 ⌘K《书名》标签、章节归属判断） */
export function novelRootOf(
  note: Pick<NoteMeta, "folderId">,
  folders: Pick<
    FolderMeta,
    "id" | "parentId" | "kind" | "name" | "sortOrder" | "createdAt" | "deletedAt"
  >[],
): FolderMeta | null {
  if (!note.folderId) return null;
  for (const r of folders) {
    if (r.kind !== NOVEL_KIND) continue;
    if (r.id === note.folderId || collectSubtreeIds(folders, r.id).has(note.folderId)) {
      return r;
    }
  }
  return null;
}

/** 找小说项目的正文子文件夹 */
export function findBodyFolder(
  rootId: string,
  folders: FolderMeta[],
): FolderMeta | null {
  const subs = folders.filter((f) => f.parentId === rootId);
  return subs.find((f) => f.name === BODY_SECTION) ?? null;
}

/** 章节标题里的编号数值（第003章 → 3），无编号返回 null */
export function chapterNum(title: string): number | null {
  const m = /^第(\d+)章/.exec(title.trim());
  return m ? Number(m[1]) : null;
}

/**
 * 「写新章节」的自动编号：扫描正文内已有标题的第N章，返回下一个三位编号。
 * 无章节时从 001 开始。
 */
export function nextChapterTitle(
  notes: Pick<NoteMeta, "title" | "folderId">[],
  bodyFolderId: string,
): string {
  const max = notes
    .filter((n) => n.title && n.folderId === bodyFolderId)
    .map((n) => /^第(\d+)章/.exec(n.title)?.[1])
    .filter(Boolean)
    .map((s) => Number(s))
    .reduce((a, b) => Math.max(a, b), 0);
  return `第${String(max + 1).padStart(3, "0")}章 · `;
}
