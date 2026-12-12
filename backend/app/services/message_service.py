from collections import defaultdict
from datetime import datetime, timedelta, timezone
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import (
    Attachment,
    ConversationMember,
    Message,
    MessageReceipt,
    Reaction,
    User,
)
from app.schemas.message import (
    AttachmentOut,
    CreateMessageIn,
    MessageOut,
    MessagesPageOut,
    ReactionSummary,
    ReplyPreviewOut,
)
from app.services.auth_service import AuthServiceError
from app.services.upload_service import sanitize_filename, validate_pending_upload
from app.services.conversation_service import (
    compute_receipt_status,
    ensure_active_member,
    ensure_member_history_access,
    get_active_member_ids,
    user_label,
)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def next_conv_timestamp(db: Session, conversation_id: int) -> datetime:
    """Return a strictly monotonic UTC timestamp for conversation messages/membership boundaries."""
    now = utcnow()
    latest = db.scalar(
        select(func.max(Message.created_at)).where(Message.conversation_id == conversation_id)
    )
    if latest is not None:
        latest_utc = _as_utc(latest)
        if now <= latest_utc:
            return latest_utc + timedelta(microseconds=1)
    return now


def serialize_messages(
    db: Session,
    rows: list[Message],
    visible_since: datetime | None = None,
) -> list[MessageOut]:
    """Hydrate Message ORM rows into MessageOut payloads with batch queries."""
    if not rows:
        return []

    msg_ids = [m.id for m in rows]
    reply_ids = list({m.reply_to_id for m in rows if m.reply_to_id is not None})
    reply_msgs_by_id: dict[int, Message] = {}
    if reply_ids:
        now_check = utcnow()
        for rm in db.scalars(select(Message).where(Message.id.in_(reply_ids))).all():
            if rm.expires_at is not None and _as_utc(rm.expires_at) <= now_check:
                continue
            if visible_since is not None and _as_utc(rm.created_at) < _as_utc(visible_since):
                continue
            reply_msgs_by_id[rm.id] = rm

    sender_ids = list(
        {m.sender_id for m in rows} | {rm.sender_id for rm in reply_msgs_by_id.values()}
    )

    users_by_id = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(sender_ids))).all()
    }
    receipts_by_msg: dict[int, list[MessageReceipt]] = defaultdict(list)
    for r in db.scalars(
        select(MessageReceipt).where(MessageReceipt.message_id.in_(msg_ids))
    ).all():
        receipts_by_msg[r.message_id].append(r)

    reactions_by_msg: dict[int, dict[str, list[int]]] = defaultdict(lambda: defaultdict(list))
    for rx in db.scalars(select(Reaction).where(Reaction.message_id.in_(msg_ids))).all():
        reactions_by_msg[rx.message_id][rx.emoji].append(rx.user_id)

    attachments_by_msg: dict[int, list[Attachment]] = defaultdict(list)
    for att in db.scalars(
        select(Attachment).where(Attachment.message_id.in_(msg_ids)).order_by(Attachment.id.asc())
    ).all():
        attachments_by_msg[att.message_id].append(att)

    items: list[MessageOut] = []
    for msg in rows:
        sender = users_by_id.get(msg.sender_id)
        status = compute_receipt_status(receipts_by_msg.get(msg.id, []))
        rx_map = reactions_by_msg.get(msg.id, {})
        reaction_list = [
            ReactionSummary(emoji=emoji, count=len(uids), user_ids=uids)
            for emoji, uids in rx_map.items()
        ]
        ref = reply_msgs_by_id.get(msg.reply_to_id) if msg.reply_to_id is not None else None
        reply_preview = (
            ReplyPreviewOut(
                id=ref.id,
                sender_id=ref.sender_id,
                sender_name=user_label(users_by_id.get(ref.sender_id)),
                type=ref.type,
                body=ref.body,
            )
            if ref is not None and ref.conversation_id == msg.conversation_id
            else None
        )
        items.append(
            MessageOut(
                id=msg.id,
                conversation_id=msg.conversation_id,
                sender_id=msg.sender_id,
                sender_name=user_label(sender),
                sender_avatar_url=sender.avatar_url if sender else None,
                client_id=msg.client_id,
                type=msg.type,
                body=msg.body,
                reply_to_id=msg.reply_to_id,
                reply_to=reply_preview,
                created_at=msg.created_at,
                expires_at=msg.expires_at,
                status=status,  # type: ignore[arg-type]
                reactions=reaction_list,
                attachments=[
                    AttachmentOut(
                        id=att.id,
                        file_name=att.file_name,
                        mime_type=att.mime_type,
                        size=att.size,
                        url=f"/attachments/{att.id}",
                    )
                    for att in attachments_by_msg.get(msg.id, [])
                ],
            )
        )
    return items


