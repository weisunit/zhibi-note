"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore } from "react";

/** 写作偏好：中文字体（黑体/宋体）与行高三档，应用到编辑器与阅读模式 */
export type WritingFont = "sans" | "serif";
export type WritingLineHeight = "compact" | "normal" | "relaxed";

export type WritingPref = {
  font: WritingFont;
  lineHeight: WritingLineHeight;
};

const KEY = "vn-writing-pref";

const DEFAULTS: WritingPref = { font: "sans", lineHeight: "normal" };

const CHANGE = "vn-writing-pref-change";
let fallback: string | null = null;

function subscribe(refresh: () => void) {
  window.addEventListener("storage", refresh);
  window.addEventListener(CHANGE, refresh);
  return () => {
    window.removeEventListener("storage", refresh);
    window.removeEventListener(CHANGE, refresh);
  };
}

function snapshot() {
  try {
    return fallback ?? localStorage.getItem(KEY);
  } catch {
    return fallback;
  }
}

export function parseWritingPref(raw: string | null): WritingPref {
  try {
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
  const raw = useSyncExternalStore(subscribe, snapshot, () => null);
  const pref = useMemo(() => parseWritingPref(raw), [raw]);
  useEffect(() => apply(pref), [pref]);

  const setPref = useCallback((patch: Partial<WritingPref>) => {
    const next = JSON.stringify({ ...parseWritingPref(snapshot()), ...patch });
    try {
      localStorage.setItem(KEY, next);
      fallback = null;
    } catch {
      fallback = next;
    }
    window.dispatchEvent(new Event(CHANGE));
  }, []);

  return { pref, setPref };
}
