from datetime import datetime, timedelta, timezone
import uuid
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import Conversation, ConversationMember, Message, User
from app.realtime.manager import manager
from app.schemas.conversation import ConversationListItem, GroupMemberOut
from app.schemas.message import MessageOut
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import (
    ensure_active_member,
    ensure_group_admin,
    ensure_member_history_access,
    get_active_member_ids,
    hydrate_conversations,
    user_label,
)
from app.services.message_service import next_conv_timestamp, serialize_messages


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def _add_system_message(
    db: Session, conv: Conversation, actor_id: int, body: str, ts: datetime
) -> Message:
    msg = Message(
        conversation_id=conv.id,
        sender_id=actor_id,
        client_id=f"sys-{uuid.uuid4().hex}",
        type="system",
        body=body,
        created_at=ts,
    )
    db.add(msg)
    conv.updated_at = ts
    db.flush()
    return msg


def create_group_conversation(
    db: Session, creator: User, name: str, member_ids: list[int]
) -> tuple[Conversation, list[int], MessageOut]:
    """Create a group with creator as admin, add members, and emit a system message."""
    clean_name = name.strip()
    if not clean_name:
        raise AuthServiceError("Group name is required", 422)

    unique_other_ids = list(dict.fromkeys(uid for uid in member_ids if uid != creator.id))
    if unique_other_ids:
        found_users = list(db.scalars(select(User).where(User.id.in_(unique_other_ids))).all())
        if len(found_users) != len(unique_other_ids):
            raise AuthServiceError("One or more selected users were not found", 404)

    now = utcnow()
    conv = Conversation(
        type="group",
        name=clean_name,
        created_by=creator.id,
        updated_at=now,
    )
    db.add(conv)
    db.flush()

    all_ids = [creator.id, *unique_other_ids]
    for uid in all_ids:
        db.add(
            ConversationMember(
                conversation_id=conv.id,
                user_id=uid,
                role="admin" if uid == creator.id else "member",
                joined_at=now,
            )
        )

    sys_msg = _add_system_message(
        db, conv, creator.id, f'{user_label(creator)} created the group "{clean_name}"', now
    )
    db.commit()
    db.refresh(conv)
    db.refresh(sys_msg)
    return conv, all_ids, serialize_messages(db, [sys_msg])[0]


def list_group_members(
    db: Session, conversation_id: int, current_user_id: int
) -> list[GroupMemberOut]:
    """Return active members of a group conversation (admins first)."""
    conv, _ = ensure_member_history_access(db, conversation_id, current_user_id)
    if conv.type != "group":
        raise AuthServiceError("Not a group conversation", 400)

    rows = db.execute(
        select(ConversationMember, User)
        .join(User, User.id == ConversationMember.user_id)
        .where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.left_at.is_(None),
        )
        .order_by(ConversationMember.joined_at.asc(), ConversationMember.user_id.asc())
    ).all()

    members = [
        GroupMemberOut(
            user_id=u.id,
            display_name=user_label(u),
            username=u.username,
            phone=u.phone,
            avatar_url=u.avatar_url,
            role=m.role,  # type: ignore[arg-type]
            is_online=manager.is_online(u.id),
            joined_at=m.joined_at,
        )
        for m, u in rows
    ]
    members.sort(key=lambda m: (0 if m.role == "admin" else 1, m.joined_at, m.user_id))
    return members


