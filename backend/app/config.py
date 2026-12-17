"""Configuration settings for LinkPhone PRO FastAPI backend."""
from __future__ import annotations

import os
import secrets
from pathlib import Path

_EPHEMERAL_SECRET = secrets.token_hex(32)


class Settings:
    APP_NAME: str = "LinkPhone PRO"
    BASE_DIR: Path = Path(__file__).resolve().parent.parent
    STORAGE_DIR: Path = Path(os.environ.get("LINKPHONE_STORAGE_DIR", str(BASE_DIR / "storage"))).resolve()
    UPLOADS_DIR: Path = STORAGE_DIR / "uploads"
    DATABASE_URL: str = os.environ.get(
        "LINKPHONE_DATABASE_URL",
        f"sqlite:///{(STORAGE_DIR / 'linkphone.db').as_posix()}",
    )
    APP_URL: str = os.environ.get("APP_URL", "http://localhost:3000").rstrip("/")
    PAIRING_TTL_SECONDS: int = 120
    MAX_UPLOAD_BYTES: int = 50 * 1024 * 1024
    ALLOWED_ORIGINS: list[str] = [
        o.strip()
        for o in os.environ.get("LINKPHONE_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",")
        if o.strip()
    ]

    @property
    def jwt_secret(self) -> str:
        env_secret = os.environ.get("LINKPHONE_JWT_SECRET", "").strip()
        return env_secret if len(env_secret) >= 16 else _EPHEMERAL_SECRET


settings = Settings()
settings.UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
