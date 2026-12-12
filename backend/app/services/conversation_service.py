from datetime import datetime
from sqlalchemy import func, select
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


def compute_receipt_status(receipts: list[MessageReceipt]) -> str:
    """Compute aggregate delivery/read status across all recipients."""
    if not receipts:
        return "sent"
    if all(r.read_at is not None for r in receipts):
        return "read"
    if all(r.delivered_at is not None for r in receipts):
        return "delivered"
    return "sent"


def _user_label(user: User | None) -> str:
    if not user:
        return "Unknown"
    return user.display_name or (f"@{user.username}" if user.username else user.phone or f"User {user.id}")


def ensure_active_member(db: Session, conversation_id: int, user_id: int) -> Conversation:
    """Verify conversation exists and user is an active member, else raise 404/403."""
    conv = db.get(Conversation, conversation_id)
    if not conv:
        raise AuthServiceError("Conversation not found", 404)
    member = db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == user_id,
            ConversationMember.left_at.is_(None),
        )
    )
    if not member:
        raise AuthServiceError("You are not a member of this conversation", 403)
    return conv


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
    """Return distinct active co-members sharing any conversation with user_id."""
    my_convs = select(ConversationMember.conversation_id).where(
        ConversationMember.user_id == user_id,
        ConversationMember.left_at.is_(None),
    )
    peers = db.scalars(
        select(ConversationMember.user_id)
        .distinct()
        .where(
            ConversationMember.conversation_id.in_(my_convs),
            ConversationMember.left_at.is_(None),
            ConversationMember.user_id != user_id,
        )
    ).all()
    return list(peers)


def _hydrate_conversations(
    db: Session, conversations: list[Conversation], current_user_id: int
) -> list[ConversationListItem]:
    if not conversations:
        return []

    conv_ids = [c.id for c in conversations]

    # 1. Batch-load active members and their User records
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

    # 2. Batch-load the latest message per conversation using MAX(id) subquery
    latest_subq = (
        select(
            Message.conversation_id.label("conv_id"),
            func.max(Message.id).label("max_id"),
        )
        .where(Message.conversation_id.in_(conv_ids))
        .group_by(Message.conversation_id)
        .subquery()
    )
    last_msgs = db.scalars(
        select(Message).join(latest_subq, Message.id == latest_subq.c.max_id)
    ).all()
    last_msg_by_conv = {m.conversation_id: m for m in last_msgs}

    # Ensure senders of last messages are in users_by_id (even if a sender later left)
    missing_sender_ids = {
        m.sender_id for m in last_msgs if m.sender_id not in users_by_id
    }
    if missing_sender_ids:
        for u in db.scalars(select(User).where(User.id.in_(missing_sender_ids))).all():
            users_by_id[u.id] = u

    # 3. Batch-load receipts for outgoing last messages
    outgoing_last_ids = [
        m.id for m in last_msgs if m.sender_id == current_user_id
    ]
    receipts_by_msg: dict[int, list[MessageReceipt]] = {mid: [] for mid in outgoing_last_ids}
    if outgoing_last_ids:
        for r in db.scalars(
            select(MessageReceipt).where(MessageReceipt.message_id.in_(outgoing_last_ids))
        ).all():
            receipts_by_msg[r.message_id].append(r)

    # 4. Batch-compute unread counts per conversation using ONLY current_user_id's receipts
    unread_rows = db.execute(
        select(Message.conversation_id, func.count(Message.id))
        .join(
            MessageReceipt,
            (MessageReceipt.message_id == Message.id)
            & (MessageReceipt.user_id == current_user_id),
        )
        .where(
            Message.conversation_id.in_(conv_ids),
            Message.sender_id != current_user_id,
            MessageReceipt.read_at.is_(None),
        )
        .group_by(Message.conversation_id)
    ).all()
    unread_by_conv = {cid: count for cid, count in unread_rows}

    result: list[ConversationListItem] = []
    for conv in conversations:
        members = members_by_conv.get(conv.id, [])
        peer: User | None = None
        if conv.type == "direct":
            peer = next((u for u in members if u.id != current_user_id), None)
            title = _user_label(peer)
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
                if last_msg.sender_id == current_user_id
                else None
            )
            last_preview = LastMessagePreview(
                id=last_msg.id,
                sender_id=last_msg.sender_id,
                sender_name=_user_label(sender),
                type=last_msg.type,
                body=last_msg.body,
                created_at=last_msg.created_at,
                status=msg_status,  # type: ignore[arg-type]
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
                unread_count=unread_by_conv.get(conv.id, 0),
                updated_at=conv.updated_at,
                last_message=last_preview,
            )
        )
    return result


def list_user_conversations(db: Session, current_user_id: int) -> list[ConversationListItem]:
    """Return active conversations for the current user, ordered by newest activity first."""
    conversations = db.scalars(
        select(Conversation)
        .join(ConversationMember, ConversationMember.conversation_id == Conversation.id)
        .where(
            ConversationMember.user_id == current_user_id,
            ConversationMember.left_at.is_(None),
        )
        .order_by(Conversation.updated_at.desc(), Conversation.id.desc())
    ).all()
    return _hydrate_conversations(db, list(conversations), current_user_id)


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
        return _hydrate_conversations(db, [existing], current_user_id)[0]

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

    return _hydrate_conversations(db, [conv], current_user_id)[0]
