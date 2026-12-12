from datetime import datetime, timedelta, timezone
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.models import (
    Contact,
    Conversation,
    ConversationMember,
    Message,
    MessageReceipt,
    Reaction,
    User,
)

DEMO_LOGINS = [
    {"phone": "+919999900001", "username": "pavitar", "otp": "123456"},
    {"phone": "+14155550101", "username": "maya", "otp": "123456"},
]

SEED_USERS = [
    ("+919999900001", "pavitar", "Pavitar", "Building Signal Clone"),
    ("+14155550101", "maya", "Maya Johnson", "Photography & espresso"),
    ("+14155550102", "kai", "Kai Guo", "Shipping features"),
    ("+14155550103", "paige", "Paige Hall", "Design systems"),
    ("+14155550104", "michael", "Michael Lundberg", "Distributed systems"),
    ("+14155550105", "katie", "Katie Brooks", "Always traveling"),
    ("+14155550106", "ben", "Ben Carter", "Weekend hiker"),
    ("+14155550107", "matthew", "Matthew Hall", "Audio & synths"),
    ("+14155550108", "mia", "Mia Vendel", "Product & research"),
]


def _direct_key(u1: int, u2: int) -> str:
    low, high = sorted((u1, u2))
    return f"{low}:{high}"


def _create_message(
    db: Session,
    conv: Conversation,
    sender_id: int,
    member_ids: list[int],
    client_id: str,
    body: str,
    created_at: datetime,
    receipt_mode: str,
) -> Message:
    msg = Message(
        conversation_id=conv.id,
        sender_id=sender_id,
        client_id=client_id,
        type="text",
        body=body,
        created_at=created_at,
    )
    db.add(msg)
    db.flush()

    for uid in member_ids:
        if uid == sender_id:
            continue
        delivered_at = None
        read_at = None
        if receipt_mode == "delivered":
            delivered_at = created_at + timedelta(seconds=5)
        elif receipt_mode == "read":
            delivered_at = created_at + timedelta(seconds=5)
            read_at = created_at + timedelta(seconds=20)
        db.add(
            MessageReceipt(
                message_id=msg.id,
                user_id=uid,
                delivered_at=delivered_at,
                read_at=read_at,
            )
        )
    conv.updated_at = max(conv.updated_at, created_at) if conv.updated_at else created_at
    return msg