def list_messages_page(
    db: Session,
    conversation_id: int,
    current_user_id: int,
    before: int | None = None,
    limit: int = 30,
) -> MessagesPageOut:
    """Return cursor-paginated messages respecting member join/leave history boundaries."""
    _conv, my_member = ensure_member_history_access(db, conversation_id, current_user_id)

    page_size = max(1, min(limit, 100))
    now_check = utcnow()
    stmt = select(Message).where(
        Message.conversation_id == conversation_id,
        Message.created_at >= my_member.joined_at,
        or_(
            Message.expires_at.is_(None),
            Message.expires_at > now_check,
        ),
    )
    if my_member.left_at is not None:
        stmt = stmt.where(Message.created_at <= my_member.left_at)
    if before is not None:
        stmt = stmt.where(Message.id < before)

    rows = list(db.scalars(stmt.order_by(Message.id.desc()).limit(page_size + 1)).all())
    has_more = len(rows) > page_size
    page_rows = list(reversed(rows[:page_size]))
    items = serialize_messages(db, page_rows, visible_since=my_member.joined_at)
    next_before = items[0].id if has_more and items else None
    return MessagesPageOut(items=items, next_before=next_before, has_more=has_more)


def create_message(
    db: Session,
    conversation_id: int,
    sender_id: int,
    payload: CreateMessageIn,
) -> tuple[MessageOut, list[int], bool]:
    """Persist a message idempotently by (sender_id, client_id) and create receipts."""
    conv = ensure_active_member(db, conversation_id, sender_id)
    clean_body = payload.body.strip()
    if payload.attachment is None and payload.type == "text" and not clean_body:
        raise AuthServiceError("Message body cannot be empty", 422)

    member_ids = get_active_member_ids(db, conversation_id)
    existing = db.scalar(
        select(Message).where(
            Message.sender_id == sender_id,
            Message.client_id == payload.client_id,
        )
    )
    if existing:
        if existing.conversation_id != conversation_id:
            raise AuthServiceError("client_id already used in another conversation", 409)
        return serialize_messages(db, [existing])[0], member_ids, False

    validated_att: tuple[str, str, str, int, bool] | None = None
    if payload.attachment is not None:
        disk_path, real_mime, real_size, is_image = validate_pending_upload(
            payload.attachment.upload_key, sender_id
        )
        safe_name = sanitize_filename(payload.attachment.file_name, disk_path.suffix.lower())
        validated_att = (disk_path.name, safe_name, real_mime, real_size, is_image)

    if payload.reply_to_id is not None:
        sender_member = db.scalar(
            select(ConversationMember).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id == sender_id,
                ConversationMember.left_at.is_(None),
            )
        )
        target_msg = db.scalar(
            select(Message).where(
                Message.id == payload.reply_to_id,
                Message.conversation_id == conversation_id,
            )
        )
        now_check = utcnow()
        if (
            target_msg is None
            or (
                sender_member is not None
                and _as_utc(target_msg.created_at) < _as_utc(sender_member.joined_at)
            )
            or (
                target_msg.expires_at is not None
                and _as_utc(target_msg.expires_at) <= now_check
            )
        ):
            raise AuthServiceError("Reply target not found in this conversation", 404)

    now = next_conv_timestamp(db, conversation_id)
    resolved_type = (
        ("image" if validated_att[4] else "file")
        if validated_att is not None
        else payload.type
    )
    resolved_body = (
        (clean_body or None)
        if validated_att is not None or payload.type == "text"
        else payload.body
    )
    expires_at = (
        now + timedelta(seconds=conv.disappearing_seconds)
        if conv.disappearing_seconds and resolved_type != "system"
        else None
    )
    msg = Message(
        conversation_id=conversation_id,
        sender_id=sender_id,
        client_id=payload.client_id,
        type=resolved_type,
        body=resolved_body,
        reply_to_id=payload.reply_to_id,
        created_at=now,
        expires_at=expires_at,
    )
    try:
        db.add(msg)
        db.flush()
        if validated_att is not None:
            stored_key, safe_name, real_mime, real_size, _is_img = validated_att
            att = Attachment(
                message_id=msg.id,
                file_name=safe_name,
                mime_type=real_mime,
                size=real_size,
                url="",
            )
            db.add(att)
            db.flush()
            att.url = f"/attachments/{att.id}/{stored_key}"
        for uid in member_ids:
            if uid != sender_id:
                db.add(MessageReceipt(message_id=msg.id, user_id=uid))
        conv.updated_at = now
        db.commit()
        db.refresh(msg)
    except IntegrityError:
        db.rollback()
        dup = db.scalar(
            select(Message).where(
                Message.sender_id == sender_id,
                Message.client_id == payload.client_id,
            )
        )
        if dup and dup.conversation_id == conversation_id:
            return serialize_messages(db, [dup])[0], member_ids, False
        raise

    return serialize_messages(db, [msg])[0], member_ids, True


