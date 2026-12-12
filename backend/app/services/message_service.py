from collections import defaultdict
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Message, MessageReceipt, Reaction, User
from app.schemas.message import MessageOut, MessagesPageOut, ReactionSummary
from app.services.conversation_service import compute_receipt_status, ensure_active_member


def _sender_label(user: User | None) -> str:
    if not user:
        return "Unknown"
    return user.display_name or (f"@{user.username}" if user.username else user.phone or f"User {user.id}")


def list_messages_page(
    db: Session,
    conversation_id: int,
    current_user_id: int,
    before: int | None = None,
    limit: int = 30,
) -> MessagesPageOut:
    """Return cursor-paginated messages (oldest -> newest) for an authorized member."""
    ensure_active_member(db, conversation_id, current_user_id)

    page_size = max(1, min(limit, 100))
    stmt = select(Message).where(Message.conversation_id == conversation_id)
    if before is not None:
        stmt = stmt.where(Message.id < before)

    rows = list(
        db.scalars(stmt.order_by(Message.id.desc()).limit(page_size + 1)).all()
    )
    has_more = len(rows) > page_size
    page_rows = list(reversed(rows[:page_size]))

    if not page_rows:
        return MessagesPageOut(items=[], next_before=None, has_more=False)

    msg_ids = [m.id for m in page_rows]
    sender_ids = list({m.sender_id for m in page_rows})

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

    items: list[MessageOut] = []
    for msg in page_rows:
        sender = users_by_id.get(msg.sender_id)
        status = compute_receipt_status(receipts_by_msg.get(msg.id, []))
        rx_map = reactions_by_msg.get(msg.id, {})
        reaction_list = [
            ReactionSummary(emoji=emoji, count=len(uids), user_ids=uids)
            for emoji, uids in rx_map.items()
        ]
        items.append(
            MessageOut(
                id=msg.id,
                conversation_id=msg.conversation_id,
                sender_id=msg.sender_id,
                sender_name=_sender_label(sender),
                sender_avatar_url=sender.avatar_url if sender else None,
                client_id=msg.client_id,
                type=msg.type,
                body=msg.body,
                reply_to_id=msg.reply_to_id,
                created_at=msg.created_at,
                expires_at=msg.expires_at,
                status=status,  # type: ignore[arg-type]
                reactions=reaction_list,
            )
        )

    next_before = items[0].id if has_more else None
    return MessagesPageOut(items=items, next_before=next_before, has_more=has_more)
