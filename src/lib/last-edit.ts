/** 续写连续性：记住最后编辑的笔记与光标位置，重新打开即定位续写 */

export type LastEdit = {
  noteId: string;
  mode: "read" | "edit";
  /** 最后编辑的块 id（BlockNote），恢复失败则忽略 */
  cursor?: string;
};

const KEY = "vn-last-edit";

export function readLastEdit(): LastEdit | null {
  try {
    const raw = localStorage.getItem(KEY);
    const v = raw ? (JSON.parse(raw) as LastEdit) : null;
    return v && typeof v.noteId === "string" ? v : null;
  } catch {
    return null;
  }
}

export function writeLastEdit(v: LastEdit): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {}
}
