import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "执笔",
    short_name: "执笔",
    description: "个人 Markdown 笔记 · 墨水与纸 · 落笔即所得",
    start_url: "/",
    display: "standalone",
    background_color: "#fafaf8",
    theme_color: "#2e6f5e",
    icons: [
      {
        src: "/icon.svg",
        sizes: "any",
        type: "image/svg+xml",
        purpose: "any",
      },
    ],
  };
}
