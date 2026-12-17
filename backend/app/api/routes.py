"""FastAPI REST and WebSocket endpoints for LinkPhone PRO."""
from __future__ import annotations

import hashlib
import time
import uuid

from fastapi import APIRouter, Depends, Header, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from ..config import settings
from ..database import SessionLocal, get_db
from ..models.entities import AuditLog, Device, FileTransfer, Notification, PairingCode, User
from ..schemas.dto import (
    LoginRequest,
    NotificationCreateRequest,
    PairingConfirmRequest,
    RegisterRequest,
)
from ..security.crypto import (
    SlidingWindowRateLimiter,
    hash_pairing_code,
    hash_password,
    resolve_safe_storage_path,
    sanitize_filename,
    sign_jwt,
    verify_jwt,
    verify_password,
)
from ..services.pairing_service import confirm_pairing_session, create_pairing_session, record_audit
from ..websocket.manager import WSClient, ws_manager

router = APIRouter()
_auth_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)
_pairing_limiter = SlidingWindowRateLimiter(max_requests=15, window_seconds=60)


def _client_ip(request: Request) -> str:
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


def _require_auth(allowed_roles: tuple[str, ...] | None = None):
    def dependency(
        authorization: str = Header(default=""),
        db: Session = Depends(get_db),
    ) -> dict:
        token = authorization[7:].strip() if authorization.startswith("Bearer ") else ""
        payload = verify_jwt(token)
        if not payload:
            raise HTTPException(status_code=401, detail="Authentication required")
        if allowed_roles and payload.get("role") not in allowed_roles:
            raise HTTPException(status_code=403, detail="Insufficient permissions")
        if payload.get("role") == "device" and payload.get("deviceId"):
            device = db.scalar(
                select(Device).where(Device.id == payload["deviceId"], Device.user_id == payload["sub"])
            )
            if not device or device.revoked_at is not None:
                raise HTTPException(status_code=403, detail="Device session revoked")
        return payload

    return dependency


def _serialize_device(d: Device) -> dict:
    return {
        "id": d.id,
        "user_id": d.user_id,
        "name": d.name,
        "model": d.model,
        "android_version": d.android_version,
        "battery_level": d.battery_level,
        "is_charging": d.is_charging,
        "connection_type": d.connection_type,
        "connection_quality": d.connection_quality,
        "status": d.status,
        "remote_control_authorized": d.remote_control_authorized,
        "screen_mirror_authorized": d.screen_mirror_authorized,
        "notifications_authorized": d.notifications_authorized,
        "last_seen_at": d.last_seen_at,
        "paired_at": d.paired_at,
        "revoked_at": d.revoked_at,
    }


@router.get("/api/health")
def health():
    return {"ok": True, "service": "linkphone-pro-python", "timestamp": int(time.time() * 1000)}


@router.get("/api/auth/bootstrap-status")
def bootstrap_status(db: Session = Depends(get_db)):
    total = db.scalar(select(func.count()).select_from(User)) or 0
    return {"hasUsers": total > 0}


@router.post("/api/auth/register", status_code=201)
def register(body: RegisterRequest, request: Request, db: Session = Depends(get_db)):
    ip = _client_ip(request)
    if not _auth_limiter.allow(f"{ip}:register"):
        raise HTTPException(status_code=429, detail="Too many requests")
    email = body.email.strip().lower()
    if db.scalar(select(User).where(User.email == email)):
        raise HTTPException(status_code=409, detail="Account with this email already exists")

    user_id = str(uuid.uuid4())
    now_ms = int(time.time() * 1000)
    user = User(
        id=user_id,
        email=email,
        name=body.name.strip(),
        password_hash=hash_password(body.password),
        created_at=now_ms,
    )
    db.add(user)
    db.commit()
    record_audit(db, user_id, "auth.register", ip, f"Registered account {email}")
    token = sign_jwt(user_id, email, "user")
    return {"token": token, "user": {"id": user_id, "email": email, "name": user.name, "createdAt": now_ms}}


