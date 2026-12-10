#!/bin/bash
# 一条龙出货：推私有仓(origin=Gitea) → 同步公开仓(public=zhibi-note, 发布镜像)
#           → 同步部署源(deploy=zhibi 私有仓, 快照链, 触发 Vercel 生产部署)。
# 防泄漏用 python 精确匹配：本机 grep 是 ugrep，中文文件名正则不可靠。
set -e
cd "$(dirname "$0")/.."

leaked=$(git ls-files | python3 -c "
import sys
keys = ['规划', '审查', '经验', '优化']
hits = []
for p in sys.stdin.read().splitlines():
    if any(k in p for k in keys):
        hits.append(p)
    elif p.endswith('.env') or (p.startswith('.env.') and p not in ('.env.example', '.env.docker.example')):
        hits.append(p)
print(';'.join(hits))
")
if [ -n "$leaked" ]; then
  echo "ABORT: 内部文件出现在跟踪列表：$leaked" >&2
  exit 1
fi

echo "1/3 push origin (Gitea)..."
git push origin main

echo "2/3 sync public repo (zhibi-note, open-source mirror)..."
# fetch 与 push 同样要走代理（此前 fetch 裸直连，代理抖动即 HTTP2 framing 错误）
git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 fetch public
parent=$(git rev-parse public/main 2>/dev/null || true)
tree=$(git write-tree)
msg="sync from private repo @ $(git rev-parse --short HEAD)"
if [ -n "$parent" ]; then
  commit=$(printf '%s' "$msg" | git commit-tree "$tree" -p "$parent")
  pushcmd=(git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 push public "${commit}:refs/heads/main")
else
  commit=$(printf '%s' "$msg" | git commit-tree "$tree")
  pushcmd=(git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 push public "${commit}:refs/heads/main" --force)
fi
# 代理链路偶发 HTTP2/连接抖动：最多重试 3 次
for i in 1 2 3; do
  if "${pushcmd[@]}"; then break; fi
  [ "$i" = 3 ] && { echo "ABORT: public push failed after 3 attempts" >&2; exit 1; }
  echo "retry $i/3..." >&2
  sleep 6
done

echo "3/3 sync deploy source (zhibi private repo, triggers Vercel deploy)..."
git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 fetch deploy
parent=$(git rev-parse deploy/main 2>/dev/null || true)
tree=$(git write-tree)
msg="sync from private repo @ $(git rev-parse --short HEAD)"
if [ -n "$parent" ]; then
  commit=$(printf '%s' "$msg" | git commit-tree "$tree" -p "$parent")
  pushcmd=(git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 push deploy "${commit}:refs/heads/main")
else
  commit=$(printf '%s' "$msg" | git commit-tree "$tree")
  pushcmd=(git -c http.proxy="${HTTPS_PROXY:-http://192.168.3.10:10808}" -c http.version=HTTP/1.1 push deploy "${commit}:refs/heads/main" --force)
fi
for i in 1 2 3; do
  if "${pushcmd[@]}"; then break; fi
  [ "$i" = 3 ] && { echo "ABORT: deploy push failed after 3 attempts" >&2; exit 1; }
  echo "retry $i/3..." >&2
  sleep 6
done
echo "done. public snapshot: $(git rev-parse --short public/main) | deploy snapshot: $(git rev-parse --short "$commit") → Vercel building"
