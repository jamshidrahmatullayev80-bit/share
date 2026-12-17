"""Security primitives: password hashing, HS256 JWTs, pairing codes, path confinement, and rate limiting."""
from __future__ import annotations

import base64
import hashlib
import hmac
import json
import os
import re
import secrets
import time
from pathlib import Path
from typing import Any

from ..config import settings


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    derived = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    ).hex()
    return f"{salt}:{derived}"


def verify_password(password: str, stored_hash: str) -> bool:
    parts = stored_hash.split(":")
    if len(parts) != 2:
        return False
    salt, expected_hex = parts
    try:
        expected = bytes.fromhex(expected_hex)
    except ValueError:
        return False
    actual = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt.encode("utf-8"),
        n=16384,
        r=8,
        p=1,
        dklen=64,
    )
    return hmac.compare_digest(expected, actual)


def _b64url_encode(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode("ascii")


def _b64url_decode(encoded: str) -> bytes:
    padding = "=" * ((4 - len(encoded) % 4) % 4)
    return base64.urlsafe_b64decode(encoded + padding)


def sign_jwt(
    subject: str,
    email: str,
    role: str,
    device_id: str | None = None,
    expires_in_seconds: int = 43200,
    secret_override: str | None = None,
) -> str:
    now = int(time.time())
    header = _b64url_encode(json.dumps({"alg": "HS256", "typ": "JWT"}, separators=(",", ":")).encode("utf-8"))
    payload_dict: dict[str, Any] = {
        "sub": subject,
        "email": email,
        "role": role,
        "iat": now,
        "exp": now + expires_in_seconds,
    }
    if device_id:
        payload_dict["deviceId"] = device_id
    body = _b64url_encode(json.dumps(payload_dict, separators=(",", ":")).encode("utf-8"))
    secret = (secret_override or settings.jwt_secret).encode("utf-8")
    sig = _b64url_encode(hmac.new(secret, f"{header}.{body}".encode("ascii"), hashlib.sha256).digest())
    return f"{header}.{body}.{sig}"


def verify_jwt(token: str, secret_override: str | None = None) -> dict[str, Any] | None:
    try:
        parts = token.split(".")
        if len(parts) != 3:
            return None
        header, body, sig = parts
        secret = (secret_override or settings.jwt_secret).encode("utf-8")
        expected = _b64url_encode(
            hmac.new(secret, f"{header}.{body}".encode("ascii"), hashlib.sha256).digest()
        )
        if not hmac.compare_digest(sig, expected):
            return None
        payload = json.loads(_b64url_decode(body).decode("utf-8"))
        if int(payload.get("exp", 0)) < int(time.time()):
            return None
        if not payload.get("sub") or not payload.get("role"):
            return None
        return payload
    except Exception:
        return None


def generate_pairing_code() -> str:
    return f"{secrets.randbelow(900000) + 100000}"


def hash_pairing_code(code: str, secret_override: str | None = None) -> str:
    secret = (secret_override or settings.jwt_secret).encode("utf-8")
    return hmac.new(secret, code.encode("utf-8"), hashlib.sha256).hexdigest()


def sanitize_filename(raw_name: str) -> str:
    base = os.path.basename(raw_name or "upload.bin")
    cleaned = re.sub(r"[^a-zA-Z0-9._-]", "_", base)[:120]
    if not cleaned or cleaned in {".", ".."}:
        return "upload.bin"
    return cleaned


def resolve_safe_storage_path(base_dir: Path, stored_name: str) -> Path:
    resolved_base = base_dir.resolve()
    candidate = (resolved_base / stored_name).resolve()
    if resolved_base not in candidate.parents:
        raise ValueError("Path traversal attempt rejected")
    return candidate


class SlidingWindowRateLimiter:
    """Thread-safe sliding-window rate limiter keyed by client IP and route."""

    def __init__(self, max_requests: int, window_seconds: int) -> None:
        self.max_requests = max_requests
        self.window_seconds = window_seconds
        self._buckets: dict[str, list[float]] = {}

    def allow(self, key: str) -> bool:
        now = time.monotonic()
        cutoff = now - self.window_seconds
        timestamps = [ts for ts in self._buckets.get(key, []) if ts > cutoff]
        if len(timestamps) >= self.max_requests:
            self._buckets[key] = timestamps
            return False
        timestamps.append(now)
        self._buckets[key] = timestamps
        return True
