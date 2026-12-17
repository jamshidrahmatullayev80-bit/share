"""Pydantic request and response schemas."""
from __future__ import annotations

from pydantic import BaseModel, Field


class RegisterRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    name: str = Field(min_length=2, max_length=80)
    password: str = Field(min_length=8, max_length=128)


class LoginRequest(BaseModel):
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=1, max_length=128)


class PairingConfirmRequest(BaseModel):
    code: str = Field(pattern=r"^\d{6}$")
    confirmed: bool
    deviceName: str = Field(min_length=1, max_length=80)
    model: str = Field(default="Android Device", max_length=80)
    androidVersion: str = Field(default="Android 14", max_length=32)
    connectionType: str = Field(default="WebSocket", max_length=40)
    batteryLevel: int | None = Field(default=None, ge=0, le=100)
    isCharging: bool = False
    remoteControlAuthorized: bool = True
    screenMirrorAuthorized: bool = True
    notificationsAuthorized: bool = True


class NotificationCreateRequest(BaseModel):
    deviceId: str | None = None
    kind: str = Field(default="app", pattern=r"^(call|sms|app)$")
    appName: str = Field(default="Android", max_length=64)
    title: str = Field(min_length=1, max_length=140)
    body: str = Field(default="", max_length=500)
    callerNumber: str | None = Field(default=None, max_length=40)
    callState: str | None = Field(default=None, max_length=24)