def add_group_members(
    db: Session, conversation_id: int, admin: User, user_ids: list[int]
) -> tuple[Conversation, list[int], list[int], list[MessageOut]]:
    """Admin-only: add or re-add users to a group and record system messages."""
    conv, _ = ensure_group_admin(db, conversation_id, admin.id)
    target_ids = list(dict.fromkeys(uid for uid in user_ids if uid != admin.id))
    if not target_ids:
        raise AuthServiceError("Select at least one user to add", 422)

    users_map = {
        u.id: u for u in db.scalars(select(User).where(User.id.in_(target_ids))).all()
    }
    if len(users_map) != len(target_ids):
        raise AuthServiceError("One or more users were not found", 404)

    existing_map = {
        m.user_id: m
        for m in db.scalars(
            select(ConversationMember).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.user_id.in_(target_ids),
            )
        ).all()
    }

    ts = next_conv_timestamp(db, conversation_id)
    added_ids: list[int] = []
    sys_msgs: list[Message] = []

    for uid in target_ids:
        existing = existing_map.get(uid)
        if existing and existing.left_at is None:
            continue
        if existing:
            existing.left_at = None
            existing.joined_at = ts
            existing.role = "member"
        else:
            db.add(
                ConversationMember(
                    conversation_id=conversation_id,
                    user_id=uid,
                    role="member",
                    joined_at=ts,
                )
            )
        added_ids.append(uid)
        sys_msgs.append(
            _add_system_message(
                db, conv, admin.id, f"{user_label(admin)} added {user_label(users_map[uid])}", ts
            )
        )
        ts = ts + timedelta(microseconds=1)

    if not added_ids:
        return conv, [], get_active_member_ids(db, conversation_id), []

    db.commit()
    for m in sys_msgs:
        db.refresh(m)
    active_ids = get_active_member_ids(db, conversation_id)
    return conv, added_ids, active_ids, serialize_messages(db, sys_msgs)


def remove_or_leave_member(
    db: Session, conversation_id: int, actor: User, target_user_id: int
) -> tuple[Conversation, list[int], MessageOut]:
    """Leave self or (admin-only) remove another user; promote oldest member if last admin leaves."""
    is_self_leave = target_user_id == actor.id
    if is_self_leave:
        conv = ensure_active_member(db, conversation_id, actor.id)
        if conv.type != "group":
            raise AuthServiceError("You cannot leave a direct conversation", 400)
    else:
        conv, _ = ensure_group_admin(db, conversation_id, actor.id)

    target_member = db.scalar(
        select(ConversationMember).where(
            ConversationMember.conversation_id == conversation_id,
            ConversationMember.user_id == target_user_id,
            ConversationMember.left_at.is_(None),
        )
    )
    if not target_member:
        raise AuthServiceError("User is not an active member of this group", 404)

    target_user = actor if is_self_leave else db.get(User, target_user_id)
    was_admin = target_member.role == "admin"

    ts = next_conv_timestamp(db, conversation_id)
    target_member.left_at = ts
    target_member.role = "member"

    promoted_name: str | None = None
    if is_self_leave and was_admin:
        remaining_admins = db.scalar(
            select(func.count(ConversationMember.user_id)).where(
                ConversationMember.conversation_id == conversation_id,
                ConversationMember.left_at.is_(None),
                ConversationMember.role == "admin",
                ConversationMember.user_id != target_user_id,
            )
        ) or 0
        if remaining_admins == 0:
            oldest = db.scalar(
                select(ConversationMember)
                .where(
                    ConversationMember.conversation_id == conversation_id,
                    ConversationMember.left_at.is_(None),
                    ConversationMember.user_id != target_user_id,
                )
                .order_by(ConversationMember.joined_at.asc(), ConversationMember.user_id.asc())
            )
            if oldest:
                oldest.role = "admin"
                promoted_name = user_label(db.get(User, oldest.user_id))

    if is_self_leave:
        body = f"{user_label(actor)} left the group"
        if promoted_name:
            body = f"{body}. {promoted_name} is now an admin"
    else:
        body = f"{user_label(actor)} removed {user_label(target_user)}"

    sys_msg = _add_system_message(db, conv, actor.id, body, ts)
    db.commit()
    db.refresh(sys_msg)
    remaining_ids = get_active_member_ids(db, conversation_id)
    return conv, remaining_ids, serialize_messages(db, [sys_msg])[0]


def hydrate_for_user(db: Session, conv: Conversation, user_id: int) -> ConversationListItem:
    return hydrate_conversations(db, [conv], user_id)[0]
