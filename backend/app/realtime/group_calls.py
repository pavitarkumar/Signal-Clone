import asyncio
from dataclasses import dataclass, field
from datetime import datetime
from typing import Callable, Literal
import uuid

from fastapi import WebSocket
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import Conversation, User
from app.realtime.calls import _broadcast_call_system_message, _format_duration
from app.realtime.events import build_event
from app.realtime.manager import manager
from app.services.conversation_service import (
    ensure_active_member,
    get_active_member_ids,
    user_label,
)

MAX_GROUP_CALL_PARTICIPANTS = 5


@dataclass
class GroupCallParticipant:
    user_id: int
    display_name: str
    username: str | None
    avatar_url: str | None
    ws: WebSocket
    joined_seq: int
    muted: bool = False
    camera_off: bool = False


@dataclass
class GroupCallRoom:
    call_id: str
    conversation_id: int
    call_type: Literal["audio", "video"]
    started_by: int
    started_by_name: str
    started_at: datetime
    group_title: str
    participants: dict[int, GroupCallParticipant] = field(default_factory=dict)
    seq_counter: int = 0
    ringing_sent_to: set[int] = field(default_factory=set)

    def next_seq(self) -> int:
        self.seq_counter += 1
        return self.seq_counter

    def participant_payloads(self) -> list[dict]:
        ordered = sorted(self.participants.values(), key=lambda p: p.joined_seq)
        return [
            {
                "user_id": p.user_id,
                "display_name": p.display_name,
                "username": p.username,
                "avatar_url": p.avatar_url,
                "muted": p.muted,
                "camera_off": p.camera_off,
                "joined_seq": p.joined_seq,
            }
            for p in ordered
        ]

    def state_payload(self, active: bool = True) -> dict:
        plist = self.participant_payloads() if active else []
        return {
            "active": active,
            "call_id": self.call_id if active else None,
            "conversation_id": self.conversation_id,
            "call_type": self.call_type,
            "started_by": self.started_by,
            "started_by_name": self.started_by_name,
            "participant_count": len(plist),
            "max_participants": MAX_GROUP_CALL_PARTICIPANTS,
            "is_full": len(plist) >= MAX_GROUP_CALL_PARTICIPANTS,
            "participants": plist,
        }


