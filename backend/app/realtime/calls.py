import asyncio
import uuid
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

from fastapi import WebSocket
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import Conversation, ConversationMember, Message, MessageReceipt, User
from app.realtime.events import build_event
from app.realtime.manager import manager
from app.services.conversation_service import ensure_active_member, get_active_member_ids, user_label
from app.services.message_service import next_conv_timestamp, serialize_messages

CALL_RING_TIMEOUT_SECONDS = 30


@dataclass
class ActiveCall:
    call_id: str
    conversation_id: int
    caller_id: int
    callee_id: int
    call_type: Literal["audio", "video"]
    state: Literal["ringing", "active"]
    caller_ws: WebSocket | None
    callee_ws: WebSocket | None
    created_at: datetime
    answered_at: datetime | None = None
    timeout_task: asyncio.Task | None = None


def _format_duration(seconds: int) -> str:
    safe = max(0, seconds)
    mins, secs = divmod(safe, 60)
    return f"{mins:02d}:{secs:02d}"


def record_call_system_message(
    db: Session,
    conversation_id: int,
    actor_id: int,
    body: str,
) -> tuple[dict, list[int]]:
    """Persist a call summary system message and return its serialized WS payload."""
    conv = db.get(Conversation, conversation_id)
    member_ids = get_active_member_ids(db, conversation_id)
    now = next_conv_timestamp(db, conversation_id)
    msg = Message(
        conversation_id=conversation_id,
        sender_id=actor_id,
        client_id=f"call-{uuid.uuid4().hex}",
        type="system",
        body=body,
        created_at=now,
    )
    db.add(msg)
    db.flush()
    for uid in member_ids:
        if uid != actor_id:
            db.add(MessageReceipt(message_id=msg.id, user_id=uid))
    if conv is not None:
        conv.updated_at = now
    db.commit()
    db.refresh(msg)
    msg_out = serialize_messages(db, [msg])[0]
    return msg_out.model_dump(mode="json"), member_ids


