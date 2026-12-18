"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useNotes, type NoteMeta } from "@/components/workspace/notes-provider";
import { cn } from "@/lib/utils";

/** 公开分享：开关 + 有效期 + 复制链接 */
const EXPIRY_OPTIONS = [
  { label: "永久", days: null },
  { label: "24 小时", days: 1 },
  { label: "7 天", days: 7 },
  { label: "30 天", days: 30 },
] as const;

export function ShareButton({ note }: { note: NoteMeta }) {
  const { patchLocal } = useNotes();
  const [isPublic, setIsPublic] = useState(note.isPublic);
  const [slug, setSlug] = useState(note.slug);
  const [expiresAt, setExpiresAt] = useState<string | null>(
    note.shareExpiresAt,
  );
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const isExpired =
        !!expiresAt && new Date(expiresAt).getTime() < Date.now();
      if (!cancelled) setExpired(isExpired);
    })();
    return () => {
      cancelled = true;
    };
  }, [expiresAt]);

  async function toggle(checked: boolean) {
    setBusy(true);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ isPublic: checked }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        setIsPublic(updated.isPublic);
        setSlug(updated.slug);
        setExpiresAt(updated.shareExpiresAt);
        patchLocal(note.id, {
          isPublic: updated.isPublic,
          slug: updated.slug,
          shareExpiresAt: updated.shareExpiresAt,
          updatedAt: updated.updatedAt,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function setExpiry(days: number | null) {
    setBusy(true);
    try {
      const res = await fetch(`/api/notes/${note.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareExpiresDays: days }),
      });
      if (res.ok) {
        const { note: updated } = (await res.json()) as { note: NoteMeta };
        setExpiresAt(updated.shareExpiresAt);
        patchLocal(note.id, {
          shareExpiresAt: updated.shareExpiresAt,
          updatedAt: updated.updatedAt,
        });
      }
    } finally {
      setBusy(false);
    }
  }

  async function copyLink() {
    const link = `${window.location.origin}/p/${slug}`;
    await navigator.clipboard.writeText(link);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
  }

  const expiryHint = expired
    ? "链接已过期，选择新的有效期即可恢复"
    : expiresAt
      ? `${new Date(expiresAt).toLocaleString("zh-CN", {
          month: "short",
          day: "numeric",
          hour: "2-digit",
          minute: "2-digit",
        })} 失效`
      : "长期有效";

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button
          type="button"
          title={isPublic ? "已公开，点击管理" : "分享设置"}
          className={cnShareBtn(isPublic)}
        >
          <Globe className="size-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-80">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">公开访问</p>
            <p className="mt-0.5 text-xs text-muted-foreground">
              开启后任何人可通过链接阅读此笔记
            </p>
          </div>
          <Switch checked={isPublic} disabled={busy} onCheckedChange={(v) => void toggle(v)} />
        </div>

        {isPublic && (
          <div className="mt-3 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-muted-foreground">
                有效期
              </span>
              <span
                className={cn(
                  "text-xs",
                  expired ? "text-destructive" : "text-muted-foreground",
                )}
              >
                {expiryHint}
              </span>
            </div>
            <div className="grid grid-cols-4 gap-1">
              {EXPIRY_OPTIONS.map(({ label, days }) => {
                const isCurrent = days === null ? expiresAt === null : false;
                return (
                  <button
                    key={label}
                    type="button"
                    disabled={busy}
                    onClick={() => void setExpiry(days)}
                    className={cn(
                      "rounded-lg border px-1 py-1.5 text-xs transition-colors",
                      isCurrent
                        ? "border-primary bg-accent text-accent-foreground"
                        : "border-border text-muted-foreground hover:bg-muted",
                    )}
                  >
                    {label}
                  </button>
                );
              })}
            </div>
            {expired && (
              <p className="text-xs text-destructive">
                链接已过期，选择新的有效期即可恢复访问
              </p>
            )}
          </div>
        )}

        {isPublic && slug && !expired && (
          <div className="mt-3 flex items-center gap-2">
            <div className="flex h-8 min-w-0 flex-1 items-center gap-1.5 rounded-lg bg-muted px-2">
              <Link2 className="size-3.5 shrink-0 text-muted-foreground" />
              <span className="truncate text-xs text-muted-foreground">
                /p/{slug}
              </span>
            </div>
            <Button size="sm" variant="outline" className="h-8 shrink-0" onClick={() => void copyLink()}>
              {copied ? <Check className="size-3.5 text-primary" /> : <Copy className="size-3.5" />}
              {copied ? "已复制" : "复制"}
            </Button>
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

function cnShareBtn(active: boolean) {
  return [
    "flex size-8 items-center justify-center rounded-lg transition-colors",
    active
      ? "text-primary hover:bg-accent"
      : "text-muted-foreground hover:bg-muted hover:text-foreground",
  ].join(" ");
}
