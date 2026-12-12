from datetime import datetime, timedelta, timezone
from pathlib import Path
import uuid

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.base import utcnow
from app.models import Attachment, Conversation, Message, User
from app.schemas.message import MessageOut
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import (
    ensure_active_member,
    ensure_group_admin,
    get_active_member_ids,
    user_label,
)
from app.services.message_service import next_conv_timestamp, serialize_messages
from app.services.upload_service import UPLOAD_KEY_PATTERN

ALLOWED_DISAPPEARING_SECONDS = {None, 30, 300, 3600, 86400, 604800}

_DURATION_LABELS = {
    30: "30 seconds",
    300: "5 minutes",
    3600: "1 hour",
    86400: "24 hours",
    604800: "7 days",
}


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def purge_expired_messages(db: Session, conversation_id: int | None = None) -> int:
    """Remove expired messages (and private attachment files) from SQLite."""
    now_check = utcnow()
    stmt = select(Message).where(Message.expires_at.is_not(None))
    if conversation_id is not None:
        stmt = stmt.where(Message.conversation_id == conversation_id)

    expired_msgs = [
        m for m in db.scalars(stmt).all() if m.expires_at is not None and _as_utc(m.expires_at) <= now_check
    ]
    if not expired_msgs:
        return 0

    expired_ids = [m.id for m in expired_msgs]
    base = settings.attachment_path.resolve()
    for att in db.scalars(select(Attachment).where(Attachment.message_id.in_(expired_ids))).all():
        stored_key = Path(att.url).name
        if UPLOAD_KEY_PATTERN.fullmatch(stored_key):
            file_path = (base / stored_key).resolve()
            if file_path.parent == base and file_path.is_file():
                file_path.unlink(missing_ok=True)

    for m in expired_msgs:
        db.delete(m)
    db.commit()
    return len(expired_msgs)


def update_disappearing_timer(
    db: Session,
    conversation_id: int,
    actor: User,
    seconds: int | None,
) -> tuple[Conversation, list[int], MessageOut]:
    """Update disappearing messages timer (admin-only for groups) and post system notice."""
    if seconds not in ALLOWED_DISAPPEARING_SECONDS:
        raise AuthServiceError(
            "Invalid timer value. Choose Off, 30 seconds, 5 minutes, 1 hour, 24 hours, or 7 days.",
            422,
        )

    conv = ensure_active_member(db, conversation_id, actor.id)
    if conv.type == "group":
        ensure_group_admin(db, conversation_id, actor.id)

    purge_expired_messages(db, conversation_id)

    conv.disappearing_seconds = seconds
    now = next_conv_timestamp(db, conversation_id)
    conv.updated_at = now

    actor_name = user_label(actor)
    body = (
        f"{actor_name} turned off disappearing messages."
        if seconds is None
        else f"{actor_name} set disappearing messages to {_DURATION_LABELS[seconds]}."
    )
    sys_msg = Message(
        conversation_id=conversation_id,
        sender_id=actor.id,
        client_id=f"sys-disappear-{uuid.uuid4().hex}",
        type="system",
        body=body,
        created_at=now,
        expires_at=None,
    )
    db.add(sys_msg)
    db.commit()
    db.refresh(conv)
    db.refresh(sys_msg)

    member_ids = get_active_member_ids(db, conversation_id)
    return conv, member_ids, serialize_messages(db, [sys_msg])[0]