@router.post("/api/auth/login")
def login(body: LoginRequest, request: Request, db: Session = Depends(get_db)):
    ip = _client_ip(request)
    if not _auth_limiter.allow(f"{ip}:login"):
        raise HTTPException(status_code=429, detail="Too many requests")
    email = body.email.strip().lower()
    user = db.scalar(select(User).where(User.email == email))
    if not user or not verify_password(body.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    record_audit(db, user.id, "auth.login", ip, f"Signed in from {ip}")
    token = sign_jwt(user.id, user.email, "user")
    return {
        "token": token,
        "user": {"id": user.id, "email": user.email, "name": user.name, "createdAt": user.created_at},
    }


@router.get("/api/auth/me")
def me(auth: dict = Depends(_require_auth(("user",))), db: Session = Depends(get_db)):
    user = db.scalar(select(User).where(User.id == auth["sub"]))
    if not user:
        raise HTTPException(status_code=404, detail="Account not found")
    return {"user": {"id": user.id, "email": user.email, "name": user.name, "createdAt": user.created_at}}


@router.post("/api/pairing/create", status_code=201)
def create_pairing(
    request: Request,
    auth: dict = Depends(_require_auth(("user",))),
    db: Session = Depends(get_db),
):
    base_url = str(request.base_url).rstrip("/")
    return create_pairing_session(db, auth["sub"], base_url, _client_ip(request))


@router.get("/api/pairing/status/{code}")
def pairing_status(
    code: str,
    auth: dict = Depends(_require_auth(("user",))),
    db: Session = Depends(get_db),
):
    row = db.scalar(
        select(PairingCode)
        .where(PairingCode.user_id == auth["sub"], PairingCode.code_hash == hash_pairing_code(code))
        .order_by(PairingCode.created_at.desc())
    )
    if not row:
        raise HTTPException(status_code=404, detail="not_found")
    if row.device_id:
        return {"status": "paired", "deviceId": row.device_id}
    if int(time.time() * 1000) > row.expires_at:
        return {"status": "expired"}
    if row.used_at:
        return {"status": "superseded"}
    return {"status": "pending", "expiresAt": row.expires_at}


@router.post("/api/pairing/confirm", status_code=201)
async def confirm_pairing(
    body: PairingConfirmRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    ip = _client_ip(request)
    if not _pairing_limiter.allow(f"{ip}:confirm"):
        raise HTTPException(status_code=429, detail="Too many pairing attempts")
    try:
        device, device_token = confirm_pairing_session(
            db,
            code=body.code,
            confirmed=body.confirmed,
            device_name=body.deviceName.strip(),
            model=body.model.strip(),
            android_version=body.androidVersion.strip(),
            connection_type=body.connectionType.strip(),
            battery_level=body.batteryLevel,
            is_charging=body.isCharging,
            remote_authorized=body.remoteControlAuthorized,
            mirror_authorized=body.screenMirrorAuthorized,
            notify_authorized=body.notificationsAuthorized,
            ip_address=ip,
        )
    except PermissionError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    except LookupError as exc:
        raise HTTPException(status_code=404, detail=str(exc)) from exc
    except TimeoutError as exc:
        raise HTTPException(status_code=410, detail=str(exc)) from exc

    serialized = _serialize_device(device)
    await ws_manager.broadcast_to_user(
        device.user_id,
        {"type": "device:paired", "device": serialized},
        lambda c: c.role == "user",
    )
    return {"device": serialized, "deviceToken": device_token}


@router.get("/api/devices")
def list_devices(auth: dict = Depends(_require_auth(("user", "agent"))), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(Device)
        .where(Device.user_id == auth["sub"], Device.revoked_at.is_(None))
        .order_by(Device.paired_at.desc())
    ).all()
    return {"devices": [_serialize_device(d) for d in rows]}


@router.post("/api/devices/{device_id}/disconnect")
async def disconnect_device(
    device_id: str,
    request: Request,
    auth: dict = Depends(_require_auth(("user", "device"))),
    db: Session = Depends(get_db),
):
    device = db.scalar(select(Device).where(Device.id == device_id, Device.user_id == auth["sub"]))
    if not device:
        raise HTTPException(status_code=404, detail="Device not found")
    now_ms = int(time.time() * 1000)
    device.status = "disconnected"
    device.revoked_at = now_ms
    device.last_seen_at = now_ms
    db.commit()

    await ws_manager.revoke_device(auth["sub"], device_id)
    record_audit(db, auth["sub"], "device.disconnected", _client_ip(request), f"Disconnected {device.name}", device_id)
    await ws_manager.broadcast_to_user(
        auth["sub"],
        {"type": "device:disconnected", "deviceId": device_id},
        lambda c: c.role == "user",
    )
    return {"ok": True, "deviceId": device_id}


@router.get("/api/notifications")
def list_notifications(
    deviceId: str | None = None,
    auth: dict = Depends(_require_auth(("user",))),
    db: Session = Depends(get_db),
):
    stmt = select(Notification).where(Notification.user_id == auth["sub"], Notification.dismissed == 0)
    if deviceId:
        stmt = stmt.where(Notification.device_id == deviceId)
    rows = db.scalars(stmt.order_by(Notification.received_at.desc()).limit(50)).all()
    return {
        "notifications": [
            {
                "id": n.id,
                "device_id": n.device_id,
                "user_id": n.user_id,
                "kind": n.kind,
                "app_name": n.app_name,
                "title": n.title,
                "body": n.body,
                "caller_number": n.caller_number,
                "call_state": n.call_state,
                "received_at": n.received_at,
                "dismissed": n.dismissed,
            }
            for n in rows
        ]
    }


@router.post("/api/notifications", status_code=201)
async def push_notification(
    body: NotificationCreateRequest,
    auth: dict = Depends(_require_auth(("device", "agent"))),
    db: Session = Depends(get_db),
):
    device_id = auth.get("deviceId") or body.deviceId or ""
    device = db.scalar(
        select(Device).where(Device.id == device_id, Device.user_id == auth["sub"], Device.revoked_at.is_(None))
    )
    if not device or device.notifications_authorized != 1:
        raise HTTPException(status_code=403, detail="Notifications permission not granted")

    now_ms = int(time.time() * 1000)
    notif = Notification(
        id=str(uuid.uuid4()),
        device_id=device_id,
        user_id=auth["sub"],
        kind=body.kind,
        app_name=body.appName,
        title=body.title,
        body=body.body,
        caller_number=body.callerNumber,
        call_state=body.callState,
        received_at=now_ms,
        dismissed=0,
    )
    db.add(notif)
    db.commit()
    payload = {
        "id": notif.id,
        "device_id": notif.device_id,
        "user_id": notif.user_id,
        "kind": notif.kind,
        "app_name": notif.app_name,
        "title": notif.title,
        "body": notif.body,
        "caller_number": notif.caller_number,
        "call_state": notif.call_state,
        "received_at": notif.received_at,
        "dismissed": 0,
    }
    await ws_manager.broadcast_to_user(
        auth["sub"],
        {"type": "notification:new", "notification": payload},
        lambda c: c.role == "user",
    )
    return {"notification": payload}


@router.post("/api/files/upload", status_code=201)
async def upload_file(
    request: Request,
    auth: dict = Depends(_require_auth(("user", "device", "agent"))),
    db: Session = Depends(get_db),
):
    device_id = auth.get("deviceId") or request.headers.get("x-device-id", "")
    device = db.scalar(
        select(Device).where(Device.id == device_id, Device.user_id == auth["sub"], Device.revoked_at.is_(None))
    )
    if not device:
        raise HTTPException(status_code=404, detail="Paired device not found")

    raw_name = request.headers.get("x-file-name", "transfer.bin")
    safe_name = sanitize_filename(raw_name)
    direction = "phone_to_pc" if request.headers.get("x-direction") == "phone_to_pc" else "pc_to_phone"
    mime_type = request.headers.get("content-type", "application/octet-stream")[:120]

    transfer_id = str(uuid.uuid4())
    stored_name = f"{transfer_id}_{safe_name}"
    target_path = resolve_safe_storage_path(settings.UPLOADS_DIR, stored_name)

    sha = hashlib.sha256()
    total_bytes = 0
    with open(target_path, "wb") as fh:
        async for chunk in request.stream():
            total_bytes += len(chunk)
            if total_bytes > settings.MAX_UPLOAD_BYTES:
                fh.close()
                target_path.unlink(missing_ok=True)
                raise HTTPException(status_code=413, detail="File exceeds 50 MB limit")
            sha.update(chunk)
            fh.write(chunk)

    now_ms = int(time.time() * 1000)
    record = FileTransfer(
        id=transfer_id,
        device_id=device_id,
        user_id=auth["sub"],
        direction=direction,
        original_name=safe_name,
        stored_name=stored_name,
        mime_type=mime_type,
        size_bytes=total_bytes,
        sha256=sha.hexdigest(),
        status="completed",
        created_at=now_ms,
    )
    db.add(record)
    db.commit()
    record_audit(db, auth["sub"], "file.transferred", _client_ip(request), f"{direction}: {safe_name}", device_id)

    serialized = {
        "id": record.id,
        "device_id": record.device_id,
        "user_id": record.user_id,
        "direction": record.direction,
        "original_name": record.original_name,
        "stored_name": record.stored_name,
        "mime_type": record.mime_type,
        "size_bytes": record.size_bytes,
        "sha256": record.sha256,
        "status": record.status,
        "created_at": record.created_at,
    }
    await ws_manager.broadcast_to_user(auth["sub"], {"type": "file:available", "transfer": serialized})
    return {"transfer": serialized}


@router.get("/api/files/{transfer_id}/download")
def download_file(
    transfer_id: str,
    auth: dict = Depends(_require_auth(("user", "device"))),
    db: Session = Depends(get_db),
):
    row = db.scalar(
        select(FileTransfer).where(FileTransfer.id == transfer_id, FileTransfer.user_id == auth["sub"])
    )
    if not row or row.status != "completed":
        raise HTTPException(status_code=404, detail="File not found")
    path = resolve_safe_storage_path(settings.UPLOADS_DIR, row.stored_name)
    if not path.exists():
        raise HTTPException(status_code=404, detail="File missing from storage")
    return FileResponse(path, media_type=row.mime_type, filename=sanitize_filename(row.original_name))


@router.get("/api/audit")
def list_audit(auth: dict = Depends(_require_auth(("user",))), db: Session = Depends(get_db)):
    rows = db.scalars(
        select(AuditLog).where(AuditLog.user_id == auth["sub"]).order_by(AuditLog.created_at.desc()).limit(80)
    ).all()
    return {
        "logs": [
            {
                "id": a.id,
                "user_id": a.user_id,
                "device_id": a.device_id,
                "action": a.action,
                "ip_address": a.ip_address,
                "detail": a.detail,
                "created_at": a.created_at,
            }
            for a in rows
        ]
    }


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket, token: str = ""):
    payload = verify_jwt(token)
    if not payload:
        await websocket.close(code=4001)
        return

    client = WSClient(
        websocket=websocket,
        user_id=payload["sub"],
        role=payload["role"],
        device_id=payload.get("deviceId"),
    )
    await ws_manager.connect(client)
    try:
        await websocket.send_json({"type": "ws:ready", "role": client.role, "deviceId": client.device_id})
        while True:
            msg = await websocket.receive_json()
            msg_type = msg.get("type", "")
            if msg_type == "ping":
                await websocket.send_json({"type": "pong", "ts": msg.get("ts")})
            elif msg_type in {
                "webrtc:offer",
                "webrtc:answer",
                "webrtc:ice",
                "screen:request_start",
                "screen:request_stop",
                "screen:config",
                "screen:frame",
                "control:input",
                "device:telemetry",
                "notification:push",
            }:
                target_device_id = client.device_id or msg.get("deviceId")
                if msg_type == "control:input" and client.role == "user" and target_device_id:
                    with SessionLocal() as db:
                        device = db.scalar(
                            select(Device).where(
                                Device.id == target_device_id,
                                Device.user_id == client.user_id,
                                Device.revoked_at.is_(None),
                            )
                        )
                        if not device or device.remote_control_authorized != 1:
                            await websocket.send_json(
                                {"type": "error", "message": "Remote control not authorized"}
                            )
                            continue
                await ws_manager.broadcast_to_user(
                    client.user_id,
                    {**msg, "deviceId": target_device_id, "fromRole": client.role},
                    lambda c: c is not client
                    and (
                        (c.device_id == target_device_id or c.role == "agent")
                        if client.role == "user"
                        else c.role == "user"
                    ),
                )
    except WebSocketDisconnect:
        ws_manager.disconnect(client)
