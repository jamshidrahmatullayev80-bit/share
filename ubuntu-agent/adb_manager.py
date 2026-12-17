"""Safe ADB integration for Ubuntu Linux (USB and Wi-Fi Android debugging)."""
from __future__ import annotations

import re
import shlex
import shutil
import subprocess
from dataclasses import dataclass


ALLOWED_NAV_KEYS = {
    "back": "4",      # KEYCODE_BACK
    "home": "3",      # KEYCODE_HOME
    "recents": "187", # KEYCODE_APP_SWITCH
}

ALLOWED_INPUT_KEYS = {
    "enter": "66",     # KEYCODE_ENTER
    "backspace": "67", # KEYCODE_DEL
}


@dataclass
class AdbDeviceInfo:
    serial: str
    state: str
    model: str
    transport: str


class AdbManager:
    def __init__(self) -> None:
        self.adb_bin = shutil.which("adb") or "adb"

    def is_available(self) -> bool:
        return shutil.which("adb") is not None

    def _run(self, args: list[str], timeout: float = 8.0) -> str:
        proc = subprocess.run(
            [self.adb_bin, *args],
            capture_output=True,
            text=True,
            timeout=timeout,
            check=False,
        )
        if proc.returncode != 0:
            raise RuntimeError(proc.stderr.strip() or f"adb exited with code {proc.returncode}")
        return proc.stdout.strip()

    def list_devices(self) -> list[AdbDeviceInfo]:
        output = self._run(["devices", "-l"])
        devices: list[AdbDeviceInfo] = []
        for line in output.splitlines()[1:]:
            line = line.strip()
            if not line:
                continue
            parts = line.split()
            serial = parts[0]
            state = parts[1] if len(parts) > 1 else "unknown"
            model_match = re.search(r"model:([^\s]+)", line)
            model = model_match.group(1) if model_match else "Android"
            transport = "ADB Wi-Fi" if ":" in serial else "ADB USB"
            devices.append(AdbDeviceInfo(serial=serial, state=state, model=model, transport=transport))
        return devices

    def get_android_version(self, serial: str) -> str:
        ver = self._run(["-s", serial, "shell", "getprop", "ro.build.version.release"])
        return f"Android {ver}" if ver else "Android"

    def get_battery_status(self, serial: str) -> tuple[int | None, bool]:
        out = self._run(["-s", serial, "shell", "dumpsys", "battery"])
        level = None
        charging = False
        for line in out.splitlines():
            stripped = line.strip()
            if stripped.startswith("level:"):
                try:
                    level = int(stripped.split(":", 1)[1].strip())
                except ValueError:
                    pass
            elif stripped.startswith(("AC powered:", "USB powered:", "Wireless powered:")):
                if stripped.endswith("true"):
                    charging = True
        return level, charging

    def get_screen_size(self, serial: str) -> tuple[int, int]:
        out = self._run(["-s", serial, "shell", "wm", "size"])
        match = re.search(r"(\d+)x(\d+)", out)
        if not match:
            return 1080, 2400
        return int(match.group(1)), int(match.group(2))

    def send_tap(self, serial: str, norm_x: float, norm_y: float) -> None:
        width, height = self.get_screen_size(serial)
        px = max(0, min(width - 1, int(norm_x * width)))
        py = max(0, min(height - 1, int(norm_y * height)))
        self._run(["-s", serial, "shell", "input", "tap", str(px), str(py)])

    def send_swipe(
        self, serial: str, x1: float, y1: float, x2: float, y2: float, duration_ms: int = 250
    ) -> None:
        width, height = self.get_screen_size(serial)
        px1 = max(0, min(width - 1, int(x1 * width)))
        py1 = max(0, min(height - 1, int(y1 * height)))
        px2 = max(0, min(width - 1, int(x2 * width)))
        py2 = max(0, min(height - 1, int(y2 * height)))
        self._run(
            ["-s", serial, "shell", "input", "swipe", str(px1), str(py1), str(px2), str(py2), str(duration_ms)]
        )

    def send_text(self, serial: str, text: str) -> None:
        # Escape shell metacharacters safely before passing to Android `input text`
        safe = re.sub(r"[^a-zA-Z0-9 .,!?@#%&()_+\-=:/]", "", text)[:200]
        if not safe:
            return
        encoded = safe.replace(" ", "%s")
        self._run(["-s", serial, "shell", "input", "text", shlex.quote(encoded)])

    def send_key(self, serial: str, key: str) -> None:
        keycode = ALLOWED_INPUT_KEYS.get(key)
        if not keycode:
            raise ValueError(f"Unsupported input key: {key}")
        self._run(["-s", serial, "shell", "input", "keyevent", keycode])

    def send_nav(self, serial: str, key: str) -> None:
        keycode = ALLOWED_NAV_KEYS.get(key)
        if not keycode:
            raise ValueError(f"Unsupported nav key: {key}")
        self._run(["-s", serial, "shell", "input", "keyevent", keycode])

    def dial_number(self, serial: str, phone_number: str) -> None:
        sanitized = re.sub(r"[^\d+*#]", "", phone_number)[:24]
        if not sanitized:
            raise ValueError("Phone number is empty or invalid")
        self._run(
            [
                "-s",
                serial,
                "shell",
                "am",
                "start",
                "-a",
                "android.intent.action.DIAL",
                "-d",
                f"tel:{sanitized}",
            ]
        )

    def enable_wifi_adb(self, serial: str, port: int = 5555) -> str:
        self._run(["-s", serial, "tcpip", str(port)])
        ip_out = self._run(["-s", serial, "shell", "ip", "route"])
        match = re.search(r"src\s+(\d+\.\d+\.\d+\.\d+)", ip_out)
        if not match:
            raise RuntimeError("Could not determine Android Wi-Fi IP address")
        ip_addr = match.group(1)
        return self._run(["connect", f"{ip_addr}:{port}"])

    def push_file(self, serial: str, local_path: str, remote_dir: str = "/sdcard/Download/") -> str:
        return self._run(["-s", serial, "push", local_path, remote_dir], timeout=60.0)

    def pull_file(self, serial: str, remote_path: str, local_path: str) -> str:
        return self._run(["-s", serial, "pull", remote_path, local_path], timeout=60.0)
