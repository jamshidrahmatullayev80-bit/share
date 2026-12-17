#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
PID_DIR="${PROJECT_ROOT}/.pids"

for name in backend frontend agent; do
  PID_FILE="${PID_DIR}/${name}.pid"
  if [[ -f "${PID_FILE}" ]]; then
    PID="$(cat "${PID_FILE}")"
    if kill -0 "${PID}" 2>/dev/null; then
      kill "${PID}" || true
      echo "Stopped ${name} (PID ${PID})"
    fi
    rm -f "${PID_FILE}"
  fi
done

echo "LinkPhone PRO stopped."
