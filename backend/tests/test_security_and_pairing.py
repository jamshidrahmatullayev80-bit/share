"""Unit tests for LinkPhone PRO security primitives, pairing expiration, and SQLite state."""
from __future__ import annotations

import sqlite3
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from backend.app.security.crypto import (
    SlidingWindowRateLimiter,
    generate_pairing_code,
    hash_pairing_code,
    hash_password,
    resolve_safe_storage_path,
    sanitize_filename,
    sign_jwt,
    verify_jwt,
    verify_password,
)


class TestSecurityAndPairing(unittest.TestCase):
    def test_password_hashing_and_verification(self) -> None:
        stored = hash_password("StrongPass!2026")
        self.assertTrue(verify_password("StrongPass!2026", stored))
        self.assertFalse(verify_password("WrongPass!2026", stored))
        self.assertFalse(verify_password("StrongPass!2026", "malformed-hash"))

    def test_jwt_sign_verify_tamper_and_expiry(self) -> None:
        token = sign_jwt("user-1", "dev@example.com", "user", expires_in_seconds=60)
        payload = verify_jwt(token)
        self.assertIsNotNone(payload)
        self.assertEqual(payload["sub"], "user-1")
        self.assertEqual(payload["role"], "user")

        # Tampered token must fail verification
        parts = token.split(".")
        tampered = f"{parts[0]}.{parts[1]}.invalid_sig"
        self.assertIsNone(verify_jwt(tampered))

        # Expired token must fail verification
        expired = sign_jwt("user-1", "dev@example.com", "user", expires_in_seconds=-5)
        self.assertIsNone(verify_jwt(expired))

    def test_pairing_code_format_and_uniqueness(self) -> None:
        codes = {generate_pairing_code() for _ in range(50)}
        for code in codes:
            self.assertEqual(len(code), 6)
            self.assertTrue(code.isdigit())
            self.assertGreaterEqual(int(code), 100000)
        self.assertGreater(len(codes), 45)

    def test_pairing_expiration_and_single_use_sqlite(self) -> None:
        conn = sqlite3.connect(":memory:")
        conn.execute(
            """CREATE TABLE pairing_codes (
                id TEXT PRIMARY KEY,
                user_id TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                expires_at INTEGER NOT NULL,
                used_at INTEGER
            )"""
        )
        code = generate_pairing_code()
        code_hash = hash_pairing_code(code)
        now_ms = int(time.time() * 1000)

        # Insert expired code
        conn.execute(
            "INSERT INTO pairing_codes (id, user_id, code_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)",
            ("p-expired", "u1", code_hash, now_ms - 1000),
        )
        row = conn.execute(
            "SELECT id, expires_at, used_at FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL",
            (code_hash,),
        ).fetchone()
        self.assertIsNotNone(row)
        self.assertGreater(now_ms, row[1])  # Expired

        # Insert active code and consume once
        code2 = generate_pairing_code()
        code2_hash = hash_pairing_code(code2)
        conn.execute(
            "INSERT INTO pairing_codes (id, user_id, code_hash, expires_at, used_at) VALUES (?, ?, ?, ?, NULL)",
            ("p-active", "u1", code2_hash, now_ms + 120_000),
        )
        conn.execute("UPDATE pairing_codes SET used_at = ? WHERE id = ?", (now_ms, "p-active"))
        reused = conn.execute(
            "SELECT id FROM pairing_codes WHERE code_hash = ? AND used_at IS NULL",
            (code2_hash,),
        ).fetchone()
        self.assertIsNone(reused)
        conn.close()

    def test_path_confinement_blocks_traversal(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            base = Path(tmp)
            safe = resolve_safe_storage_path(base, sanitize_filename("../../etc/passwd"))
            self.assertEqual(safe.parent, base.resolve())
            with self.assertRaises(ValueError):
                resolve_safe_storage_path(base, "../../etc/passwd")

    def test_rate_limiter_enforces_threshold(self) -> None:
        limiter = SlidingWindowRateLimiter(max_requests=3, window_seconds=60)
        self.assertTrue(limiter.allow("127.0.0.1:/api/auth/login"))
        self.assertTrue(limiter.allow("127.0.0.1:/api/auth/login"))
        self.assertTrue(limiter.allow("127.0.0.1:/api/auth/login"))
        self.assertFalse(limiter.allow("127.0.0.1:/api/auth/login"))


if __name__ == "__main__":
    unittest.main()
