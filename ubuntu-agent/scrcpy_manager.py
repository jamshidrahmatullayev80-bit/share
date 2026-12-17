"""scrcpy process manager for authorized high-FPS Ubuntu screen mirroring."""
from __future__ import annotations

import shutil
import subprocess
from dataclasses import dataclass


@dataclass
class ScrcpyConfig:
    max_size: int = 1080
    max_fps: int = 30
    bit_rate: str = "4M"


class ScrcpyManager:
    def __init__(self) -> None:
        self.scrcpy_bin = shutil.which("scrcpy") or "scrcpy"
        self._proc: subprocess.Popen[str] | None = None

    def is_available(self) -> bool:
        return shutil.which("scrcpy") is not None

    @property
    def is_running(self) -> bool:
        return self._proc is not None and self._proc.poll() is None

    def start(self, serial: str, config: ScrcpyConfig | None = None) -> None:
        self.stop()
        if not self.is_available():
            raise RuntimeError("scrcpy binary is not installed on this Ubuntu machine")
        cfg = config or ScrcpyConfig()
        cmd = [
            self.scrcpy_bin,
            "--serial",
            serial,
            "--max-size",
            str(cfg.max_size),
            "--max-fps",
            str(cfg.max_fps),
            "--video-bit-rate",
            cfg.bit_rate,
            "--window-title",
            f"LinkPhone PRO ({serial})",
            "--stay-awake",
        ]
        self._proc = subprocess.Popen(cmd, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)

    def stop(self) -> None:
        if self._proc is None:
            return
        if self._proc.poll() is None:
            self._proc.terminate()
            try:
                self._proc.wait(timeout=3)
            except subprocess.TimeoutExpired:
                self._proc.kill()
        self._proc = None
