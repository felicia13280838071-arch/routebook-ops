#!/usr/bin/env bash
set -eu

routebook_root="$(cd "$(dirname "$0")/.." && pwd)"
routebook_python="$routebook_root/backend/.venv/bin/python"
routebook_next="$routebook_root/frontend/node_modules/next/dist/bin/next"
routebook_api_port="${ROUTEBOOK_API_PORT:-8000}"
routebook_ui_port="${ROUTEBOOK_UI_PORT:-3005}"

if [[ ! -x "$routebook_python" || ! -f "$routebook_next" ]]; then
  printf '%s\n' '缺少项目依赖，请先按照 README 的首次安装步骤完成配置。' >&2
  exit 1
fi

export BACKEND_URL="http://127.0.0.1:$routebook_api_port"
export NEXT_TELEMETRY_DISABLED=1
(
  cd "$routebook_root/frontend"
  node scripts/build-demo.mjs
  node "$routebook_next" build
)

(
  cd "$routebook_root/backend"
  exec "$routebook_python" -m uvicorn app.main:app --no-access-log --host 127.0.0.1 --port "$routebook_api_port"
) &
routebook_api_pid=$!

(
  cd "$routebook_root/frontend"
  exec node "$routebook_next" start --hostname 127.0.0.1 --port "$routebook_ui_port"
) &
routebook_ui_pid=$!

finish_routebook() {
  kill "$routebook_ui_pid" "$routebook_api_pid" 2>/dev/null || true
  wait "$routebook_ui_pid" "$routebook_api_pid" 2>/dev/null || true
}
trap finish_routebook EXIT
trap 'exit 0' INT TERM

printf '路书运营台 http://127.0.0.1:%s/，按 Ctrl+C 停止。\n' "$routebook_ui_port"
while kill -0 "$routebook_api_pid" 2>/dev/null && kill -0 "$routebook_ui_pid" 2>/dev/null; do
  sleep 1
done
printf '%s\n' '有一项服务退出，请检查上方终端日志。' >&2
exit 1
