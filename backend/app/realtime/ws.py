import asyncio
from contextlib import contextmanager
from datetime import datetime, timezone

from fastapi import APIRouter, WebSocket, WebSocketDisconnect
from sqlalchemy import select

from app.core.security import hash_token
from app.db.base import utcnow
from app.db.session import get_db
from app.models.user import Session as UserSession
from app.models.user import User
from app.realtime.calls import call_coordinator
from app.realtime.events import (
    build_event,
    message_status_event,
    presence_event,
    typing_event,
)
from app.realtime.group_calls import group_call_coordinator
from app.realtime.manager import manager
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import (
    ensure_active_member,
    get_active_member_ids,
    get_peer_user_ids_for_user,
)
from app.services.message_service import (
    mark_messages_delivered,
    mark_messages_read,
    mark_pending_delivered_on_connect,
)

router = APIRouter(tags=["realtime"])

AUTH_TIMEOUT_SECONDS = 5.0
CALL_EVENT_TYPES = frozenset(
    {
        "call.invite",
        "call.accept",
        "call.reject",
        "call.offer",
        "call.answer",
        "call.ice",
        "call.end",
        "call.busy",
    }
)
GROUP_CALL_EVENT_TYPES = frozenset(
    {
        "gcall.start",
        "gcall.join",
        "gcall.leave",
        "gcall.decline",
        "gcall.offer",
        "gcall.answer",
        "gcall.ice",
        "gcall.media",
        "gcall.spotlight",
    }
)

from app.realtime.link_calls import LINK_CALL_EVENT_TYPES, link_call_coordinator

group_call_coordinator.set_direct_busy_checker(call_coordinator.is_user_busy)
link_call_coordinator.set_busy_checkers([call_coordinator.is_user_busy, group_call_coordinator.is_user_busy])


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


@contextmanager
def _open_db(websocket: WebSocket):
    provider = websocket.app.dependency_overrides.get(get_db, get_db)
    gen = provider()
    db = next(gen)
    try:
        yield db
    finally:
        try:
            next(gen)
        except StopIteration:
            pass


def _authenticate_token(websocket: WebSocket, token: str) -> User | None:
    if not token:
        return None
    token_hash = hash_token(token)
    with _open_db(websocket) as db:
        session_row = db.scalar(
            select(UserSession).where(UserSession.token_hash == token_hash)
        )
        if not session_row or _as_utc(session_row.expires_at) <= datetime.now(timezone.utc):
            return None
        return db.get(User, session_row.user_id)


async def _handle_client_event(websocket: WebSocket, user: User, raw: dict) -> None:
    event_type = raw.get("type")
    data = raw.get("data") if isinstance(raw.get("data"), dict) else raw

    if isinstance(event_type, str) and event_type in CALL_EVENT_TYPES and isinstance(data, dict):
        await call_coordinator.handle_event(websocket, user, event_type, data, _open_db)
        return

    if isinstance(event_type, str) and event_type in GROUP_CALL_EVENT_TYPES and isinstance(data, dict):
        await group_call_coordinator.handle_event(websocket, user, event_type, data, _open_db)
        return

    if isinstance(event_type, str) and event_type in LINK_CALL_EVENT_TYPES and isinstance(data, dict):
        await link_call_coordinator.handle_event(websocket, user, event_type, data, _open_db)
        return

    conv_id = data.get("conversation_id") if isinstance(data, dict) else None
    if not isinstance(conv_id, int):
        return

    if event_type in ("typing.start", "typing.stop"):
        with _open_db(websocket) as db:
            try:
                ensure_active_member(db, conv_id, user.id)
                peers = [uid for uid in get_active_member_ids(db, conv_id) if uid != user.id]
            except AuthServiceError:
                return
        display_name = user.display_name or user.username or user.phone or "Someone"
        await manager.send_to_users(
            peers,
            typing_event(conv_id, user.id, display_name, event_type == "typing.start"),
        )
        return

    if event_type == "message.delivered":
        msg_ids = data.get("message_ids")
        if not isinstance(msg_ids, list):
            return
        clean_ids = [mid for mid in msg_ids if isinstance(mid, int)]
        with _open_db(websocket) as db:
            try:
                updates = mark_messages_delivered(db, user.id, conv_id, clean_ids)
                members = get_active_member_ids(db, conv_id) if updates else []
            except AuthServiceError:
                return
        for c_id, m_id, status in updates:
            await manager.send_to_users(members, message_status_event(c_id, m_id, status))
        return

    if event_type == "message.read":
        msg_ids = data.get("message_ids")
        up_to_id = data.get("up_to_id")
        clean_ids = (
            [mid for mid in msg_ids if isinstance(mid, int)]
            if isinstance(msg_ids, list)
            else None
        )
        valid_up_to = up_to_id if isinstance(up_to_id, int) else None
        with _open_db(websocket) as db:
            try:
                updates = mark_messages_read(db, user.id, conv_id, clean_ids, valid_up_to)
                members = get_active_member_ids(db, conv_id)
            except AuthServiceError:
                return
        for c_id, m_id, status in updates:
            await manager.send_to_users(members, message_status_event(c_id, m_id, status))
        if updates:
            await manager.send_to_user(
                user.id,
                build_event(
                    "conversation.updated",
                    {"conversation_id": conv_id, "unread_cleared_by": user.id},
                ),
            )


