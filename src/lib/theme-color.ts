"use client";

import { useCallback, useEffect, useState } from "react";

export type ThemeColorId = "ink" | "ocean" | "violet" | "sunset" | "rose";

export const THEME_COLORS: {
  id: ThemeColorId;
  name: string;
  /** 色板圆点颜色（亮色 primary） */
  swatch: string;
}[] = [
  { id: "ink", name: "墨绿", swatch: "#2e6f5e" },
  { id: "ocean", name: "海蓝", swatch: "#3b6fc4" },
  { id: "violet", name: "紫罗兰", swatch: "#8b5cd6" },
  { id: "sunset", name: "落日橙", swatch: "#d97e2b" },
  { id: "rose", name: "玫红", swatch: "#d14a62" },
];

const KEY = "vn-theme-color";

/** 颜色主题：data-theme 挂 html，localStorage 持久化 */
export function useThemeColor() {
  const [color, setColorState] = useState<ThemeColorId>("ink");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      try {
        const saved = localStorage.getItem(KEY) as ThemeColorId | null;
        if (saved && THEME_COLORS.some((t) => t.id === saved) && !cancelled) {
          document.documentElement.dataset.theme = saved;
          setColorState(saved);
        }
      } catch {}
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const setColor = useCallback((id: ThemeColorId) => {
    document.documentElement.dataset.theme = id;
    try {
      localStorage.setItem(KEY, id);
    } catch {}
    setColorState(id);
  }, []);

  return { color, setColor };
}
