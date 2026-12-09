"use client";

import { useCallback, useEffect, useState } from "react";

/** 写作偏好：中文字体（黑体/宋体）与行高三档，应用到编辑器与阅读模式 */
export type WritingFont = "sans" | "serif";
export type WritingLineHeight = "compact" | "normal" | "relaxed";

export type WritingPref = {
  font: WritingFont;
  lineHeight: WritingLineHeight;
};

const KEY = "vn-writing-pref";

const DEFAULTS: WritingPref = { font: "sans", lineHeight: "normal" };

function read(): WritingPref {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return DEFAULTS;
    const v = JSON.parse(raw) as Partial<WritingPref>;
    return {
      font: v.font === "serif" ? "serif" : "sans",
      lineHeight:
        v.lineHeight === "compact" || v.lineHeight === "relaxed"
          ? v.lineHeight
          : "normal",
    };
  } catch {
    return DEFAULTS;
  }
}

/** 应用到 <html> data 属性，供全局 CSS 生效 */
function apply(pref: WritingPref) {
  const el = document.documentElement;
  el.dataset.writingFont = pref.font;
  el.dataset.writingLineHeight = pref.lineHeight;
}

/** 写作偏好 hook：读取/修改均立即持久化并应用 */
export function useWritingPref() {
  const [pref, setPrefState] = useState<WritingPref>(DEFAULTS);

  useEffect(() => {
    const saved = read();
    setPrefState(saved);
    apply(saved);
  }, []);

  const setPref = useCallback((patch: Partial<WritingPref>) => {
    setPrefState((prev) => {
      const next = { ...prev, ...patch };
      try {
        localStorage.setItem(KEY, JSON.stringify(next));
      } catch {}
      apply(next);
      return next;
    });
  }, []);

  return { pref, setPref };
}