def _recompute_status_updates(
    db: Session, touched_pairs: list[tuple[int, int]]
) -> list[tuple[int, int, str]]:
    if not touched_pairs:
        return []
    msg_ids = list({mid for _, mid in touched_pairs})
    receipts_by_msg: dict[int, list[MessageReceipt]] = defaultdict(list)
    for r in db.scalars(
        select(MessageReceipt).where(MessageReceipt.message_id.in_(msg_ids))
    ).all():
        receipts_by_msg[r.message_id].append(r)

    seen: set[int] = set()
    updates: list[tuple[int, int, str]] = []
    for conv_id, msg_id in touched_pairs:
        if msg_id in seen:
            continue
        seen.add(msg_id)
        updates.append((conv_id, msg_id, compute_receipt_status(receipts_by_msg[msg_id])))
    return updates


def mark_messages_delivered(
    db: Session, user_id: int, conversation_id: int, message_ids: list[int]
) -> list[tuple[int, int, str]]:
    """Mark receipts delivered forward-only for recipient user_id."""
    if not message_ids:
        return []
    ensure_active_member(db, conversation_id, user_id)

    now = utcnow()
    rows = db.execute(
        select(MessageReceipt, Message.conversation_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            MessageReceipt.user_id == user_id,
            MessageReceipt.message_id.in_(message_ids),
            MessageReceipt.delivered_at.is_(None),
            Message.conversation_id == conversation_id,
            Message.sender_id != user_id,
            or_(Message.expires_at.is_(None), Message.expires_at > now),
        )
    ).all()

    touched: list[tuple[int, int]] = []
    for receipt, conv_id in rows:
        receipt.delivered_at = now
        touched.append((conv_id, receipt.message_id))
    if not touched:
        return []
    db.commit()
    return _recompute_status_updates(db, touched)


def mark_messages_read(
    db: Session,
    user_id: int,
    conversation_id: int,
    message_ids: list[int] | None = None,
    up_to_id: int | None = None,
) -> list[tuple[int, int, str]]:
    """Mark receipts read (and delivered if missing) forward-only for recipient user_id."""
    ensure_active_member(db, conversation_id, user_id)

    now = utcnow()
    stmt = (
        select(MessageReceipt, Message.conversation_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .where(
            MessageReceipt.user_id == user_id,
            MessageReceipt.read_at.is_(None),
            Message.conversation_id == conversation_id,
            Message.sender_id != user_id,
            or_(Message.expires_at.is_(None), Message.expires_at > now),
        )
    )
    if message_ids:
        stmt = stmt.where(MessageReceipt.message_id.in_(message_ids))
    elif up_to_id is not None:
        stmt = stmt.where(Message.id <= up_to_id)
    else:
        return []

    rows = db.execute(stmt).all()
    touched: list[tuple[int, int]] = []
    for receipt, conv_id in rows:
        if receipt.delivered_at is None:
            receipt.delivered_at = now
        receipt.read_at = now
        touched.append((conv_id, receipt.message_id))
    if not touched:
        return []
    db.commit()
    return _recompute_status_updates(db, touched)


def mark_pending_delivered_on_connect(
    db: Session, user_id: int
) -> list[tuple[int, int, str, list[int]]]:
    """Mark all pending undelivered messages as delivered when user connects via WS."""
    now = utcnow()
    rows = db.execute(
        select(MessageReceipt, Message.conversation_id)
        .join(Message, Message.id == MessageReceipt.message_id)
        .join(
            ConversationMember,
            (ConversationMember.conversation_id == Message.conversation_id)
            & (ConversationMember.user_id == user_id)
            & (ConversationMember.left_at.is_(None)),
        )
        .where(
            MessageReceipt.user_id == user_id,
            MessageReceipt.delivered_at.is_(None),
            Message.sender_id != user_id,
            or_(Message.expires_at.is_(None), Message.expires_at > now),
        )
    ).all()

    touched: list[tuple[int, int]] = []
    for receipt, conv_id in rows:
        receipt.delivered_at = now
        touched.append((conv_id, receipt.message_id))
    if not touched:
        return []
    db.commit()

    updates = _recompute_status_updates(db, touched)
    members_cache: dict[int, list[int]] = {}
    enriched: list[tuple[int, int, str, list[int]]] = []
    for conv_id, msg_id, status in updates:
        if conv_id not in members_cache:
            members_cache[conv_id] = get_active_member_ids(db, conv_id)
        enriched.append((conv_id, msg_id, status, members_cache[conv_id]))
    return enriched
