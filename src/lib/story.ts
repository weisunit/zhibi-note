export const storyFields = {
  person: ["角色定位", "身份与外貌", "性格与口头禅", "目标与恐惧", "成长轨迹", "人物关系", "补充笔记"],
  world: ["类别", "概要", "时间与地点", "规则与限制", "势力与冲突", "关联条目", "补充笔记"],
} as const;
export type StoryKind = keyof typeof storyFields;
export const storyHeading = { person: "人物档案", world: "世界设定" };
export const storyCategories = {
  person: ["主角", "配角", "反派", "其他"],
  world: ["地点", "势力", "历史", "规则", "物品", "其他"],
};

export function storyKind(md: string): StoryKind | undefined {
  const heading = md.split("\n", 1)[0].trim();
  if (heading === "# 人物档案") return "person";
  if (heading === "# 世界设定") return "world";
}

// 标准 Markdown 便于在普通编辑器与导出文件中查看。未知结构交给原文编辑器，防止表单丢弃内容。
export function formatStory(kind: StoryKind, values: string[]) {
  if (values.some(v => /^##\s/m.test(v))) throw new Error("字段内请使用三级或更小标题，二级标题留给字段名。");
  return ["# " + storyHeading[kind], ...storyFields[kind].map((field, i) =>
    "## " + field + (values[i]?.trim() ? "\n\n" + values[i].trim() : ""))].join("\n\n");
}

export function parseStory(kind: StoryKind, md: string) {
  const parts = md.trim().replace(/\r\n/g, "\n").split(/^##[ \t]+/m);
  const fields = storyFields[kind];
  if (parts.shift()?.trim() !== "# " + storyHeading[kind] || parts.length !== fields.length) return null;
  const values: string[] = [];
  for (const [i, part] of parts.entries()) {
    const [name, ...body] = part.split("\n");
    if (name.trim() !== fields[i]) return null;
    values.push(body.join("\n").trim());
  }
  return values;
}
