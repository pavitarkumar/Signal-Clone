import asyncio
from dataclasses import dataclass, field
import time
from typing import Any, Callable
from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.models.user import User
from app.services.call_link_service import (
    CallLinkServiceError,
    MAX_LINK_CALL_PARTICIPANTS,
    as_utc,
    enforce_rate_limit,
    is_call_link_still_active,
    resolve_active_call_link,
)

LINK_CALL_EVENT_TYPES = {
    "lcall.join",
    "lcall.leave",
    "lcall.offer",
    "lcall.answer",
    "lcall.ice",
    "lcall.media",
    "lcall.spotlight",
    "lcall.kick",
}


@dataclass
class LinkParticipant:
    user_id: int
    display_name: str
    avatar_url: str | None
    websocket: WebSocket
    muted: bool = False
    camera_off: bool = False
    joined_at: float = field(default_factory=time.time)

    def to_public_dict(self, creator_id: int) -> dict[str, Any]:
        """Serialize ONLY public call participant info (never phone, chats, or contacts)."""
        return {
            "user_id": self.user_id,
            "display_name": self.display_name,
            "avatar_url": self.avatar_url,
            "muted": self.muted,
            "camera_off": self.camera_off,
            "is_creator": self.user_id == creator_id,
        }


@dataclass
class LinkCallRoom:
    link_id: int
    creator_id: int
    title: str
    call_type: str
    participants: dict[int, LinkParticipant] = field(default_factory=dict)
    spotlight_user_id: int | None = None


