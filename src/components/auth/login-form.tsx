"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Loader2, PenLine } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

export function LoginForm() {
  const router = useRouter();
  // 仅接受站内相对路径，防开放重定向（//evil.com 会被浏览器解析为协议相对外链）
  const rawFrom = useSearchParams().get("from");
  const from =
    rawFrom && rawFrom.startsWith("/") && !rawFrom.startsWith("//") ? rawFrom : "/";
  const [password, setPassword] = useState("");
  const [error, setError] = useState(false);
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!password || loading) return;
    setLoading(true);
    setError(false);
    try {
      const res = await fetch("/api/auth", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ password }),
      });
      if (!res.ok) {
        setError(true);
        setLoading(false);
        return;
      }
      router.replace(from);
      router.refresh();
    } catch {
      setError(true);
      setLoading(false);
    }
  }

  return (
    <div className="w-full max-w-sm rounded-2xl border border-border bg-card p-8 shadow-float">
      <div className="mb-8 flex flex-col items-center gap-3">
        <div className="flex size-12 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-soft">
          <PenLine className="size-6" strokeWidth={1.75} />
        </div>
        <div className="text-center">
          <h1 className="text-lg font-semibold tracking-tight">执笔</h1>
          <p className="mt-0.5 text-sm font-medium tracking-wide text-primary/80">
            落笔即所得
          </p>
          <p className="mt-1 text-sm text-muted-foreground">输入密码进入你的笔记</p>
        </div>
      </div>

      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          type="password"
          placeholder="密码"
          value={password}
          autoFocus
          onChange={(e) => {
            setPassword(e.target.value);
            setError(false);
          }}
          aria-invalid={error}
          className="h-10 text-center tracking-widest"
        />
        {error && (
          <p className="text-center text-xs text-destructive" role="alert">
            密码不正确，请重试
          </p>
        )}
        <Button type="submit" className="h-10 w-full" disabled={loading || !password}>
          {loading && <Loader2 className="size-4 animate-spin" />}
          进入
        </Button>
      </form>
    </div>
  );
}
