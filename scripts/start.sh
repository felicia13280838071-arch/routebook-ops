#!/usr/bin/env bash
# First-run helper. Never source the user's .env in a shell.
set -eu
routebook_root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$routebook_root"
case "${1:-}" in
  --demo) export ROUTEBOOK_DEMO_MODE=true ;;
  "") ;;
  *) printf '%s\n' '用法: bash scripts/start.sh [--demo]' >&2; exit 2 ;;
esac
for routebook_tool in python3 node npm; do
  if ! command -v "$routebook_tool" >/dev/null; then
    printf '缺少 %s。推荐 Python 3.14、Node.js 24 和 npm 11。\n' "$routebook_tool" >&2
    exit 1
  fi
done
if [[ ! -f .env ]]; then
  (umask 077; cp -n .env.example .env)
fi
if [[ ! -x backend/.venv/bin/python ]]; then
  python3 -m venv backend/.venv
fi
if [[ ! -f backend/.venv/.routebook-lock ]] || ! cmp -s backend/requirements.lock backend/.venv/.routebook-lock; then
  backend/.venv/bin/python -m pip install -r backend/requirements.lock
  cp backend/requirements.lock backend/.venv/.routebook-lock
fi
if [[ ! -f frontend/node_modules/next/dist/bin/next || ! -d frontend/node_modules/esbuild ]] ||
   ! cmp -s frontend/package-lock.json frontend/node_modules/.routebook-lock; then
  npm --prefix frontend ci
  cp frontend/package-lock.json frontend/node_modules/.routebook-lock
fi
exec bash scripts/dev-local.sh
