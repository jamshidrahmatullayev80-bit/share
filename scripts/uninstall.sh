#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
"${PROJECT_ROOT}/scripts/stop.sh" || true

rm -rf "${PROJECT_ROOT}/.venv" "${PROJECT_ROOT}/.pids"
rm -f "${HOME}/.local/share/applications/linkphone-pro.desktop"

echo "Removed virtual environment and desktop launcher."
echo "Local SQLite database and uploaded files in ${PROJECT_ROOT}/storage were preserved; remove manually if desired."
