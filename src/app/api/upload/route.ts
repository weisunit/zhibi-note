import { NextResponse } from "next/server";
import { put } from "@vercel/blob";
import { hasValidSession } from "@/lib/auth";

const MAX_SIZE = 5 * 1024 * 1024; // 5MB
// type → 安全扩展名映射：扩展名按服务端校验过的 MIME 派生，不再照存客户端
// 文件名（可伪造 .html/.svg 等，P2-5 双校验）。不含 SVG——公开 URL 的 SVG
// 是内嵌脚本载体（XSS），单用户笔记没有需要 SVG 上传的场景
const EXT_BY_TYPE: Record<string, string> = {
  "image/png": ".png",
  "image/jpeg": ".jpg",
  "image/gif": ".gif",
  "image/webp": ".webp",
  "application/pdf": ".pdf",
  "text/plain": ".txt",
  "text/markdown": ".md",
  "application/msword": ".doc",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document":
    ".docx",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
  "application/zip": ".zip",
};
const ALLOWED_TYPES = new Set(Object.keys(EXT_BY_TYPE));

/** 文件/图片上传 → Vercel Blob，返回公开 URL */
export async function POST(request: Request) {
  if (!hasValidSession(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  if (!process.env.BLOB_READ_WRITE_TOKEN) {
    return NextResponse.json(
      { error: "Blob 存储未配置" },
      { status: 500 },
    );
  }

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "缺少文件" }, { status: 400 });
  }
  if (file.size > MAX_SIZE) {
    return NextResponse.json({ error: "文件不能超过 5MB" }, { status: 400 });
  }
  const type = file.type || "application/octet-stream";
  if (!ALLOWED_TYPES.has(type)) {
    return NextResponse.json(
      { error: `不支持的文件类型: ${type}` },
      { status: 400 },
    );
  }

  const ext = EXT_BY_TYPE[type] ?? ".bin";
  // 按年月分目录，随机文件名避免冲突
  const now = new Date();
  const key = `uploads/${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}/${Date.now()}-${Math.random().toString(36).slice(2, 10)}${ext}`;

  const blob = await put(key, file, {
    access: "public",
    addRandomSuffix: false,
  });

  return NextResponse.json({ url: blob.url, name: file.name, type });
}
