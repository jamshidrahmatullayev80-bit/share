"""CLI entrypoint for the LinkPhone PRO Ubuntu Desktop Agent."""
from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from pathlib import Path

import httpx

from .adb_manager import AdbManager
from .connection_manager import UbuntuConnectionManager


SESSION_FILE = Path.home() / ".linkphone_agent.json"


def _load_saved_session(server: str, serial: str) -> tuple[str | None, str | None]:
    try:
        if not SESSION_FILE.exists():
            return None, None
        data = json.loads(SESSION_FILE.read_text(encoding="utf-8"))
        if data.get("server") == server.rstrip("/") and data.get("serial") == serial:
            return data.get("token"), data.get("device_id")
    except Exception:
        pass
    return None, None


def _save_session(server: str, serial: str, device_id: str, token: str) -> None:
    try:
        payload = {
            "server": server.rstrip("/"),
            "serial": serial,
            "device_id": device_id,
            "token": token,
        }
        SESSION_FILE.write_text(json.dumps(payload, indent=2), encoding="utf-8")
        os.chmod(SESSION_FILE, 0o600)
    except Exception:
        pass


def main() -> int:
    parser = argparse.ArgumentParser(description="LinkPhone PRO Ubuntu ADB/scrcpy Agent")
    parser.add_argument("--server", default="http://localhost:3000", help="Backend server base URL")
    parser.add_argument("--code", help="6-digit pairing code from LinkPhone PRO dashboard")
    parser.add_argument("--serial", help="Specific ADB device serial (auto-detected if omitted)")
    parser.add_argument("--token", help="Existing device JWT token")
    parser.add_argument("--device-id", help="Existing paired device ID")
    parser.add_argument("--reset", action="store_true", help="Ignore saved agent session")
    args = parser.parse_args()

    adb = AdbManager()
    if not adb.is_available():
        print("Error: adb not found. Install android-tools-adb on Ubuntu first.", file=sys.stderr)
        return 1

    devices = [d for d in adb.list_devices() if d.state == "device"]
    if not devices:
        print("Error: No authorized ADB devices found. Enable USB debugging on Android.", file=sys.stderr)
        return 1

    target = next((d for d in devices if d.serial == args.serial), devices[0])
    print(f"Detected Android device: {target.model} ({target.serial}) via {target.transport}")

    token = args.token
    device_id = args.device_id
    if not args.reset and (not token or not device_id) and not args.code:
        token, device_id = _load_saved_session(args.server, target.serial)
        if token and device_id:
            print(f"Resuming saved LinkPhone session for device {device_id}")

    if not token or not device_id:
        if not args.code:
            print("Error: Provide --code <6-digit> or --token + --device-id.", file=sys.stderr)
            return 1
        level, charging = adb.get_battery_status(target.serial)
        android_ver = adb.get_android_version(target.serial)
        resp = httpx.post(
            f"{args.server.rstrip('/')}/api/pairing/confirm",
            json={
                "code": args.code,
                "confirmed": True,
                "deviceName": f"{target.model} (Ubuntu ADB)",
                "model": target.model,
                "androidVersion": android_ver,
                "connectionType": target.transport,
                "batteryLevel": level,
                "isCharging": charging,
                "remoteControlAuthorized": True,
                "screenMirrorAuthorized": True,
                "notificationsAuthorized": True,
            },
            timeout=15.0,
        )
        resp.raise_for_status()
        data = resp.json()
        token = data["deviceToken"]
        device_id = data["device"]["id"]
        _save_session(args.server, target.serial, device_id, token)
        print(f"Paired device ID: {device_id} (saved to {SESSION_FILE})")

    manager = UbuntuConnectionManager(args.server, token, device_id, target.serial)
    asyncio.run(manager.run())
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
