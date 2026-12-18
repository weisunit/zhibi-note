"use client";

import { useEffect } from "react";

/** 生产环境注册 Service Worker（PWA 离线基础） */
export function SWRegister() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production") return;
    if (!("serviceWorker" in navigator)) return;
    void navigator.serviceWorker.register("/sw.js").then(async () => {
      const worker = await navigator.serviceWorker.ready;
      const urls = performance.getEntriesByType("resource")
        .map(r => new URL(r.name, location.href))
        .filter(u => u.origin === location.origin && u.pathname.startsWith("/_next/static/"))
        .map(u => u.href);
      if (location.pathname === "/") urls.push("/");
      worker.active?.postMessage({ type: "warm", urls });
    }).catch(() => {});
  }, []);
  return null;
}
