from datetime import timedelta
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import (
    Conversation,
    ConversationMember,
    Message,
    MessageReceipt,
    User,
)
from app.realtime.manager import manager
from app.schemas.conversation import ConversationListItem, LastMessagePreview
from app.services.auth_service import AuthServiceError

ALLOWED_DISAPPEARING_SECONDS = {None, 30, 300, 3600, 86400, 604800}
_DISAPPEARING_LABELS = {
    30: "30 seconds",
    300: "5 minutes",
    3600: "1 hour",
    86400: "24 hours",
    604800: "7 days",
}


def compute_receipt_status(receipts: list[MessageReceipt]) -> str:
    """Compute aggregate delivery/read status across all recipients."""
    if not receipts:
        return "sent"
    if all(r.read_at is not None for r in receipts):
        return "read"
    if all(r.delivered_at is not None for r in receipts):
        return "delivered"
    return "sent"


def user_label(user: User | None) -> str:
    if not user:
        return "Unknown"
    return user.display_name or (
        f"@{user.username}" if user.username else user.phone or f"User {user.id}"
    )


def ensure_member_history_access(
    db: Session, conversation_id: int, user_id: int
) -> tuple[Conversation, ConversationMember]:
    """Allow active OR former members to read their permitted message history."""
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise AuthServiceError("Conversation not found", 404)
    member = db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == user_id,
        )
    )
    if not member:
        raise AuthServiceError("You are not a member of this conversation", 403)
    return conv, member


def ensure_active_member(db: Session, conversation_id: int, user_id: int) -> Conversation:
    """Verify conversation exists and user is currently an active member."""
    conv, member = ensure_member_history_access(db, conversation_id, user_id)
    if member.left_at is not None:
        raise AuthServiceError("You are no longer a member of this conversation", 403)
    return conv


def ensure_group_admin(
    db: Session, conversation_id: int, user_id: int
) -> tuple[Conversation, ConversationMember]:
    """Verify conversation is a group and user is an active admin."""
    conv = ensure_active_member(db, conversation_id, user_id)
    if conv.type != "group":
        raise AuthServiceError("Only group conversations support member management", 400)
    member = db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == user_id,
            ConversationMember.left_at.is_(None),
        )
    )
    if not member or member.role != "admin":
        raise AuthServiceError("Only group admins can manage members", 403)
    return conv, member


def get_active_member_ids(db: Session, conversation_id: int) -> list[int]:
    """Return active user IDs in a conversation."""
    return list(
        db.scalars(
            select(ConversationMember.user_id).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.left_at.is_(None),
            )
        ).all()
    )


def get_peer_user_ids_for_user(db: Session, user_id: int) -> list[int]:
    """Return distinct active co-members sharing any active conversation with user_id."""
    my_convs = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == user_id,
        ConversationMember.left_at.is_(None),
    )
    return list(
        db.scalars(
            select(ConversationMember.user_id)
            .distinct()
            .where(
                ConversationMember.conversation_id.in_(my_convs),
                ConversationMember.left_at.is_(None),
                ConversationMember.user_id != user_id,
            )
        ).all()
    )


