"""WebSocket connection hub for FastAPI."""
from __future__ import annotations

from dataclasses import dataclass
from typing import Callable

from fastapi import WebSocket


@dataclass(eq=False)
class WSClient:
    websocket: WebSocket
    user_id: str
    role: str
    device_id: str | None = None


class ConnectionManager:
    def __init__(self) -> None:
        self._rooms: dict[str, set[WSClient]] = {}

    async def connect(self, client: WSClient) -> None:
        await client.websocket.accept()
        room = self._rooms.setdefault(client.user_id, set())
        room.add(client)

    def disconnect(self, client: WSClient) -> None:
        room = self._rooms.get(client.user_id)
        if not room:
            return
        room.discard(client)
        if not room:
            self._rooms.pop(client.user_id, None)

    async def broadcast_to_user(
        self,
        user_id: str,
        payload: dict,
        predicate: Callable[[WSClient], bool] | None = None,
    ) -> None:
        room = list(self._rooms.get(user_id, ()))
        for client in room:
            if predicate and not predicate(client):
                continue
            try:
                await client.websocket.send_json(payload)
            except Exception:
                self.disconnect(client)

    async def revoke_device(self, user_id: str, device_id: str) -> None:
        room = list(self._rooms.get(user_id, ()))
        for client in room:
            if client.device_id == device_id:
                try:
                    await client.websocket.send_json(
                        {"type": "session:revoked", "deviceId": device_id, "reason": "Disconnected by user"}
                    )
                    await client.websocket.close(code=4001)
                except Exception:
                    pass
                self.disconnect(client)


ws_manager = ConnectionManager()
