"""Business logic for cryptographic pairing, QR generation, and device lifecycle."""
from __future__ import annotations

import base64
import io
import time
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from ..config import settings
from ..models.entities import AuditLog, Device, PairingCode, User
from ..security.crypto import generate_pairing_code, hash_pairing_code, sign_jwt


def record_audit(
    db: Session,
    user_id: str,
    action: str,
    ip_address: str,
    detail: str,
    device_id: str | None = None,
) -> None:
    db.add(
        AuditLog(
            id=str(uuid.uuid4()),
            user_id=user_id,
            device_id=device_id,
            action=action,
            ip_address=ip_address,
            detail=detail,
            created_at=int(time.time() * 1000),
        )
    )
    db.commit()


def build_qr_data_url(content: str) -> str:
    try:
        import qrcode  # type: ignore

        qr = qrcode.QRCode(box_size=8, border=2)
        qr.add_data(content)
        qr.make(fit=True)
        img = qr.make_image(fill_color="#0B1120", back_color="#FFFFFF")
        buf = io.BytesIO()
        img.save(buf, format="PNG")
        return "data:image/png;base64," + base64.b64encode(buf.getvalue()).decode("ascii")
    except ImportError:
        return ""


def create_pairing_session(db: Session, user_id: str, base_url: str, ip_address: str) -> dict:
    now_ms = int(time.time() * 1000)
    expires_ms = now_ms + settings.PAIRING_TTL_SECONDS * 1000

    # Supersede previous unused codes for this user
    active_rows = db.scalars(
        select(PairingCode).where(PairingCode.user_id == user_id, PairingCode.used_at.is_(None))
    ).all()
    for row in active_rows:
        row.used_at = now_ms

    code = generate_pairing_code()
    pairing_id = str(uuid.uuid4())
    db.add(
        PairingCode(
            id=pairing_id,
            user_id=user_id,
            code=code,
            code_hash=hash_pairing_code(code),
            expires_at=expires_ms,
            created_at=now_ms,
        )
    )
    db.commit()

    pair_url = f"{base_url.rstrip('/')}/?pair={code}"
    qr_data_url = build_qr_data_url(pair_url)
    record_audit(db, user_id, "pairing.created", ip_address, "Generated 6-digit pairing code (2m TTL)")

    return {
        "id": pairing_id,
        "code": code,
        "expiresAt": expires_ms,
        "ttlSeconds": settings.PAIRING_TTL_SECONDS,
        "pairUrl": pair_url,
        "qrDataUrl": qr_data_url,
    }


def confirm_pairing_session(
    db: Session,
    *,
    code: str,
    confirmed: bool,
    device_name: str,
    model: str,
    android_version: str,
    connection_type: str,
    battery_level: int | None,
    is_charging: bool,
    remote_authorized: bool,
    mirror_authorized: bool,
    notify_authorized: bool,
    ip_address: str,
) -> tuple[Device, str]:
    if not confirmed:
        raise PermissionError("Explicit user confirmation on the Android device is required")

    now_ms = int(time.time() * 1000)
    code_hash = hash_pairing_code(code)
    pairing = db.scalar(
        select(PairingCode)
        .where(PairingCode.code_hash == code_hash, PairingCode.used_at.is_(None))
        .order_by(PairingCode.created_at.desc())
    )
    if not pairing:
        raise LookupError("Invalid or already used pairing code")
    if now_ms > pairing.expires_at:
        raise TimeoutError("Pairing code expired. Generate a new code on your PC.")

    device_id = str(uuid.uuid4())
    device = Device(
        id=device_id,
        user_id=pairing.user_id,
        name=device_name,
        model=model,
        android_version=android_version,
        battery_level=battery_level,
        is_charging=1 if is_charging else 0,
        connection_type=connection_type,
        connection_quality="Optimal",
        status="connected",
        remote_control_authorized=1 if remote_authorized else 0,
        screen_mirror_authorized=1 if mirror_authorized else 0,
        notifications_authorized=1 if notify_authorized else 0,
        last_seen_at=now_ms,
        paired_at=now_ms,
    )
    db.add(device)
    pairing.used_at = now_ms
    pairing.device_id = device_id
    db.commit()
    db.refresh(device)

    owner = db.scalar(select(User).where(User.id == pairing.user_id))
    device_token = sign_jwt(
        subject=pairing.user_id,
        email=owner.email if owner else "device@linkphone.local",
        role="device",
        device_id=device_id,
        expires_in_seconds=60 * 60 * 24 * 7,
    )
    record_audit(
        db,
        pairing.user_id,
        "device.paired",
        ip_address,
        f"Paired {device_name} ({model}, {android_version})",
        device_id,
    )
    return device, device_token