def hydrate_conversations(
    db: Session,
    conversations: list[Conversation],
    current_user_id: int,
    my_memberships: dict[int, ConversationMember] | None = None,
) -> list[ConversationListItem]:
    if not conversations:
        return []

    conv_ids = [c.id for c in conversations]

    if my_memberships is None:
        my_rows = db.scalars(
            select(ConversationMember).where(
                ConversationMember.conversation_id.in_(conv_ids),
                ConversationMember.user_id == current_user_id,
            )
        ).all()
        my_memberships = {m.conversation_id: m for m in my_rows}

    member_rows = db.execute(
        select(ConversationMember, User)
        .join(User, User.id == ConversationMember.user_id)
        .where(
            ConversationMember.conversation_id.in_(conv_ids),
            ConversationMember.left_at.is_(None),
        )
    ).all()

    members_by_conv: dict[int, list[User]] = {cid: [] for cid in conv_ids}
    users_by_id: dict[int, User] = {}
    for member, user in member_rows:
        members_by_conv[member.conversation_id].append(user)
        users_by_id[user.id] = user

    now_check = utcnow()
    # Latest visible message per conversation respecting joined_at, left_at, and expiration
    latest_subq = (
        select(
            Message.conversation_id.label("conv_id"),
            func.max(Message.id).label("max_id"),
        )
        .join(
            ConversationMember,
            (ConversationMember.conversation_id == Message.conversation_id)
            & (ConversationMember.user_id == current_user_id),
        )
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.created_at >= ConversationMember.joined_at,
            or_(
                ConversationMember.left_at.is_(None),
                Message.created_at <= ConversationMember.left_at,
            ),
            or_(
                Message.expires_at.is_(None),
                Message.expires_at > now_check,
            ),
        )
        .group_by(Message.conversation_id)
        .subquery()
    )
    last_msgs = db.scalars(
        select(Message).join(latest_subq, Message.id == latest_subq.c.max_id)
    ).all()
    last_msg_by_conv = {m.conversation_id: m for m in last_msgs}

    missing_sender_ids = {m.sender_id for m in last_msgs if m.sender_id not in users_by_id}
    if missing_sender_ids:
        for u in db.scalars(select(User).where(User.id.in_(missing_sender_ids))).all():
            users_by_id[u.id] = u

    outgoing_last_ids = [
        m.id for m in last_msgs if m.sender_id == current_user_id and m.type != "system"
    ]
    receipts_by_msg: dict[int, list[MessageReceipt]] = {mid: [] for mid in outgoing_last_ids}
    if outgoing_last_ids:
        for r in db.scalars(
            select(MessageReceipt).where(MessageReceipt.message_id.in_(outgoing_last_ids))
        ).all():
            receipts_by_msg[r.message_id].append(r)

    unread_rows = db.execute(
        select(Message.conversation_id, func.count(Message.id))
        .join(
            ConversationMember,
            (ConversationMember.conversation_id == Message.conversation_id)
            & (ConversationMember.user_id == current_user_id)
            & (ConversationMember.left_at.is_(None)),
        )
        .join(
            MessageReceipt,
            (MessageReceipt.message_id == Message.id)
            & (MessageReceipt.user_id == current_user_id),
        )
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.sender_id != current_user_id,
            Message.created_at >= ConversationMember.joined_at,
            MessageReceipt.read_at.is_(None),
            or_(
                Message.expires_at.is_(None),
                Message.expires_at > now_check,
            ),
        )
        .group_by(Message.conversation_id)
    ).all()
    unread_by_conv = {cid: count for cid, count in unread_rows}

    result: list[ConversationListItem] = []
    for conv in conversations:
        members = members_by_conv.get(conv.id, [])
        my_mem = my_memberships.get(conv.id)
        is_member = bool(my_mem and my_mem.left_at is None)
        my_role = my_mem.role if (is_member and conv.type == "group" and my_mem) else None

        peer: User | None = None
        if conv.type == "direct":
            peer = next((u for u in members if u.id != current_user_id), None)
            title = user_label(peer)
            avatar_url = peer.avatar_url if peer else None
            peer_id = peer.id if peer else None
            online = manager.is_online(peer.id) if peer else False
            last_seen = peer.last_seen_at if peer else None
        else:
            title = conv.name or "Group"
            avatar_url = conv.avatar_url
            peer_id = None
            online = False
            last_seen = None

        last_msg = last_msg_by_conv.get(conv.id)
        last_preview: LastMessagePreview | None = None
        if last_msg is not None:
            sender = users_by_id.get(last_msg.sender_id)
            msg_status = (
                compute_receipt_status(receipts_by_msg.get(last_msg.id, []))
                if last_msg.sender_id == current_user_id and last_msg.type != "system"
                else None
            )
            last_preview = LastMessagePreview(
                id=last_msg.id,
                sender_id=last_msg.sender_id,
                sender_name=user_label(sender),
                type=last_msg.type,
                body=last_msg.body,
                created_at=last_msg.created_at,
                status=msg_status,  # type: ignore[arg-type]
            )

        effective_updated_at = (
            conv.updated_at
            if is_member
            else (last_msg.created_at if last_msg else (my_mem.left_at if my_mem and my_mem.left_at else conv.updated_at))
        )

        result.append(
            ConversationListItem(
                id=conv.id,
                type=conv.type,  # type: ignore[arg-type]
                title=title,
                avatar_url=avatar_url,
                peer_user_id=peer_id,
                is_online=online,
                last_seen_at=last_seen,
                unread_count=unread_by_conv.get(conv.id, 0) if is_member else 0,
                is_member=is_member,
                my_role=my_role,  # type: ignore[arg-type]
                member_count=len(members),
                disappearing_seconds=conv.disappearing_seconds,
                updated_at=effective_updated_at,
                last_message=last_preview,
            )
        )
    result.sort(key=lambda item: (item.updated_at, item.id), reverse=True)
    return result


def list_user_conversations(db: Session, current_user_id: int) -> list[ConversationListItem]:
    """Return active and past conversations for the current user, newest visible activity first."""
    rows = db.execute(
        select(Conversation, ConversationMember)
        .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
        .where(ConversationMember.user_id == current_user_id)
    ).all()
    convs = [c for c, _ in rows]
    my_map = {c.id: m for c, m in rows}
    return hydrate_conversations(db, convs, current_user_id, my_map)


def get_or_create_direct_conversation(
    db: Session, current_user_id: int, target_user_id: int
) -> ConversationListItem:
    """Return an existing direct chat between two users, or create one using direct_key."""
    if target_user_id == current_user_id:
        raise AuthServiceError("Cannot create a direct conversation with yourself", 400)

    target_user = db.get(User, target_user_id)
    if not target_user:
        raise AuthServiceError("Target user not found", 404)

    low, high = sorted((current_user_id, target_user_id))
    direct_key = f"{low}:{high}"

    existing = db.scalar(select(Conversation).where(Conversation.direct_key == direct_key))
    if existing:
        return hydrate_conversations(db, [existing], current_user_id)[0]

    conv = Conversation(
        type="direct",
        direct_key=direct_key,
        created_by=current_user_id,
        updated_at=utcnow(),
    )
    try:
        db.add(conv)
        db.flush()
        db.add(ConversationMember(conversation_id=conv.id, user_id=current_user_id, role="member"))
        db.add(ConversationMember(conversation_id=conv.id, user_id=target_user_id, role="member"))
        db.commit()
        db.refresh(conv)
    except IntegrityError:
        db.rollback()
        conv = db.scalar(select(Conversation).where(Conversation.direct_key == direct_key))
        if conv is None:
            raise

    return hydrate_conversations(db, [conv], current_user_id)[0]
