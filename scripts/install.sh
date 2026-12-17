#!/usr/bin/env bash
set -euo pipefail

PROJECT_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
echo "==> LinkPhone PRO Ubuntu Installer"

# 1. Detect Ubuntu / Debian-based OS
if [[ -f /etc/os-release ]]; then
  . /etc/os-release
  echo "Detected OS: ${PRETTY_NAME:-Unknown}"
  if [[ "${ID:-}" != "ubuntu" && "${ID_LIKE:-}" != *"ubuntu"* && "${ID_LIKE:-}" != *"debian"* ]]; then
    echo "Warning: This script targets Ubuntu Linux. Proceeding anyway..."
  fi
fi

# 2. Check Python 3.11+ / 3.12+
if ! command -v python3 >/dev/null 2>&1; then
  echo "Error: python3 is not installed. Run: sudo apt-get update && sudo apt-get install -y python3 python3-venv python3-pip"
  exit 1
fi
PY_VER="$(python3 -c 'import sys; print(f"{sys.version_info.major}.{sys.version_info.minor}")')"
echo "Python version: ${PY_VER}"

# 3. Install Ubuntu system dependencies (ADB, scrcpy, venv)
if command -v apt-get >/dev/null 2>&1; then
  echo "==> Checking ADB and scrcpy availability..."
  if ! command -v adb >/dev/null 2>&1 || ! command -v scrcpy >/dev/null 2>&1; then
    echo "Installing android-tools-adb, scrcpy, and python3-venv (requires sudo)..."
    sudo apt-get update -y
    sudo apt-get install -y android-tools-adb scrcpy python3-venv python3-pip
  fi
fi

command -v adb >/dev/null 2>&1 && echo "ADB ready: $(adb version | head -n1)" || echo "Warning: adb not found"
command -v scrcpy >/dev/null 2>&1 && echo "scrcpy ready: $(scrcpy --version | head -n1)" || echo "Warning: scrcpy not found"

# 4. Create Python virtual environment and install backend + agent dependencies
echo "==> Setting up Python virtual environment..."
python3 -m venv "${PROJECT_ROOT}/.venv"
"${PROJECT_ROOT}/.venv/bin/pip" install --upgrade pip
"${PROJECT_ROOT}/.venv/bin/pip" install -r "${PROJECT_ROOT}/backend/requirements.txt"
"${PROJECT_ROOT}/.venv/bin/pip" install -r "${PROJECT_ROOT}/ubuntu-agent/requirements.txt"

# 5. Install and build frontend dependencies
if command -v npm >/dev/null 2>&1; then
  echo "==> Installing Node/Frontend dependencies..."
  (cd "${PROJECT_ROOT}" && npm install && npm run build)
else
  echo "Warning: npm not found. Install Node.js 20+ to build the React frontend."
fi

# 6. Configure .env if missing
if [[ ! -f "${PROJECT_ROOT}/.env" && -f "${PROJECT_ROOT}/.env.example" ]]; then
  cp "${PROJECT_ROOT}/.env.example" "${PROJECT_ROOT}/.env"
  SECRET="$(python3 -c 'import secrets; print(secrets.token_hex(32))')"
  sed -i "s|^LINKPHONE_JWT_SECRET=.*|LINKPHONE_JWT_SECRET=${SECRET}|" "${PROJECT_ROOT}/.env"
  echo "Generated local .env with cryptographic JWT secret."
fi

# 7. Create Ubuntu desktop launcher
DESKTOP_DIR="${HOME}/.local/share/applications"
if [[ -d "${HOME}/.local/share" ]]; then
  mkdir -p "${DESKTOP_DIR}"
  cat > "${DESKTOP_DIR}/linkphone-pro.desktop" <<EOF
[Desktop Entry]
Type=Application
Name=LinkPhone PRO
Comment=Phone-to-Ubuntu Control Platform
Exec=${PROJECT_ROOT}/scripts/start.sh
Terminal=true
Categories=Utility;Network;
EOF
  chmod +x "${DESKTOP_DIR}/linkphone-pro.desktop"
  echo "Desktop launcher created at ${DESKTOP_DIR}/linkphone-pro.desktop"
fi

chmod +x "${PROJECT_ROOT}/scripts/"*.sh
echo "==> Installation complete. Launch with: ./scripts/start.sh"