def seed_database(db: Session) -> bool:
    """Seed sample data only when the users table is empty. Returns True if seeded."""
    existing_users = db.scalar(select(func.count(User.id))) or 0
    if existing_users > 0:
        return False

    now = datetime.now(timezone.utc)
    users: list[User] = []
    for idx, (phone, username, display_name, about) in enumerate(SEED_USERS):
        u = User(
            phone=phone,
            username=username,
            display_name=display_name,
            about=about,
            last_seen_at=now - timedelta(minutes=idx * 4),
            created_at=now - timedelta(days=30),
        )
        db.add(u)
        users.append(u)
    db.flush()

    pavitar, maya, kai, paige, michael, katie, ben, matthew, mia = users

    # Bidirectional contacts for demo users
    for other in users[1:]:
        db.add(Contact(owner_id=pavitar.id, contact_id=other.id, nickname=other.display_name))
        db.add(Contact(owner_id=other.id, contact_id=pavitar.id, nickname=pavitar.display_name))

    # 7 Direct conversations (>= 6 required)
    direct_specs = [
        (pavitar, maya, 1),
        (pavitar, kai, 150),
        (pavitar, matthew, 600),
        (pavitar, mia, 1440),
        (pavitar, paige, 2000),
        (pavitar, michael, 2880),
        (maya, kai, 400),
    ]
    direct_convs: list[tuple[Conversation, User, User]] = []
    for u1, u2, age_mins in direct_specs:
        conv = Conversation(
            type="direct",
            direct_key=_direct_key(u1.id, u2.id),
            created_by=u1.id,
            updated_at=now - timedelta(minutes=age_mins),
        )
        db.add(conv)
        db.flush()
        db.add(ConversationMember(conversation_id=conv.id, user_id=u1.id, role="member", joined_at=now - timedelta(days=30)))
        db.add(ConversationMember(conversation_id=conv.id, user_id=u2.id, role="member", joined_at=now - timedelta(days=30)))
        direct_convs.append((conv, u1, u2))

    # 3 Group conversations (>= 3 required)
    group_specs = [
        ("Roommates", pavitar, [pavitar, maya, kai, paige, michael]),
        ("Family", katie, [pavitar, katie, ben, maya]),
        ("Weekend Builders", pavitar, [pavitar, kai, michael, matthew, mia]),
    ]
    group_convs: list[tuple[Conversation, list[User]]] = []
    for name, creator, members in group_specs:
        conv = Conversation(
            type="group",
            name=name,
            created_by=creator.id,
            updated_at=now - timedelta(hours=3),
        )
        db.add(conv)
        db.flush()
        for m in members:
            role = "admin" if m.id == creator.id else "member"
            db.add(ConversationMember(conversation_id=conv.id, user_id=m.id, role=role, joined_at=now - timedelta(days=30)))
        group_convs.append((conv, members))

    msg_counter = 0

    def next_cid() -> str:
        nonlocal msg_counter
        msg_counter += 1
        return f"seed-msg-{msg_counter:04d}"

    # Seed messages for direct chats (12 each = 84 messages)
    direct_lines = [
        "Hey! How is your week going?",
        "Pretty good, just wrapping up a few tasks.",
        "Did you check the latest build notes?",
        "Yes, looks super clean so far.",
        "Want to grab coffee around 4pm?",
        "4pm works great for me.",
        "Awesome, see you at the usual spot.",
        "On my way now!",
        "Just reached, grabbed a table near the window.",
        "Cool, walking in right now.",
        "Thanks for sending those design specs over.",
        "Anytime! Let me know if anything looks off.",
    ]
    for c_idx, (conv, u1, u2) in enumerate(direct_convs):
        m_ids = [u1.id, u2.id]
        base_time = now - timedelta(hours=48 - c_idx * 4)
        for idx, line in enumerate(direct_lines):
            sender = u1 if idx % 2 == 0 else u2
            ts = base_time + timedelta(minutes=idx * 12)
            # Mix read, delivered, and unread statuses
            if idx >= 10 and c_idx == 0 and sender.id == maya.id:
                mode = "delivered"  # Unread messages for Pavitar from Maya
            elif idx == 11 and c_idx in (1, 2):
                mode = "delivered" if c_idx == 1 else "sent"
            else:
                mode = "read"
            _create_message(db, conv, sender.id, m_ids, next_cid(), line, ts, mode)

    # Seed Roommates group (16 messages -> total 100)
    roommates_conv, roommates_members = group_convs[0]
    rm_ids = [u.id for u in roommates_members]
    roommates_script = [
        (maya, "Anyone home tonight?", "read"),
        (kai, "I will be back around 7.", "read"),
        (pavitar, "Let's grab dinner together this week. Does Thursday work for everyone?", "read"),
        (kai, "Yes! We haven't been out in forever", "read"),
        (pavitar, "What sounds good?", "read"),
        (paige, "Italian?", "read"),
        (pavitar, "I know a great place on 21st and Johnson.", "read"),
        (michael, "Perfect", "read"),
        (maya, "Should I book a table for 5?", "read"),
        (pavitar, "Yes please, 7:30pm works well.", "read"),
        (paige, "Count me in!", "read"),
        (kai, "Same here, excited.", "read"),
        (michael, "Wait, do they have good vegetarian options?", "read"),
        (maya, "Plenty — pasta, wood-fired pizza, and salads.", "delivered"),
        (kai, "How's 7pm? I can drive", "delivered"),
        (paige, "7pm works for me too!", "sent"),
    ]
    for idx, (sender, text, mode) in enumerate(roommates_script):
        ts = now - timedelta(minutes=45 - idx * 2)
        msg = _create_message(db, roommates_conv, sender.id, rm_ids, next_cid(), text, ts, mode)
        if idx == 2:
            db.add(Reaction(message_id=msg.id, user_id=kai.id, emoji="👍"))
            db.add(Reaction(message_id=msg.id, user_id=paige.id, emoji="👍"))
            db.add(Reaction(message_id=msg.id, user_id=maya.id, emoji="🙌"))

    # Seed Family & Weekend Builders groups (14 each -> 128 messages total)
    family_conv, family_members = group_convs[1]
    fam_ids = [u.id for u in family_members]
    family_lines = [
        (katie, "Hey everyone, checking in for Friday dinner!", "read"),
        (ben, "Landing at 6:15pm if traffic is kind.", "read"),
        (maya, "We can wait until 7:30pm to eat.", "read"),
        (pavitar, "Sounds like a plan.", "read"),
        (katie, "Ben is flying in pretty late Friday, so dessert is on me.", "delivered"),
        (ben, "Appreciate it!", "delivered"),
        (maya, "Bringing homemade tiramisu.", "delivered"),
        (katie, "That works for us, Ben is flying in pretty late Friday...", "delivered"),
        (pavitar, "Awesome, see you all on Friday!", "read"),
        (ben, "Boarding soon, talk tonight.", "sent"),
        (katie, "Safe flight!", "delivered"),
        (maya, "Text when you land!", "delivered"),
        (katie, "I'll pick him up from arrivals.", "delivered"),
        (ben, "Thanks Katie!", "sent"),
    ]
    for idx, (sender, text, mode) in enumerate(family_lines):
        ts = now - timedelta(minutes=120 - idx * 7)
        _create_message(db, family_conv, sender.id, fam_ids, next_cid(), text, ts, mode)

    builders_conv, builders_members = group_convs[2]
    bld_ids = [u.id for u in builders_members]
    for idx in range(14):
        sender = builders_members[idx % len(builders_members)]
        ts = now - timedelta(hours=10, minutes=idx * 15)
        mode = "read" if idx < 11 else "delivered"
        _create_message(
            db,
            builders_conv,
            sender.id,
            bld_ids,
            next_cid(),
            f"Sprint update #{idx + 1}: API & WebSocket contracts synced.",
            ts,
            mode,
        )

    db.commit()
    return True


def main() -> None:
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db:
        created = seed_database(db)
        user_count = db.scalar(select(func.count(User.id))) or 0
        conv_count = db.scalar(select(func.count(Conversation.id))) or 0
        msg_count = db.scalar(select(func.count(Message.id))) or 0
    status_label = "Seeded initial data" if created else "Database already populated (skipped)"
    print(f"{status_label}: users={user_count}, conversations={conv_count}, messages={msg_count}")


if __name__ == "__main__":
    main()
