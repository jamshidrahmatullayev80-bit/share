#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_DIR="${PROJECT_ROOT}/.pids"
mkdir -p "${PID_DIR}" "${PROJECT_ROOT}/storage"

if [[ -f "${PROJECT_ROOT}/.env" ]]; then
  set -a
  source "${PROJECT_ROOT}/.env"
  set +a
fi

echo "==> Starting LinkPhone PRO Python Backend (FastAPI + Uvicorn) on port 8000..."
"${PROJECT_ROOT}/.venv/bin/uvicorn" backend.app.main:app \
  --app-dir "${PROJECT_ROOT}" \
  --host 0.0.0.0 \
  --port 8000 \
  > "${PROJECT_ROOT}/storage/backend.log" 2>&1 &
echo $! > "${PID_DIR}/backend.pid"

echo "==> Starting LinkPhone PRO Web Frontend on port 3000..."
(cd "${PROJECT_ROOT}" && npm run start > "${PROJECT_ROOT}/storage/frontend.log" 2>&1 &)
echo $! > "${PID_DIR}/frontend.pid"

echo "LinkPhone PRO is running:"
echo "  Web UI:          http://localhost:3000"
echo "  Python API Docs: http://localhost:8000/api/docs"
echo "  Ubuntu Agent:    .venv/bin/python -m ubuntu-agent.main --server http://localhost:8000 --code <6-DIGIT>"
