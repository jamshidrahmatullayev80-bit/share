"""WebSocket and telemetry bridge connecting Ubuntu ADB/scrcpy to LinkPhone PRO."""
from __future__ import annotations

import asyncio
import base64
import io
import json
import subprocess

import websockets

from .adb_manager import AdbManager
from .scrcpy_manager import ScrcpyConfig, ScrcpyManager


class UbuntuConnectionManager:
    def __init__(self, server_url: str, token: str, device_id: str, serial: str) -> None:
        self.server_url = server_url.rstrip("/")
        self.token = token
        self.device_id = device_id
        self.serial = serial
        self.adb = AdbManager()
        self.scrcpy = ScrcpyManager()
        self._streaming_frames = False
        self._fps = 10
        self._resolution = "720p"

    def _ws_url(self) -> str:
        ws_base = self.server_url.replace("https://", "wss://").replace("http://", "ws://")
        return f"{ws_base}/ws?token={self.token}"

    def _capture_adb_jpeg_base64(self) -> str | None:
        """Capture real device framebuffer via `adb exec-out screencap -p` and compress as JPEG."""
        proc = subprocess.run(
            [self.adb.adb_bin, "-s", self.serial, "exec-out", "screencap", "-p"],
            capture_output=True,
            timeout=5,
            check=False,
        )
        if proc.returncode != 0 or not proc.stdout:
            return None
        try:
            from PIL import Image  # type: ignore

            img = Image.open(io.BytesIO(proc.stdout)).convert("RGB")
            max_h = 480 if self._resolution == "480p" else 720 if self._resolution == "720p" else 1080
            if img.height > max_h:
                ratio = max_h / img.height
                img = img.resize((int(img.width * ratio), max_h))
            out = io.BytesIO()
            img.save(out, format="JPEG", quality=68)
            return "data:image/jpeg;base64," + base64.b64encode(out.getvalue()).decode("ascii")
        except ImportError:
            return "data:image/png;base64," + base64.b64encode(proc.stdout).decode("ascii")

    async def run(self) -> None:
        while True:
            try:
                async with websockets.connect(self._ws_url(), max_size=8 * 1024 * 1024) as ws:
                    telemetry_task = asyncio.create_task(self._telemetry_loop(ws))
                    stream_task = asyncio.create_task(self._stream_loop(ws))
                    try:
                        async for raw in ws:
                            msg = json.loads(raw)
                            await self._handle_message(msg)
                    finally:
                        telemetry_task.cancel()
                        stream_task.cancel()
            except Exception as exc:
                print(f"[ubuntu-agent] Reconnecting after connection drop: {exc}")
                await asyncio.sleep(3)

    async def _telemetry_loop(self, ws) -> None:
        while True:
            try:
                level, charging = self.adb.get_battery_status(self.serial)
                await ws.send(
                    json.dumps(
                        {
                            "type": "device:telemetry",
                            "deviceId": self.device_id,
                            "batteryLevel": level,
                            "isCharging": charging,
                            "connectionType": "Ubuntu ADB/scrcpy",
                            "connectionQuality": "Optimal",
                        }
                    )
                )
            except Exception:
                pass
            await asyncio.sleep(8)

    async def _stream_loop(self, ws) -> None:
        while True:
            if self._streaming_frames:
                frame = await asyncio.to_thread(self._capture_adb_jpeg_base64)
                if frame:
                    await ws.send(
                        json.dumps(
                            {
                                "type": "screen:frame",
                                "deviceId": self.device_id,
                                "frame": frame,
                                "resolution": self._resolution,
                                "fps": self._fps,
                                "mode": "Ubuntu ADB",
                            }
                        )
                    )
                await asyncio.sleep(max(0.1, 1.0 / min(15, self._fps)))
            else:
                await asyncio.sleep(0.25)

    async def _handle_message(self, msg: dict) -> None:
        msg_type = msg.get("type")
        if msg_type == "screen:request_start":
            self._resolution = msg.get("resolution", "720p")
            self._fps = int(msg.get("fps", 30))
            self._streaming_frames = True
            if self.scrcpy.is_available():
                max_size = 480 if self._resolution == "480p" else 720 if self._resolution == "720p" else 1080
                self.scrcpy.start(self.serial, ScrcpyConfig(max_size=max_size, max_fps=self._fps))
        elif msg_type == "screen:request_stop":
            self._streaming_frames = False
            self.scrcpy.stop()
        elif msg_type == "screen:config":
            self._resolution = msg.get("resolution", self._resolution)
            self._fps = int(msg.get("fps", self._fps))
        elif msg_type == "control:input":
            action = msg.get("action")
            if action == "tap":
                await asyncio.to_thread(
                    self.adb.send_tap,
                    self.serial,
                    float(msg.get("x", 0.5)),
                    float(msg.get("y", 0.5)),
                )
            elif action == "swipe":
                await asyncio.to_thread(
                    self.adb.send_swipe,
                    self.serial,
                    float(msg.get("x1", 0.5)),
                    float(msg.get("y1", 0.5)),
                    float(msg.get("x2", 0.5)),
                    float(msg.get("y2", 0.5)),
                )
            elif action == "text":
                await asyncio.to_thread(self.adb.send_text, self.serial, str(msg.get("text", "")))
            elif action == "key":
                await asyncio.to_thread(self.adb.send_key, self.serial, str(msg.get("key", "")))
            elif action == "nav":
                await asyncio.to_thread(self.adb.send_nav, self.serial, str(msg.get("key", "back")))
            elif action == "dial":
                await asyncio.to_thread(
                    self.adb.dial_number, self.serial, str(msg.get("phoneNumber", ""))
                )