class GroupCallCoordinator:
    """In-memory WebRTC mesh coordinator for group calls (strict max 5 participants)."""

    def __init__(self) -> None:
        self._rooms: dict[int, GroupCallRoom] = {}  # conversation_id -> GroupCallRoom
        self._user_conv: dict[int, int] = {}  # user_id -> conversation_id
        self._lock = asyncio.Lock()
        self._is_direct_busy: Callable[[int], bool] | None = None

    def set_direct_busy_checker(self, checker: Callable[[int], bool]) -> None:
        self._is_direct_busy = checker

    def is_user_busy(self, user_id: int) -> bool:
        return user_id in self._user_conv

    def clear_all(self) -> None:
        self._rooms.clear()
        self._user_conv.clear()

    def get_active_calls_for_user(self, db: Session, user_id: int) -> list[dict]:
        """Return active group call summaries for conversations the user actively belongs to."""
        results: list[dict] = []
        for conv_id, room in list(self._rooms.items()):
            try:
                ensure_active_member(db, conv_id, user_id)
            except Exception:
                continue
            results.append(room.state_payload(active=True))
        return results

    async def handle_event(
        self, websocket: WebSocket, user: User, event_type: str, data: dict, open_db
    ) -> None:
        if event_type == "gcall.start":
            await self._handle_start(websocket, user, data, open_db)
            return
        if event_type == "gcall.join":
            await self._handle_join(websocket, user, data, open_db)
            return
        if event_type == "gcall.decline":
            await self._handle_decline(user, data)
            return
        if event_type == "gcall.leave":
            await self._handle_leave(websocket, user, data, open_db, reason="left")
            return
        if event_type == "gcall.media":
            await self._handle_media_toggle(user, data)
            return
        if event_type == "gcall.spotlight":
            await self._handle_spotlight(user, data)
            return
        if event_type in ("gcall.offer", "gcall.answer", "gcall.ice"):
            await self._handle_relay(websocket, user, event_type, data)

    def _check_user_busy_any(self, user_id: int) -> bool:
        from app.realtime.link_calls import link_call_coordinator

        if user_id in self._user_conv:
            return True
        if self._is_direct_busy is not None and self._is_direct_busy(user_id):
            return True
        if link_call_coordinator.is_user_busy(user_id):
            return True
        return False

    async def _handle_start(self, websocket: WebSocket, user: User, data: dict, open_db) -> None:
        conv_id = data.get("conversation_id")
        call_type_raw = data.get("call_type", "audio")
        if not isinstance(conv_id, int) or call_type_raw not in ("audio", "video"):
            return
        call_type: Literal["audio", "video"] = call_type_raw

        with open_db(websocket) as db:
            try:
                conv = ensure_active_member(db, conv_id, user.id)
            except Exception:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {"conversation_id": conv_id, "detail": "Not an active group member"},
                    )
                )
                return
            if conv.type != "group":
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {"conversation_id": conv_id, "detail": "Use 1-to-1 calls for direct chats"},
                    )
                )
                return
            member_ids = get_active_member_ids(db, conv_id)
            user_row = db.get(User, user.id)
            display_name = user_label(user_row)
            username = user_row.username if user_row else None
            avatar_url = user_row.avatar_url if user_row else None
            group_title = conv.name or "Group"

        async with self._lock:
            if conv_id in self._rooms:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {
                            "conversation_id": conv_id,
                            "reason": "already_active",
                            "detail": "A call is already active in this group — tap Join to enter",
                        },
                    )
                )
                return
            if self._check_user_busy_any(user.id):
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {
                            "conversation_id": conv_id,
                            "reason": "busy",
                            "detail": "Finish your current call first",
                        },
                    )
                )
                return

            call_id = uuid.uuid4().hex
            room = GroupCallRoom(
                call_id=call_id,
                conversation_id=conv_id,
                call_type=call_type,
                started_by=user.id,
                started_by_name=display_name,
                started_at=utcnow(),
                group_title=group_title,
            )
            seq = room.next_seq()
            room.participants[user.id] = GroupCallParticipant(
                user_id=user.id,
                display_name=display_name,
                username=username,
                avatar_url=avatar_url,
                ws=websocket,
                joined_seq=seq,
                muted=False,
                camera_off=(call_type == "audio"),
            )
            self._rooms[conv_id] = room
            self._user_conv[user.id] = conv_id

            joined_payload = {
                "call_id": call_id,
                "conversation_id": conv_id,
                "call_type": call_type,
                "group_title": group_title,
                "existing_peers": [],
                "participants": room.participant_payloads(),
                "max_participants": MAX_GROUP_CALL_PARTICIPANTS,
            }
            state_payload = room.state_payload(active=True)

            ring_targets: list[int] = []
            for uid in member_ids:
                if uid != user.id and manager.is_online(uid) and not self._check_user_busy_any(uid):
                    ring_targets.append(uid)
                    room.ringing_sent_to.add(uid)

        await websocket.send_json(build_event("gcall.joined", joined_payload))
        await manager.send_to_users(member_ids, build_event("gcall.state", state_payload))
        if ring_targets:
            await manager.send_to_users(
                ring_targets,
                build_event(
                    "gcall.ring",
                    {
                        "call_id": call_id,
                        "conversation_id": conv_id,
                        "call_type": call_type,
                        "caller_id": user.id,
                        "caller_name": display_name,
                        "caller_avatar_url": avatar_url,
                        "group_title": group_title,
                    },
                ),
            )

    async def _handle_join(self, websocket: WebSocket, user: User, data: dict, open_db) -> None:
        conv_id = data.get("conversation_id")
        if not isinstance(conv_id, int):
            return

        with open_db(websocket) as db:
            try:
                conv = ensure_active_member(db, conv_id, user.id)
            except Exception:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {"conversation_id": conv_id, "detail": "Not an active group member"},
                    )
                )
                return
            if conv.type != "group":
                return
            member_ids = get_active_member_ids(db, conv_id)
            user_row = db.get(User, user.id)
            display_name = user_label(user_row)
            username = user_row.username if user_row else None
            avatar_url = user_row.avatar_url if user_row else None

        async with self._lock:
            room = self._rooms.get(conv_id)
            if room is None:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {"conversation_id": conv_id, "reason": "not_active", "detail": "No active group call"},
                    )
                )
                return

            if user.id in room.participants:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {
                            "conversation_id": conv_id,
                            "call_id": room.call_id,
                            "reason": "already_joined",
                            "detail": "You are already in this group call",
                        },
                    )
                )
                return

            if self._check_user_busy_any(user.id):
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {
                            "conversation_id": conv_id,
                            "call_id": room.call_id,
                            "reason": "busy",
                            "detail": "Finish your current call first",
                        },
                    )
                )
                return

            if len(room.participants) >= MAX_GROUP_CALL_PARTICIPANTS:
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {
                            "conversation_id": conv_id,
                            "call_id": room.call_id,
                            "reason": "full",
                            "detail": "Call is full (maximum 5 participants)",
                        },
                    )
                )
                return

            existing_peers = room.participant_payloads()
            existing_sockets = [
                (p.user_id, p.ws) for p in room.participants.values()
            ]
            seq = room.next_seq()
            join_camera_off = (room.call_type == "audio") or (data.get("call_type") == "audio")
            participant = GroupCallParticipant(
                user_id=user.id,
                display_name=display_name,
                username=username,
                avatar_url=avatar_url,
                ws=websocket,
                joined_seq=seq,
                muted=False,
                camera_off=join_camera_off,
            )
            room.participants[user.id] = participant
            self._user_conv[user.id] = conv_id

            joined_payload = {
                "call_id": room.call_id,
                "conversation_id": conv_id,
                "call_type": room.call_type,
                "group_title": room.group_title,
                "existing_peers": existing_peers,
                "participants": room.participant_payloads(),
                "max_participants": MAX_GROUP_CALL_PARTICIPANTS,
            }
            peer_joined_payload = {
                "call_id": room.call_id,
                "conversation_id": conv_id,
                "participant": {
                    "user_id": participant.user_id,
                    "display_name": participant.display_name,
                    "username": participant.username,
                    "avatar_url": participant.avatar_url,
                    "muted": participant.muted,
                    "camera_off": participant.camera_off,
                    "joined_seq": participant.joined_seq,
                },
                "participants": room.participant_payloads(),
            }
            state_payload = room.state_payload(active=True)

        await websocket.send_json(build_event("gcall.joined", joined_payload))
        for _peer_uid, peer_ws in existing_sockets:
            try:
                await peer_ws.send_json(build_event("gcall.peer_joined", peer_joined_payload))
            except Exception:
                pass
        await manager.send_to_users(member_ids, build_event("gcall.state", state_payload))

    async def _handle_decline(self, user: User, data: dict) -> None:
        conv_id = data.get("conversation_id")
        if not isinstance(conv_id, int):
            return
        # Decliningdismisses ringing on all user tabs; room remains alive if other members stay
        await manager.send_to_user(
            user.id,
            build_event("gcall.ring_dismissed", {"conversation_id": conv_id}),
        )

    async def _handle_media_toggle(self, user: User, data: dict) -> None:
        conv_id = self._user_conv.get(user.id)
        if conv_id is None:
            return
        async with self._lock:
            room = self._rooms.get(conv_id)
            if room is None or user.id not in room.participants:
                return
            part = room.participants[user.id]
            if isinstance(data.get("muted"), bool):
                part.muted = data["muted"]
            if isinstance(data.get("camera_off"), bool):
                part.camera_off = data["camera_off"]
            targets = [p.ws for uid, p in room.participants.items() if uid != user.id]
            media_payload = {
                "call_id": room.call_id,
                "conversation_id": conv_id,
                "user_id": user.id,
                "muted": part.muted,
                "camera_off": part.camera_off,
            }
        for target_ws in targets:
            try:
                await target_ws.send_json(build_event("gcall.media", media_payload))
            except Exception:
                pass

    async def _handle_spotlight(self, user: User, data: dict) -> None:
        conv_id = self._user_conv.get(user.id)
        if conv_id is None:
            return
        target_user_id = data.get("target_user_id")
        if target_user_id is not None and not isinstance(target_user_id, int):
            return
        async with self._lock:
            room = self._rooms.get(conv_id)
            if room is None or user.id not in room.participants:
                return
            targets = [p.ws for uid, p in room.participants.items() if uid != user.id]
            payload = {
                "call_id": room.call_id,
                "conversation_id": conv_id,
                "viewer_user_id": user.id,
                "target_user_id": target_user_id,
            }
        for target_ws in targets:
            try:
                await target_ws.send_json(build_event("gcall.spotlight", payload))
            except Exception:
                pass

    async def _handle_relay(
        self, websocket: WebSocket, user: User, event_type: str, data: dict
    ) -> None:
        call_id = data.get("call_id")
        to_user_id = data.get("to_user_id")
        if not isinstance(call_id, str) or not isinstance(to_user_id, int) or to_user_id == user.id:
            return

        async with self._lock:
            conv_id = self._user_conv.get(user.id)
            room = self._rooms.get(conv_id) if conv_id is not None else None
            if (
                room is None
                or room.call_id != call_id
                or user.id not in room.participants
                or to_user_id not in room.participants
            ):
                await websocket.send_json(
                    build_event(
                        "gcall.error",
                        {"call_id": call_id, "detail": "Not a valid participant of this group call"},
                    )
                )
                return
            target_ws = room.participants[to_user_id].ws
            relay_payload = {
                **data,
                "call_id": room.call_id,
                "conversation_id": room.conversation_id,
                "from_user_id": user.id,
            }

        try:
            await target_ws.send_json(build_event(event_type, relay_payload))
        except Exception:
            pass

    async def _remove_participant(
        self,
        conv_id: int,
        user_id: int,
        reason: str,
        open_db,
        fallback_ws: WebSocket | None = None,
    ) -> None:
        async with self._lock:
            room = self._rooms.get(conv_id)
            if room is None or user_id not in room.participants:
                if self._user_conv.get(user_id) == conv_id:
                    self._user_conv.pop(user_id, None)
                return

            dropped = room.participants.pop(user_id)
            if self._user_conv.get(user_id) == conv_id:
                self._user_conv.pop(user_id, None)

            remaining_ws = [p.ws for p in room.participants.values()]
            call_ended = len(room.participants) == 0
            if call_ended:
                self._rooms.pop(conv_id, None)
                elapsed = int((utcnow() - room.started_at).total_seconds())
                prefix = "Group video call" if room.call_type == "video" else "Group voice call"
                sys_text = f"{prefix} · {_format_duration(elapsed)}"
            else:
                sys_text = None

            left_payload = {
                "call_id": room.call_id,
                "conversation_id": conv_id,
                "user_id": user_id,
                "reason": reason,
                "participants": room.participant_payloads() if not call_ended else [],
            }
            state_payload = room.state_payload(active=not call_ended)
            dropped_ws = dropped.ws
            call_id = room.call_id
            started_by = room.started_by

        if reason == "removed":
            try:
                await dropped_ws.send_json(
                    build_event(
                        "gcall.removed",
                        {"call_id": call_id, "conversation_id": conv_id, "reason": "removed"},
                    )
                )
            except Exception:
                pass
            # Also hide Join Call banner on dropped user's tabs
            await manager.send_to_user(
                user_id,
                build_event("gcall.state", {**state_payload, "active": False, "participants": []}),
            )

        for rem_ws in remaining_ws:
            try:
                await rem_ws.send_json(build_event("gcall.peer_left", left_payload))
            except Exception:
                pass

        db_ws = remaining_ws[0] if remaining_ws else (fallback_ws or dropped_ws)
        member_ids: list[int] = []
        if db_ws is not None and open_db is not None:
            try:
                with open_db(db_ws) as db:
                    member_ids = get_active_member_ids(db, conv_id)
                if call_ended and sys_text:
                    await _broadcast_call_system_message(open_db, db_ws, conv_id, started_by, sys_text)
            except Exception:
                pass

        if member_ids:
            await manager.send_to_users(member_ids, build_event("gcall.state", state_payload))

    async def _handle_leave(
        self, websocket: WebSocket, user: User, data: dict, open_db, reason: str = "left"
    ) -> None:
        conv_id = data.get("conversation_id") if isinstance(data.get("conversation_id"), int) else self._user_conv.get(user.id)
        if conv_id is None:
            return
        await self._remove_participant(conv_id, user.id, reason, open_db, fallback_ws=websocket)

    async def handle_socket_disconnect(
        self, user_id: int, websocket: WebSocket, remaining_tabs: int, open_db
    ) -> None:
        """Drop participant if their active group-call socket closes or last tab drops."""
        conv_id = self._user_conv.get(user_id)
        if conv_id is None:
            return
        room = self._rooms.get(conv_id)
        if room is None:
            self._user_conv.pop(user_id, None)
            return
        part = room.participants.get(user_id)
        if part is not None and part.ws is not websocket and remaining_tabs > 0:
            return
        await self._remove_participant(conv_id, user_id, "disconnect", open_db, fallback_ws=websocket)

    async def handle_member_removed(self, db: Session, conversation_id: int, user_id: int) -> None:
        """Drop a user immediately if removed or leaving a group conversation."""
        room = self._rooms.get(conversation_id)
        if room is None:
            return

        async with self._lock:
            room = self._rooms.get(conversation_id)
            if room is None:
                return
            dropped = room.participants.pop(user_id, None)
            if self._user_conv.get(user_id) == conversation_id:
                self._user_conv.pop(user_id, None)

            remaining_ws = [p.ws for p in room.participants.values()]
            call_ended = len(room.participants) == 0
            if call_ended:
                self._rooms.pop(conversation_id, None)
            left_payload = {
                "call_id": room.call_id,
                "conversation_id": conversation_id,
                "user_id": user_id,
                "reason": "removed",
                "participants": room.participant_payloads() if not call_ended else [],
            }
            state_payload = room.state_payload(active=not call_ended)
            call_id = room.call_id
            started_by = room.started_by
            call_type = room.call_type
            started_at = room.started_at

        # Tell removed user to exit overlay + dismiss banner immediately
        await manager.send_to_user(
            user_id,
            build_event(
                "gcall.removed",
                {"call_id": call_id, "conversation_id": conversation_id, "reason": "removed"},
            ),
        )
        await manager.send_to_user(
            user_id,
            build_event("gcall.state", {**state_payload, "active": False, "participants": []}),
        )

        if dropped is not None:
            for rem_ws in remaining_ws:
                try:
                    await rem_ws.send_json(build_event("gcall.peer_left", left_payload))
                except Exception:
                    pass

        member_ids = get_active_member_ids(db, conversation_id)
        if call_ended and dropped is not None:
            from app.realtime.calls import record_call_system_message

            elapsed = int((utcnow() - started_at).total_seconds())
            prefix = "Group video call" if call_type == "video" else "Group voice call"
            msg_payload, sys_members = record_call_system_message(
                db, conversation_id, started_by, f"{prefix} · {_format_duration(elapsed)}"
            )
            await manager.send_to_users(sys_members, build_event("message.new", msg_payload))
            await manager.send_to_users(
                sys_members,
                build_event(
                    "conversation.updated",
                    {
                        "conversation_id": conversation_id,
                        "updated_at": msg_payload["created_at"],
                        "last_message": {
                            "id": msg_payload["id"],
                            "sender_id": msg_payload["sender_id"],
                            "sender_name": msg_payload["sender_name"],
                            "type": msg_payload["type"],
                            "body": msg_payload["body"],
                            "created_at": msg_payload["created_at"],
                            "status": None,
                        },
                    },
                ),
            )
        if member_ids:
            await manager.send_to_users(member_ids, build_event("gcall.state", state_payload))


group_call_coordinator = GroupCallCoordinator()