async def _broadcast_call_system_message(
    open_db,
    websocket: WebSocket | None,
    conversation_id: int,
    actor_id: int,
    body: str,
) -> None:
    if websocket is None:
        return
    with open_db(websocket) as db:
        msg_payload, member_ids = record_call_system_message(db, conversation_id, actor_id, body)
    await manager.send_to_users(member_ids, build_event("message.new", msg_payload))
    await manager.send_to_users(
        member_ids,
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


class CallCoordinator:
    """In-memory 1-to-1 WebRTC signaling state and timeout coordinator."""

    def __init__(self) -> None:
        self._calls: dict[str, ActiveCall] = {}
        self._user_call: dict[int, str] = {}

    def is_user_busy(self, user_id: int) -> bool:
        return user_id in self._user_call

    def clear_all(self) -> None:
        for call in list(self._calls.values()):
            if call.timeout_task and not call.timeout_task.done():
                call.timeout_task.cancel()
        self._calls.clear()
        self._user_call.clear()
        from app.realtime.group_calls import group_call_coordinator
        from app.realtime.link_calls import link_call_coordinator
        from app.services.call_link_service import call_link_rate_limiter

        group_call_coordinator.clear_all()
        link_call_coordinator.clear_all()
        call_link_rate_limiter.clear()

    def _release_call(self, call_id: str) -> ActiveCall | None:
        call = self._calls.pop(call_id, None)
        if call is None:
            return None
        if call.timeout_task and not call.timeout_task.done():
            call.timeout_task.cancel()
        if self._user_call.get(call.caller_id) == call_id:
            self._user_call.pop(call.caller_id, None)
        if self._user_call.get(call.callee_id) == call_id:
            self._user_call.pop(call.callee_id, None)
        return call

    def _schedule_ring_timeout(self, call_id: str, open_db, timeout_seconds: int = CALL_RING_TIMEOUT_SECONDS) -> None:
        call = self._calls.get(call_id)
        if not call:
            return

        async def _on_timeout() -> None:
            try:
                await asyncio.sleep(timeout_seconds)
            except asyncio.CancelledError:
                return
            current = self._calls.get(call_id)
            if current is None or current.state != "ringing":
                return
            self._release_call(call_id)
            label = "Missed video call" if current.call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(
                open_db, current.caller_ws or current.callee_ws, current.conversation_id, current.caller_id, label
            )
            await manager.send_to_users(
                [current.caller_id, current.callee_id],
                build_event(
                    "call.end",
                    {
                        "call_id": call_id,
                        "conversation_id": current.conversation_id,
                        "ended_by": None,
                        "reason": "timeout",
                    },
                ),
            )

        call.timeout_task = asyncio.create_task(_on_timeout())

    async def handle_event(self, websocket: WebSocket, user: User, event_type: str, data: dict, open_db) -> None:
        if event_type == "call.invite":
            await self._handle_invite(websocket, user, data, open_db)
            return

        call_id = data.get("call_id")
        if not isinstance(call_id, str) or not call_id:
            return
        call = self._calls.get(call_id)
        if call is None:
            return
        if user.id not in (call.caller_id, call.callee_id):
            await websocket.send_json(build_event("call.error", {"call_id": call_id, "detail": "Not a call participant"}))
            return

        peer_id = call.callee_id if user.id == call.caller_id else call.caller_id

        if event_type == "call.accept":
            if user.id != call.callee_id or call.state != "ringing":
                return
            if call.timeout_task and not call.timeout_task.done():
                call.timeout_task.cancel()
            call.state = "active"
            call.callee_ws = websocket
            call.answered_at = utcnow()
            await manager.send_to_users(
                [call.caller_id, call.callee_id],
                build_event(
                    "call.accept",
                    {
                        "call_id": call.call_id,
                        "conversation_id": call.conversation_id,
                        "accepted_by": user.id,
                    },
                ),
            )
            return

        if event_type == "call.reject":
            if user.id != call.callee_id or call.state != "ringing":
                return
            self._release_call(call.call_id)
            label = "Missed video call" if call.call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(open_db, websocket, call.conversation_id, call.caller_id, label)
            await manager.send_to_users(
                [call.caller_id, call.callee_id],
                build_event(
                    "call.reject",
                    {
                        "call_id": call.call_id,
                        "conversation_id": call.conversation_id,
                        "rejected_by": user.id,
                    },
                ),
            )
            return

        if event_type == "call.busy":
            if call.state != "ringing":
                return
            self._release_call(call.call_id)
            label = "Missed video call" if call.call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(open_db, websocket, call.conversation_id, call.caller_id, label)
            await manager.send_to_users(
                [call.caller_id, call.callee_id],
                build_event(
                    "call.busy",
                    {
                        "call_id": call.call_id,
                        "conversation_id": call.conversation_id,
                        "from_user_id": user.id,
                        "reason": data.get("reason") or "busy",
                    },
                ),
            )
            return

        if event_type == "call.end":
            self._release_call(call.call_id)
            reason = str(data.get("reason") or ("cancelled" if call.state == "ringing" else "ended"))
            if call.state == "active" and call.answered_at is not None:
                elapsed = int((utcnow() - call.answered_at).total_seconds())
                prefix = "Video call" if call.call_type == "video" else "Voice call"
                msg_text = f"{prefix} · {_format_duration(elapsed)}"
            else:
                msg_text = "Missed video call" if call.call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(open_db, websocket, call.conversation_id, call.caller_id, msg_text)
            await manager.send_to_users(
                [call.caller_id, call.callee_id],
                build_event(
                    "call.end",
                    {
                        "call_id": call.call_id,
                        "conversation_id": call.conversation_id,
                        "ended_by": user.id,
                        "reason": reason,
                    },
                ),
            )
            return

        if event_type in ("call.offer", "call.answer", "call.ice"):
            relay_payload = {**data, "call_id": call.call_id, "conversation_id": call.conversation_id, "from_user_id": user.id}
            target_ws = call.callee_ws if peer_id == call.callee_id else call.caller_ws
            if target_ws is not None:
                try:
                    await target_ws.send_json(build_event(event_type, relay_payload))
                    return
                except Exception:
                    manager.disconnect(peer_id, target_ws)
            await manager.send_to_user(peer_id, build_event(event_type, relay_payload))

    async def _handle_invite(self, websocket: WebSocket, user: User, data: dict, open_db) -> None:
        conv_id = data.get("conversation_id")
        call_type_raw = data.get("call_type", "audio")
        if not isinstance(conv_id, int) or call_type_raw not in ("audio", "video"):
            return
        call_type: Literal["audio", "video"] = call_type_raw

        with open_db(websocket) as db:
            try:
                conv = ensure_active_member(db, conv_id, user.id)
            except Exception:
                await websocket.send_json(build_event("call.error", {"conversation_id": conv_id, "detail": "Not a conversation member"}))
                return
            if conv.type != "direct":
                await websocket.send_json(build_event("call.error", {"conversation_id": conv_id, "detail": "Calls are only supported in 1-to-1 chats"}))
                return
            member_ids = [
                uid
                for uid in db.scalars(
                    select(ConversationMember.user_id).where(
                        ConversationMember.conversation_id == conv_id,
                        ConversationMember.left_at.is_(None),
                    )
                ).all()
            ]
            callee_id = next((uid for uid in member_ids if uid != user.id), None)
            if callee_id is None:
                return
            caller_row = db.get(User, user.id)
            caller_name = user_label(caller_row)
            caller_avatar = caller_row.avatar_url if caller_row else None

        req_call_id = data.get("call_id")
        call_id = req_call_id if isinstance(req_call_id, str) and 4 <= len(req_call_id) <= 64 else uuid.uuid4().hex

        from app.realtime.group_calls import group_call_coordinator
        from app.realtime.link_calls import link_call_coordinator

        if (
            user.id in self._user_call
            or group_call_coordinator.is_user_busy(user.id)
            or link_call_coordinator.is_user_busy(user.id)
        ):
            await websocket.send_json(
                build_event(
                    "call.busy",
                    {"call_id": call_id, "conversation_id": conv_id, "from_user_id": user.id, "reason": "caller_busy"},
                )
            )
            return

        if not manager.is_online(callee_id):
            label = "Missed video call" if call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(open_db, websocket, conv_id, user.id, label)
            await websocket.send_json(
                build_event(
                    "call.end",
                    {"call_id": call_id, "conversation_id": conv_id, "ended_by": None, "reason": "offline"},
                )
            )
            return

        if (
            callee_id in self._user_call
            or group_call_coordinator.is_user_busy(callee_id)
            or link_call_coordinator.is_user_busy(callee_id)
        ):
            label = "Missed video call" if call_type == "video" else "Missed voice call"
            await _broadcast_call_system_message(open_db, websocket, conv_id, user.id, label)
            await websocket.send_json(
                build_event(
                    "call.busy",
                    {"call_id": call_id, "conversation_id": conv_id, "from_user_id": callee_id, "reason": "busy"},
                )
            )
            return

        call = ActiveCall(
            call_id=call_id,
            conversation_id=conv_id,
            caller_id=user.id,
            callee_id=callee_id,
            call_type=call_type,
            state="ringing",
            caller_ws=websocket,
            callee_ws=None,
            created_at=utcnow(),
        )
        self._calls[call_id] = call
        self._user_call[user.id] = call_id
        self._user_call[callee_id] = call_id
        self._schedule_ring_timeout(call_id, open_db)

        invite_payload = {
            "call_id": call_id,
            "conversation_id": conv_id,
            "caller_id": user.id,
            "callee_id": callee_id,
            "call_type": call_type,
            "caller_name": caller_name,
            "caller_avatar_url": caller_avatar,
        }
        await manager.send_to_user(callee_id, build_event("call.invite", invite_payload))
        await websocket.send_json(build_event("call.invite", {**invite_payload, "ack": True}))

    async def handle_socket_disconnect(self, user_id: int, websocket: WebSocket, remaining_tabs: int, open_db) -> None:
        """End a call if its owning tab disconnects or the user's last connection drops."""
        call_id = self._user_call.get(user_id)
        if not call_id:
            return
        call = self._calls.get(call_id)
        if call is None:
            self._user_call.pop(user_id, None)
            return

        is_owner_tab = (
            (user_id == call.caller_id and call.caller_ws is websocket)
            or (user_id == call.callee_id and call.callee_ws is websocket)
        )
        if not is_owner_tab and remaining_tabs > 0:
            return

        self._release_call(call_id)
        if call.state == "active" and call.answered_at is not None:
            elapsed = int((utcnow() - call.answered_at).total_seconds())
            prefix = "Video call" if call.call_type == "video" else "Voice call"
            msg_text = f"{prefix} · {_format_duration(elapsed)}"
        else:
            msg_text = "Missed video call" if call.call_type == "video" else "Missed voice call"

        # Use an active socket (peer or remaining connection) to persist call summary
        peer_id = call.callee_id if user_id == call.caller_id else call.caller_id
        peer_sockets = list(manager._connections.get(peer_id, ()))
        db_ws = peer_sockets[0] if peer_sockets else websocket
        try:
            await _broadcast_call_system_message(open_db, db_ws, call.conversation_id, call.caller_id, msg_text)
        except Exception:
            pass
        await manager.send_to_users(
            [call.caller_id, call.callee_id],
            build_event(
                "call.end",
                {
                    "call_id": call_id,
                    "conversation_id": call.conversation_id,
                    "ended_by": user_id,
                    "reason": "disconnect",
                },
            ),
        )


call_coordinator = CallCoordinator()
