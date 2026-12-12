from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.base import utcnow
from app.models import Contact, User
from app.realtime.manager import manager
from app.schemas.contact import ContactCreateIn, ContactOut
from app.services.auth_service import AuthServiceError, _find_user_by_identifier, parse_identifier
from app.services.conversation_service import user_label


def _to_contact_out(contact: Contact, user: User) -> ContactOut:
    return ContactOut(
        user_id=user.id,
        display_name=user_label(user),
        nickname=contact.nickname,
        username=user.username,
        phone=user.phone,
        avatar_url=user.avatar_url,
        about=user.about,
        is_online=manager.is_online(user.id),
        last_seen_at=user.last_seen_at,
        created_at=contact.created_at,
    )


def list_contacts(db: Session, owner_id: int) -> list[ContactOut]:
    """List saved contacts for owner_id ordered by nickname/display_name."""
    rows = db.execute(
        select(Contact, User)
        .join(User, User.id == Contact.contact_id)
        .where(Contact.owner_id == owner_id)
        .order_by(User.display_name.asc(), User.id.asc())
    ).all()
    return [_to_contact_out(c, u) for c, u in rows]


def add_or_update_contact(
    db: Session, owner_id: int, payload: ContactCreateIn
) -> ContactOut:
    """Save a contact by user_id or phone/username identifier."""
    target: User | None = None
    if payload.user_id is not None:
        target = db.get(User, payload.user_id)
    elif payload.identifier and payload.identifier.strip():
        parsed = parse_identifier(payload.identifier)
        target = _find_user_by_identifier(db, parsed)
    else:
        raise AuthServiceError("Provide user_id or phone/username", 422)

    if target is None:
        raise AuthServiceError("User not found", 404)
    if target.id == owner_id:
        raise AuthServiceError("Cannot add yourself as a contact", 400)

    clean_nickname = payload.nickname.strip() if payload.nickname else None
    existing = db.scalar(
        select(Contact).where(
            Contact.owner_id == owner_id,
            Contact.contact_id == target.id,
        )
    )
    if existing:
        if payload.nickname is not None:
            existing.nickname = clean_nickname or None
            db.commit()
            db.refresh(existing)
        return _to_contact_out(existing, target)

    contact = Contact(
        owner_id=owner_id,
        contact_id=target.id,
        nickname=clean_nickname or user_label(target),
        created_at=utcnow(),
    )
    db.add(contact)
    db.commit()
    db.refresh(contact)
    return _to_contact_out(contact, target)
