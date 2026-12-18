"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
import { remarkWiki, remarkTags } from "@/lib/note-links";
import { cn } from "@/lib/utils";

/**
 * 阅读视图：Markdown → 排版良好的 HTML（表格/任务清单/代码高亮）。
 * 样式走 .note-prose（globals.css），支持暗色。
 * 图片懒加载（Blob 直链在弱网下按需加载，减少首屏传输）。
 */
export function MarkdownView({
  content,
  className,
  allowRaw,
  wiki,
  tags,
  components,
}: {
  content: string;
  className?: string;
  /** 允许内联 HTML（日记卡片用，下划线等）；笔记正文默认纯 Markdown */
  allowRaw?: boolean;
  tags?: boolean;
  wiki?: boolean;
  components?: React.ComponentProps<typeof ReactMarkdown>["components"];
}) {
  return (
    <div className={cn("note-prose", className)}>
      <ReactMarkdown
        components={{
          // Markdown 图片可来自任意图床，尺寸未知，保留浏览器原生比例与响应式源。
          img: ({ src, alt, title, width, height, srcSet, sizes, className }) => (
            <picture>
              <img
                src={src}
                alt={alt ?? ""}
                title={title}
                width={width}
                height={height}
                srcSet={srcSet}
                sizes={sizes}
                className={className}
                loading="lazy"
                decoding="async"
              />
            </picture>
          ),
          ...components,
        }}
        remarkPlugins={[remarkGfm, ...(wiki ? [remarkWiki] : []), ...(tags ? [remarkTags] : [])]}
        rehypePlugins={[
          [rehypeHighlight, { detect: false, ignoreMissing: true }],
          ...(allowRaw ? [rehypeRaw] : []),
        ]}
      >
        {content}
      </ReactMarkdown>
    </div>
  );
}
