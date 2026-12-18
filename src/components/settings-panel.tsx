"use client";

import { useState } from "react";
import { DataDialog } from "./workspace/data-dialog";
import { HardDrive, Monitor, Moon, Sun } from "lucide-react";
import { useTheme } from "next-themes";
import { Settings } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";
import { THEME_COLORS, useThemeColor, type ThemeColorId } from "@/lib/theme-color";
import { useWritingPref } from "@/lib/writing-pref";

const APPEARANCE = [
  { id: "light", label: "浅色", icon: Sun },
  { id: "dark", label: "深色", icon: Moon },
  { id: "system", label: "系统", icon: Monitor },
] as const;

const FONTS = [
  { id: "sans", label: "黑体" },
  { id: "serif", label: "宋体" },
] as const;

const LINE_HEIGHTS = [
  { id: "compact", label: "紧凑" },
  { id: "normal", label: "标准" },
  { id: "relaxed", label: "宽松" },
] as const;

/** 设置面板：颜色主题色板 + 外观 + 写作偏好（字体/行高） */
export function SettingsPanel() {
  const [dataOpen, setDataOpen] = useState(false);
  const [open, setOpen] = useState(false);
  const { theme, setTheme } = useTheme();
  const { color, setColor } = useThemeColor();
  const { pref, setPref } = useWritingPref();

  return (
    <>
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="设置"
          className="flex size-9 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-sidebar-accent/60 hover:text-sidebar-accent-foreground"
        >
          <Settings className="size-[18px]" strokeWidth={1.75} />
        </button>
      </PopoverTrigger>
      <PopoverContent side="right" align="end" className="w-64">
        <div className="space-y-4">
          <section>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              主题颜色
            </p>
            <div className="grid grid-cols-5 gap-2">
              {THEME_COLORS.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  title={t.name}
                  onClick={() => setColor(t.id as ThemeColorId)}
                  className={cn(
                    "flex items-center justify-center rounded-full p-1 transition-all",
                    color === t.id
                      ? "bg-accent ring-2 ring-foreground/70"
                      : "hover:bg-muted",
                  )}
                >
                  <span
                    className="size-6 rounded-full border border-black/10 shadow-soft"
                    style={{ background: t.swatch }}
                  />
                </button>
              ))}
            </div>
            <p className="mt-1.5 text-[11px] text-muted-foreground">
              {THEME_COLORS.find((t) => t.id === color)?.name}
            </p>
          </section>

          <section>
            <p className="mb-2 text-xs font-medium text-muted-foreground">外观</p>
            <div className="grid grid-cols-3 gap-1">
              {APPEARANCE.map(({ id, label, icon: Icon }) => (
                <button
                  key={id}
                  type="button"
                  onClick={() => setTheme(id)}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-xl border px-2 py-2 text-[11px] transition-colors",
                    theme === id
                      ? "border-primary bg-accent text-accent-foreground"
                      : "border-border text-muted-foreground hover:bg-muted",
                  )}
                >
                  <Icon className="size-4" />
                  {label}
                </button>
              ))}
            </div>
          </section>

          <section>
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              写作偏好
            </p>
            <div className="space-y-2">
              <div className="grid grid-cols-2 gap-1">
                {FONTS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPref({ font: id })}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-[11px] transition-colors",
                      id === "serif" && "font-serif",
                      pref.font === id
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-3 gap-1">
                {LINE_HEIGHTS.map(({ id, label }) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setPref({ lineHeight: id })}
                    className={cn(
                      "rounded-lg border px-2 py-1.5 text-[11px] transition-colors",
                      pref.lineHeight === id
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </section>
          <button className="flex w-full items-center gap-2 rounded-lg border p-2 text-sm hover:bg-muted"
            onClick={() => { setOpen(false); setDataOpen(true); }}>
            <HardDrive className="size-4" />离线与备份
          </button>
        </div>
      </PopoverContent>
    </Popover>
    {dataOpen && <DataDialog close={() => setDataOpen(false)} />}
    </>
  );
}
