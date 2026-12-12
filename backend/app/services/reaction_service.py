from collections import defaultdict
from datetime import datetime, timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import ConversationMember, Message, Reaction
from app.schemas.message import ReactionSummary, ReactionUpdatedOut
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import ensure_active_member, get_active_member_ids


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _aggregate_message_reactions(db: Session, message_id: int) -> list[ReactionSummary]:
    by_emoji: dict[str, list[int]] = defaultdict(list)
    for rx in db.scalars(
        select(Reaction).where(Reaction.message_id == message_id).order_by(Reaction.user_id.asc())
    ).all():
        by_emoji[rx.emoji].append(rx.user_id)
    return [
        ReactionSummary(emoji=emoji, count=len(uids), user_ids=uids)
        for emoji, uids in by_emoji.items()
    ]


def _get_reactable_message(
    db: Session, message_id: int, user_id: int
) -> tuple[Message, list[int]]:
    msg = db.scalar(select(Message).where(Message.id == message_id))
    if msg is None:
        raise AuthServiceError("Message not found", 404)

    ensure_active_member(db, msg.conversation_id, user_id)
    member = db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == msg.conversation_id,
            ConversationMember.user_id == user_id,
            ConversationMember.left_at.is_(None),
        )
    )
    now_check = utcnow()
    if (
        (member is not None and _as_utc(msg.created_at) < _as_utc(member.joined_at))
        or (msg.expires_at is not None and _as_utc(msg.expires_at) <= now_check)
    ):
        raise AuthServiceError("Message not found", 404)

    if msg.type == "system":
        raise AuthServiceError("Cannot react to system messages", 400)

    member_ids = get_active_member_ids(db, msg.conversation_id)
    return msg, member_ids


def upsert_message_reaction(
    db: Session,
    message_id: int,
    user_id: int,
    emoji: str,
) -> tuple[ReactionUpdatedOut, list[int]]:
    """Create or replace a user's single reaction on a message."""
    clean_emoji = emoji.strip()
    if not clean_emoji or len(clean_emoji) > 16 or any(c in clean_emoji for c in "<>\"'&"):
        raise AuthServiceError("Invalid reaction emoji", 422)

    msg, member_ids = _get_reactable_message(db, message_id, user_id)
    existing = db.scalar(
        select(Reaction).where(
            Reaction.message_id == message_id,
            Reaction.user_id == user_id,
        )
    )
    if existing:
        existing.emoji = clean_emoji
    else:
        db.add(Reaction(message_id=message_id, user_id=user_id, emoji=clean_emoji))
    db.commit()

    payload = ReactionUpdatedOut(
        conversation_id=msg.conversation_id,
        message_id=message_id,
        reactions=_aggregate_message_reactions(db, message_id),
    )
    return payload, member_ids


def delete_message_reaction(
    db: Session,
    message_id: int,
    user_id: int,
) -> tuple[ReactionUpdatedOut, list[int]]:
    """Remove the current user's reaction from a message if present."""
    msg, member_ids = _get_reactable_message(db, message_id, user_id)
    existing = db.scalar(
        select(Reaction).where(
            Reaction.message_id == message_id,
            Reaction.user_id == user_id,
        )
    )
    if existing:
        db.delete(existing)
        db.commit()

    payload = ReactionUpdatedOut(
        conversation_id=msg.conversation_id,
        message_id=message_id,
        reactions=_aggregate_message_reactions(db, message_id),
    )
    return payload, member_ids
