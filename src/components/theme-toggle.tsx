"use client";

import { useTheme } from "next-themes";
import { Monitor, Moon, Sun } from "lucide-react";

/**
 * 主题三态循环：亮 → 暗 → 跟随系统。
 * 图标用 CSS 按当前生效主题切换（.dark class），SSR 一致无闪烁。
 */
export function ThemeToggle() {
  const { theme, setTheme } = useTheme();

  const order = ["light", "dark", "system"] as const;
  const next = () => {
    const idx = order.indexOf(theme as (typeof order)[number]);
    setTheme(order[(idx + 1) % order.length]);
  };

  return (
    <button
      type="button"
      title="切换主题（浅色 / 深色 / 跟随系统）"
      onClick={next}
      className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
    >
      <Sun className="size-[18px] dark:hidden" strokeWidth={1.75} />
      <Moon className="hidden size-[18px] dark:block" strokeWidth={1.75} />
      <span className="sr-only">
        <Monitor className="size-[18px]" />
      </span>
    </button>
  );
}
