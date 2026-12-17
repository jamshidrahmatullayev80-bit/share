# LinkPhone PRO

**Your Phone. Your PC. One Connection.**

LinkPhone PRO is an Android-to-Ubuntu and web phone integration platform built with a Python FastAPI + SQLAlchemy backend, an Express/WebSocket live server, a React + TypeScript + Three.js + Framer Motion + GSAP + Lottie frontend, a Python Ubuntu ADB/scrcpy agent, and a Kotlin Android application.

## Project Structure

```text
linkphone-pro/
├── backend/              # Python 3.12+ FastAPI, SQLAlchemy, SQLite, JWT, WebSockets, pytest/unittest
├── ubuntu-agent/         # Python ADB + scrcpy desktop bridge for USB & Wi-Fi Android devices
├── android/LinkPhoneAndroid/  # Kotlin Android Studio project (MediaProjection, NotificationListener, Accessibility)
├── src/                  # React + TypeScript + Vite + Tailwind + Three.js frontend & Mobile Web Companion
├── server/ & server.ts   # Port-3000 Express + WebSocket + SQLite runtime server
├── scripts/              # Ubuntu install.sh, start.sh, stop.sh, uninstall.sh
├── docs/                 # Android permission guides
└── docker-compose.yml
```

## Quick Start (Ubuntu Linux)

```bash
chmod +x scripts/*.sh
./scripts/install.sh
./scripts/start.sh
```

To attach a USB or Wi-Fi Android device via the Ubuntu Agent:

```bash
.venv/bin/python -m ubuntu-agent.main --server http://localhost:3000 --code <6-DIGIT-CODE>
```

## Running Tests

```bash
# Python security, JWT, pairing expiration, rate-limiter, and path-confinement tests
python3 -m unittest backend/tests/test_security_and_pairing.py -v

# Full FastAPI E2E suite (on Ubuntu venv with pytest)
.venv/bin/pytest backend/tests/test_fastapi_e2e.py -v

# Node + Express + WebSocket + SQLite integration test
npx tsx server/integration.test.ts
```
