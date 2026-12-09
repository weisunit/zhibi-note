"use client";

import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import rehypeHighlight from "rehype-highlight";
import rehypeRaw from "rehype-raw";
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
  components,
}: {
  content: string;
  className?: string;
  /** 允许内联 HTML（日记卡片用，下划线等）；笔记正文默认纯 Markdown */
  allowRaw?: boolean;
  components?: React.ComponentProps<typeof ReactMarkdown>["components"];
}) {
  return (
    <div className={cn("note-prose", className)}>
      <ReactMarkdown
        components={{
          img: ({ node: _node, ...props }) => (
            <img {...props} loading="lazy" decoding="async" />
          ),
          ...components,
        }}
        remarkPlugins={[remarkGfm]}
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