class LinkCallCoordinator:
    """In-memory WebRTC mesh signaling coordinator for temporary Call Links (max 5)."""

    def __init__(self) -> None:
        self._lock = asyncio.Lock()
        self._rooms: dict[int, LinkCallRoom] = {}
        self._user_link: dict[int, int] = {}
        self._busy_checkers: list[Callable[[int], bool]] = []

    def set_busy_checkers(self, checkers: list[Callable[[int], bool]]) -> None:
        self._busy_checkers = checkers

    def is_user_busy(self, user_id: int) -> bool:
        return user_id in self._user_link

    def _is_busy_elsewhere(self, user_id: int) -> bool:
        if user_id in self._user_link:
            return True
        return any(fn(user_id) for fn in self._busy_checkers)

    def get_room_snapshot(self, link_id: int) -> tuple[int, list[dict[str, Any]]]:
        """Return (count, public participants) for REST views without exposing tokens/phones."""
        room = self._rooms.get(link_id)
        if not room:
            return 0, []
        participants = [p.to_public_dict(room.creator_id) for p in room.participants.values()]
        return len(participants), participants

    def is_user_in_link(self, link_id: int, user_id: int) -> bool:
        return self._user_link.get(user_id) == link_id

    def clear_all(self) -> None:
        self._rooms.clear()
        self._user_link.clear()

    async def _send_ws(self, ws: WebSocket, payload: dict[str, Any]) -> None:
        try:
            await ws.send_json(payload)
        except Exception:
            pass

    async def _send_error(
        self,
        ws: WebSocket,
        code: str,
        message: str,
        link_id: int | None = None,
    ) -> None:
        data: dict[str, Any] = {"code": code, "message": message}
        if link_id is not None:
            data["link_id"] = link_id
        await self._send_ws(ws, {"type": "lcall.error", "data": data})

    async def handle_event(
        self,
        websocket: WebSocket,
        user: User,
        event_type: str,
        data: dict[str, Any],
        open_db: Any,
    ) -> None:
        if event_type == "lcall.join":
            await self._handle_join(websocket, user, data, open_db)
            return

        raw_link_id = data.get("link_id")
        try:
            link_id = int(raw_link_id)  # type: ignore[arg-type]
        except (TypeError, ValueError):
            await self._send_error(websocket, "invalid_link", "Missing link_id.")
            return

        if event_type == "lcall.leave":
            await self._handle_leave(websocket, user.id, link_id, reason="left")
            return

        # Verify active membership + DB link validity on EVERY signaling event
        allowed, err_code, err_msg, expired_sockets = await self._verify_member_and_link(
            websocket=websocket,
            user_id=user.id,
            link_id=link_id,
            open_db=open_db,
        )
        for sock, reason in expired_sockets:
            await self._send_ws(
                sock, {"type": "lcall.ended", "data": {"link_id": link_id, "reason": reason}}
            )
        if not allowed:
            await self._send_error(
                websocket, err_code or "forbidden", err_msg or "Not authorized", link_id=link_id
            )
            return

        if event_type in {"lcall.offer", "lcall.answer", "lcall.ice"}:
            await self._handle_relay(websocket, user.id, link_id, event_type, data)
        elif event_type == "lcall.media":
            await self._handle_media(websocket, user.id, link_id, data)
        elif event_type == "lcall.spotlight":
            await self._handle_spotlight(websocket, link_id, data)
        elif event_type == "lcall.kick":
            await self._handle_kick(websocket, user.id, link_id, data, open_db)

    async def _verify_member_and_link(
        self,
        websocket: WebSocket,
        user_id: int,
        link_id: int,
        open_db: Any,
    ) -> tuple[bool, str | None, str | None, list[tuple[WebSocket, str]]]:
        with open_db(websocket) as db:
            active, reason = is_call_link_still_active(db, link_id)

        expired_sockets: list[tuple[WebSocket, str]] = []
        async with self._lock:
            room = self._rooms.get(link_id)
            if not active:
                if room:
                    for uid, part in room.participants.items():
                        self._user_link.pop(uid, None)
                        expired_sockets.append((part.websocket, reason))
                    self._rooms.pop(link_id, None)
                msg = (
                    "This call link has expired."
                    if reason == "link_expired"
                    else "This call link has been deleted."
                )
                return False, reason, msg, expired_sockets

            if not room or self._user_link.get(user_id) != link_id:
                return False, "not_in_call", "You are not a participant in this call.", []
            part = room.participants.get(user_id)
            if not part or part.websocket is not websocket:
                return False, "not_in_call", "This tab is not joined to the call.", []
            return True, None, None, []

    async def _handle_join(
        self,
        websocket: WebSocket,
        user: User,
        data: dict[str, Any],
        open_db: Any,
    ) -> None:
        try:
            enforce_rate_limit("join", user.id, max_requests=15, window_seconds=60)
            raw_token = str(data.get("token") or "")
            with open_db(websocket) as db:
                row = resolve_active_call_link(db, raw_token)
                link_id = row.id
                creator_id = row.creator_id
                title = row.name or "Relay Call Link"
                call_type = row.call_type
                expires_iso = as_utc(row.expires_at).isoformat()
        except CallLinkServiceError as exc:
            await self._send_error(websocket, exc.code, exc.detail)
            return

        muted = bool(data.get("muted", False))
        camera_off = bool(data.get("camera_off", call_type == "audio"))

        peer_sockets: list[WebSocket] = []
        joined_payload: dict[str, Any] | None = None
        peer_joined_payload: dict[str, Any] | None = None

        async with self._lock:
            if self._is_busy_elsewhere(user.id):
                await self._send_error(
                    websocket,
                    "busy",
                    "You are already in another active call.",
                    link_id=link_id,
                )
                return

            room = self._rooms.get(link_id)
            if room is None:
                room = LinkCallRoom(
                    link_id=link_id,
                    creator_id=creator_id,
                    title=title,
                    call_type=call_type,
                )
                self._rooms[link_id] = room

            if len(room.participants) >= MAX_LINK_CALL_PARTICIPANTS:
                await self._send_error(
                    websocket,
                    "full",
                    f"Call is full (maximum {MAX_LINK_CALL_PARTICIPANTS} participants).",
                    link_id=link_id,
                )
                return

            existing_peers = [uid for uid in room.participants.keys() if uid != user.id]
            peer_sockets = [p.websocket for p in room.participants.values()]

            participant = LinkParticipant(
                user_id=user.id,
                display_name=user.display_name or user.username or "Relay User",
                avatar_url=user.avatar_url,
                websocket=websocket,
                muted=muted,
                camera_off=camera_off,
            )
            room.participants[user.id] = participant
            self._user_link[user.id] = link_id

            participants_public = [p.to_public_dict(creator_id) for p in room.participants.values()]
            joined_payload = {
                "type": "lcall.joined",
                "data": {
                    "link_id": link_id,
                    "creator_id": creator_id,
                    "is_creator": user.id == creator_id,
                    "title": title,
                    "call_type": call_type,
                    "max_participants": MAX_LINK_CALL_PARTICIPANTS,
                    "expires_at": expires_iso,
                    "participants": participants_public,
                    "existing_peers": existing_peers,
                    "spotlight_user_id": room.spotlight_user_id,
                },
            }
            peer_joined_payload = {
                "type": "lcall.peer_joined",
                "data": {
                    "link_id": link_id,
                    "participant": participant.to_public_dict(creator_id),
                },
            }

        if joined_payload:
            await self._send_ws(websocket, joined_payload)
        if peer_joined_payload:
            await asyncio.gather(*(self._send_ws(sock, peer_joined_payload) for sock in peer_sockets))

    async def _handle_leave(
        self,
        websocket: WebSocket,
        user_id: int,
        link_id: int,
        reason: str = "left",
    ) -> None:
        peer_sockets: list[WebSocket] = []
        async with self._lock:
            if self._user_link.get(user_id) != link_id:
                return
            room = self._rooms.get(link_id)
            if not room:
                self._user_link.pop(user_id, None)
                return
            part = room.participants.get(user_id)
            if not part or part.websocket is not websocket:
                return

            room.participants.pop(user_id, None)
            self._user_link.pop(user_id, None)
            if room.spotlight_user_id == user_id:
                room.spotlight_user_id = None

            if not room.participants:
                self._rooms.pop(link_id, None)
            else:
                peer_sockets = [p.websocket for p in room.participants.values()]

        if peer_sockets:
            payload = {"type": "lcall.peer_left", "data": {"link_id": link_id, "user_id": user_id, "reason": reason}}
            await asyncio.gather(*(self._send_ws(sock, payload) for sock in peer_sockets))

    async def _handle_relay(
        self,
        websocket: WebSocket,
        sender_id: int,
        link_id: int,
        event_type: str,
        data: dict[str, Any],
    ) -> None:
        try:
            to_user_id = int(data.get("to_user_id"))  # type: ignore[arg-type]
        except (TypeError, ValueError):
            await self._send_error(websocket, "invalid_target", "Missing target user.", link_id=link_id)
            return

        if to_user_id == sender_id:
            return

        target_ws: WebSocket | None = None
        async with self._lock:
            room = self._rooms.get(link_id)
            if not room or sender_id not in room.participants:
                return
            target = room.participants.get(to_user_id)
            if not target:
                return
            target_ws = target.websocket

        relay_data: dict[str, Any] = {"link_id": link_id, "from_user_id": sender_id}
        if event_type in {"lcall.offer", "lcall.answer"}:
            relay_data["sdp"] = data.get("sdp")
        elif event_type == "lcall.ice":
            relay_data["candidate"] = data.get("candidate")

        await self._send_ws(target_ws, {"type": event_type, "data": relay_data})

    async def _handle_media(
        self,
        websocket: WebSocket,
        user_id: int,
        link_id: int,
        data: dict[str, Any],
    ) -> None:
        muted = data.get("muted")
        camera_off = data.get("camera_off")
        peer_sockets: list[WebSocket] = []
        payload_data: dict[str, Any] | None = None

        async with self._lock:
            room = self._rooms.get(link_id)
            part = room.participants.get(user_id) if room else None
            if not room or not part or part.websocket is not websocket:
                return
            if isinstance(muted, bool):
                part.muted = muted
            if isinstance(camera_off, bool):
                part.camera_off = camera_off
            payload_data = {
                "link_id": link_id,
                "user_id": user_id,
                "muted": part.muted,
                "camera_off": part.camera_off,
            }
            peer_sockets = [p.websocket for uid, p in room.participants.items() if uid != user_id]

        if payload_data and peer_sockets:
            msg = {"type": "lcall.media", "data": payload_data}
            await asyncio.gather(*(self._send_ws(sock, msg) for sock in peer_sockets))

    async def _handle_spotlight(
        self,
        websocket: WebSocket,
        link_id: int,
        data: dict[str, Any],
    ) -> None:
        raw_target = data.get("target_user_id")
        target_id: int | None
        if raw_target is None:
            target_id = None
        else:
            try:
                target_id = int(raw_target)
            except (TypeError, ValueError):
                await self._send_error(websocket, "invalid_target", "Invalid spotlight user.", link_id=link_id)
                return

        room_sockets: list[WebSocket] = []
        async with self._lock:
            room = self._rooms.get(link_id)
            if not room:
                return
            if target_id is not None and target_id not in room.participants:
                return
            room.spotlight_user_id = target_id
            room_sockets = [p.websocket for p in room.participants.values()]

        msg = {"type": "lcall.spotlight", "data": {"link_id": link_id, "target_user_id": target_id}}
        await asyncio.gather(*(self._send_ws(sock, msg) for sock in room_sockets))

    async def _handle_kick(
        self,
        websocket: WebSocket,
        actor_id: int,
        link_id: int,
        data: dict[str, Any],
        open_db: Any,
    ) -> None:
        try:
            target_user_id = int(data.get("target_user_id"))  # type: ignore[arg-type]
        except (TypeError, ValueError):
            await self._send_error(websocket, "invalid_target", "Missing target user.", link_id=link_id)
            return

        if target_user_id == actor_id:
            await self._send_error(
                websocket, "invalid_target", "Use leave instead of removing yourself.", link_id=link_id
            )
            return

        with open_db(websocket) as db:
            removed, code, detail = await self.remove_participant(
                link_id=link_id,
                actor_id=actor_id,
                target_user_id=target_user_id,
                db=db,
            )
        if not removed:
            await self._send_error(websocket, code or "forbidden", detail or "Cannot remove participant", link_id=link_id)

    async def remove_participant(
        self,
        link_id: int,
        actor_id: int,
        target_user_id: int,
        db: Session,
    ) -> tuple[bool, str | None, str | None]:
        """Creator-only immediate participant removal from active link call."""
        active, reason = is_call_link_still_active(db, link_id)
        if not active:
            return False, reason, "Call link is no longer active."

        target_ws: WebSocket | None = None
        peer_sockets: list[WebSocket] = []
        async with self._lock:
            room = self._rooms.get(link_id)
            if not room:
                return False, "not_in_call", "Participant is not currently in this call."
            if room.creator_id != actor_id:
                return False, "forbidden", "Only the call link creator can remove participants."
            if target_user_id not in room.participants:
                return False, "not_found", "Participant is not currently in this call."
            if target_user_id == actor_id:
                return False, "invalid_target", "Cannot remove yourself."

            target_part = room.participants.pop(target_user_id)
            target_ws = target_part.websocket
            self._user_link.pop(target_user_id, None)
            if room.spotlight_user_id == target_user_id:
                room.spotlight_user_id = None
            peer_sockets = [p.websocket for p in room.participants.values()]
            if not room.participants:
                self._rooms.pop(link_id, None)

        if target_ws is not None:
            await self._send_ws(
                target_ws,
                {
                    "type": "lcall.removed",
                    "data": {"link_id": link_id, "reason": "Removed by the link creator."},
                },
            )
        if peer_sockets:
            msg = {
                "type": "lcall.peer_left",
                "data": {"link_id": link_id, "user_id": target_user_id, "reason": "removed"},
            }
            await asyncio.gather(*(self._send_ws(sock, msg) for sock in peer_sockets))
        return True, None, None

    async def end_link_call(self, link_id: int, reason: str = "link_deleted") -> None:
        """Immediately terminate an active call when its link is deleted or expired."""
        sockets: list[WebSocket] = []
        async with self._lock:
            room = self._rooms.pop(link_id, None)
            if not room:
                return
            for uid, part in room.participants.items():
                self._user_link.pop(uid, None)
                sockets.append(part.websocket)

        if sockets:
            msg = {"type": "lcall.ended", "data": {"link_id": link_id, "reason": reason}}
            await asyncio.gather(*(self._send_ws(sock, msg) for sock in sockets))

    async def handle_socket_disconnect(self, user_id: int, websocket: WebSocket) -> None:
        """Drop user cleanly if their joined tab closes or disconnects."""
        link_id = self._user_link.get(user_id)
        if link_id is None:
            return
        await self._handle_leave(websocket, user_id, link_id, reason="disconnected")


link_call_coordinator = LinkCallCoordinator()
