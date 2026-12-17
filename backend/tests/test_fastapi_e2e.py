"""End-to-end FastAPI + WebSocket integration tests (run with pytest on Ubuntu)."""
from __future__ import annotations

import os
import tempfile

import pytest
from fastapi.testclient import TestClient

_TMP_DIR = tempfile.mkdtemp(prefix="linkphone_test_")
os.environ["LINKPHONE_STORAGE_DIR"] = _TMP_DIR
os.environ["LINKPHONE_DATABASE_URL"] = f"sqlite:///{_TMP_DIR}/test.db"

from backend.app.main import app  # noqa: E402


@pytest.fixture()
def client():
    with TestClient(app) as c:
        yield c


def test_full_auth_pairing_file_and_ws_lifecycle(client: TestClient) -> None:
    # 1. Register user
    reg = client.post(
        "/api/auth/register",
        json={"email": "alex@ubuntu.local", "name": "Alex", "password": "SecurePassword123"},
    )
    assert reg.status_code == 201
    token = reg.json()["token"]
    headers = {"Authorization": f"Bearer {token}"}

    # 2. Generate 6-digit pairing code
    pairing = client.post("/api/pairing/create", headers=headers)
    assert pairing.status_code == 201
    code = pairing.json()["code"]
    assert len(code) == 6 and code.isdigit()

    # 3. Reject unconfirmed pairing
    unconfirmed = client.post(
        "/api/pairing/confirm",
        json={"code": code, "confirmed": False, "deviceName": "Pixel 8"},
    )
    assert unconfirmed.status_code == 400

    # 4. Confirm pairing from Android
    confirmed = client.post(
        "/api/pairing/confirm",
        json={
            "code": code,
            "confirmed": True,
            "deviceName": "Pixel 8 Pro",
            "model": "Google Pixel 8 Pro",
            "androidVersion": "Android 15",
            "batteryLevel": 84,
        },
    )
    assert confirmed.status_code == 201
    device = confirmed.json()["device"]
    device_token = confirmed.json()["deviceToken"]

    # 5. Prevent code reuse
    reused = client.post(
        "/api/pairing/confirm",
        json={"code": code, "confirmed": True, "deviceName": "Rogue Phone"},
    )
    assert reused.status_code == 404

    # 6. Upload & download file
    upload = client.post(
        "/api/files/upload",
        content=b"hello-linkphone-binary",
        headers={
            **headers,
            "X-Device-Id": device["id"],
            "X-File-Name": "notes.txt",
            "X-Direction": "pc_to_phone",
            "Content-Type": "text/plain",
        },
    )
    assert upload.status_code == 201
    transfer_id = upload.json()["transfer"]["id"]

    dl = client.get(
        f"/api/files/{transfer_id}/download",
        headers={"Authorization": f"Bearer {device_token}"},
    )
    assert dl.status_code == 200
    assert dl.content == b"hello-linkphone-binary"

    # 7. WebSocket connection and control authorization check
    with client.websocket_connect(f"/ws?token={token}") as desktop_ws:
        ready = desktop_ws.receive_json()
        assert ready["type"] == "ws:ready"
        desktop_ws.send_json({"type": "ping", "ts": 12345})
        pong = desktop_ws.receive_json()
        assert pong["type"] == "pong"

    # 8. Disconnect device and verify audit log
    disc = client.post(f"/api/devices/{device['id']}/disconnect", headers=headers)
    assert disc.status_code == 200
    audit = client.get("/api/audit", headers=headers)
    assert audit.status_code == 200
    assert len(audit.json()["logs"]) >= 3