@router.websocket("/ws")
async def websocket_endpoint(websocket: WebSocket) -> None:
    """WebSocket hub with first-message Bearer auth, presence, typing, and receipts."""
    await websocket.accept()
    user: User | None = None

    try:
        first_msg = await asyncio.wait_for(
            websocket.receive_json(), timeout=AUTH_TIMEOUT_SECONDS
        )
    except Exception:
        await websocket.close(code=4001)
        return

    if not isinstance(first_msg, dict) or first_msg.get("type") != "auth":
        await websocket.close(code=4001)
        return

    token = first_msg.get("token")
    if not isinstance(token, str):
        await websocket.close(code=4001)
        return

    user = _authenticate_token(websocket, token)
    if user is None:
        await websocket.send_json(build_event("auth.error", {"detail": "Invalid or expired token"}))
        await websocket.close(code=4001)
        return

    tab_count = await manager.connect(user.id, websocket)
    await websocket.send_json(build_event("auth.ok", {"user_id": user.id}))

    # Broadcast presence and flush pending deliveries on connect/reconnect
    with _open_db(websocket) as db:
        peer_ids = get_peer_user_ids_for_user(db, user.id) if tab_count == 1 else []
        pending_deliveries = mark_pending_delivered_on_connect(db, user.id)
        active_group_calls = group_call_coordinator.get_active_calls_for_user(db, user.id)

    for st in active_group_calls:
        await websocket.send_json(build_event("gcall.state", st))

    if tab_count == 1 and peer_ids:
        await manager.send_to_users(peer_ids, presence_event(user.id, True, user.last_seen_at))

    for conv_id, msg_id, status, members in pending_deliveries:
        await manager.send_to_users(members, message_status_event(conv_id, msg_id, status))

    try:
        while True:
            payload = await websocket.receive_json()
            if isinstance(payload, dict):
                await _handle_client_event(websocket, user, payload)
    except WebSocketDisconnect:
        pass
    except Exception:
        pass
    finally:
        remaining = manager.disconnect(user.id, websocket)
        await call_coordinator.handle_socket_disconnect(user.id, websocket, remaining, _open_db)
        await group_call_coordinator.handle_socket_disconnect(user.id, websocket, remaining, _open_db)
        await link_call_coordinator.handle_socket_disconnect(user.id, websocket)
        if remaining == 0:
            now = utcnow()
            with _open_db(websocket) as db:
                db_user = db.get(User, user.id)
                if db_user:
                    db_user.last_seen_at = now
                    db.commit()
                peer_ids = get_peer_user_ids_for_user(db, user.id)
            if peer_ids:
                await manager.send_to_users(peer_ids, presence_event(user.id, False, now))
