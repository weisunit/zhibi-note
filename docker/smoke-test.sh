#!/bin/bash
# Docker 自托管冒烟测试：对 localhost:3100 依次验证登录/保护路由/静态资源/proxy
# NOTE_PASSWORD 从项目 .env.local 读取（dotenv 格式含 shell 特殊字符，不能 source）
BASE=http://127.0.0.1:3100
PASS=0; FAIL=0
PROJECT_DIR="$(cd "$(dirname "$0")/.." && pwd)"
NOTE_PASSWORD=$(node --env-file="$PROJECT_DIR/.env.local" -e "console.log(process.env.NOTE_PASSWORD)")
[ -n "$NOTE_PASSWORD" ] || { echo "FAIL: NOTE_PASSWORD not found in .env.local"; exit 1; }
ok()   { PASS=$((PASS+1)); echo "PASS: $1"; }
fail() { FAIL=$((FAIL+1)); echo "FAIL: $1"; }

# 1) 根路径应 307 到 /login
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/)
[ "$code" = "307" ] && ok "GET / -> 307" || fail "GET / -> got $code (want 307)"

# 2) 登录页 200 且含表单
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/login)
[ "$code" = "200" ] && ok "GET /login -> 200" || fail "GET /login -> $code"

# 3) 安全头（next.config headers 在 Docker 生效）
csp=$(curl -s -D - -o /dev/null $BASE/login | grep -ci "content-security-policy")
[ "$csp" -ge 1 ] && ok "CSP header present" || fail "CSP header missing"

# 4) 正确密码登录 → 200 + 会话 cookie
resp=$(curl -s -D - -o /dev/null -X POST $BASE/api/auth \
  -H "Content-Type: application/json" \
  -d "{\"password\": \"$NOTE_PASSWORD\"}")
code=$(echo "$resp" | head -1 | grep -o "200" | head -1)
cookie=$(echo "$resp" | grep -io "vn_session=[^;]*" | head -1)
[ -n "$cookie" ] && ok "POST /api/auth (correct) -> cookie set" || fail "POST /api/auth no cookie"

# 5) 带会话访问受保护 API → 200（验证 Neon 连通）
code=$(curl -s -o /tmp/notes.json -w "%{http_code}" $BASE/api/notes -H "Cookie: $cookie")
[ "$code" = "200" ] && ok "GET /api/notes (auth) -> 200" || fail "GET /api/notes -> $code"
node -e "const d=require('/tmp/notes.json'); if(!Array.isArray(d.notes)) process.exit(1)" 2>/dev/null \
  && ok "notes JSON shape ok" || fail "notes JSON shape wrong"

# 6) 无会话访问受保护 API → 401
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/api/notes)
[ "$code" = "401" ] && ok "GET /api/notes (no auth) -> 401" || fail "GET /api/notes -> $code (want 401)"

# 7) 错误密码 → 401
code=$(curl -s -o /dev/null -w "%{http_code}" -X POST $BASE/api/auth \
  -H "Content-Type: application/json" -d '{"password":"definitely-wrong"}')
[ "$code" = "401" ] && ok "POST /api/auth (wrong) -> 401" || fail "POST /api/auth (wrong) -> $code"

# 8) 公开分享 slug 校验（proxy）：非法 slug → 404
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/p/short)
[ "$code" = "404" ] && ok "GET /p/short -> 404 (proxy slug guard)" || fail "GET /p/short -> $code"

# 9) 静态资源：登录页引用的 _next/static 资源 200
asset=$(curl -s $BASE/login | grep -o '/_next/static/chunks/[^"]*\.js' | head -1)
if [ -n "$asset" ]; then
  code=$(curl -s -o /dev/null -w "%{http_code}" $BASE$asset)
  [ "$code" = "200" ] && ok "static asset -> 200" || fail "static asset -> $code"
else
  fail "no _next/static asset found on /login"
fi

# 10) 文件夹 API（auth）
code=$(curl -s -o /dev/null -w "%{http_code}" $BASE/api/folders -H "Cookie: $cookie")
[ "$code" = "200" ] && ok "GET /api/folders (auth) -> 200" || fail "GET /api/folders -> $code"

echo "----"
echo "pass=$PASS fail=$FAIL"
[ $FAIL -eq 0 ]
