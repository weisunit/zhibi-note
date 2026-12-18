/* 执笔 Service Worker：预缓存应用壳 + 静态资源 cache-first + 页面离线兜底 */
const CACHE = "vn-cache-v2";

self.addEventListener("install", (event) => {
  self.skipWaiting();
  event.waitUntil(
    caches
      .open(CACHE)
      .then((c) =>
        c.addAll(["/", "/login", "/manifest.webmanifest"]).catch(() => {}),
      ),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(keys.filter((k) => k.startsWith("vn-cache-") && k !== CACHE).map((k) => caches.delete(k))),
      )
      .then(() => self.clients.claim()),
  );
});

// 首次注册时页面脚本往往已加载，补齐当前构建的静态资源。私有 API 从不进入 Cache Storage。
self.addEventListener("message", (event) => {
  if (event.data?.type !== "warm" || !Array.isArray(event.data.urls)) return;
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await Promise.allSettled(event.data.urls.map(async (name) => {
      const url = new URL(name, self.location.origin);
      if (url.origin !== self.location.origin) return;
      if (url.pathname.startsWith("/_next/static/")) {
        if (!await cache.match(url)) await cache.add(url);
      } else if (url.pathname === "/" && !url.search) {
        const page = await fetch("/", { cache: "no-store" });
        if (page.ok && !page.redirected) await cache.put("/", page);
      }
    }));
  })());
});

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  // 只处理同源；API 与公开分享页始终走网络
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;
  if (url.pathname.startsWith("/p/")) return;
  if (request.mode !== "navigate" && !url.pathname.startsWith("/_next/static/") && url.pathname !== "/icon.svg") return;

  // 静态资源：缓存优先；页面：网络优先，失败回退缓存
  const isStatic =
    url.pathname.startsWith("/_next/static") || url.pathname === "/icon.svg";

  if (isStatic) {
    event.respondWith(
      caches.match(request).then(
        (hit) =>
          hit ||
          fetch(request).then((res) => {
            if (res.ok) {
              const copy = res.clone();
              caches.open(CACHE).then((c) => c.put(request, copy));
            }
            return res;
          }),
      ),
    );
    return;
  }

  event.respondWith(
    fetch(request)
      .then((res) => {
        if (res.ok && !res.redirected && request.mode === "navigate") {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(request, copy));
        }
        return res;
      })
      .catch(() =>
        caches.match(request).then(
          (hit) => hit || caches.match("/"),
        ),
      ),
  );
});
