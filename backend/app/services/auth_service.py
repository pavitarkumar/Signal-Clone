import re
from dataclasses import dataclass
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.security import FIXED_MOCK_OTP, generate_session_token, hash_token, session_expiry
from app.db.base import utcnow
from app.models.user import Session as UserSession
from app.models.user import User

PHONE_RE = re.compile(r"^\+?\d{7,15}$")
USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.]{3,32}$")


class AuthServiceError(Exception):
    """Domain error mapped to HTTP status codes in routes."""

    def __init__(self, detail: str, status_code: int = 400) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


@dataclass
class ParsedIdentifier:
    kind: str  # "phone" or "username"
    value: str


def parse_identifier(raw: str) -> ParsedIdentifier:
    """Classify and normalize a phone number or username from a single input."""
    trimmed = raw.strip()
    if not trimmed:
        raise AuthServiceError("Enter a phone number or username", 422)

    compact_phone = re.sub(r"[\s\-()]", "", trimmed)
    if PHONE_RE.match(compact_phone):
        return ParsedIdentifier(kind="phone", value=compact_phone)

    handle = trimmed[1:] if trimmed.startswith("@") else trimmed
    if USERNAME_RE.match(handle):
        return ParsedIdentifier(kind="username", value=handle.lower())

    raise AuthServiceError(
        "Enter a valid phone number (7-15 digits) or username (3-32 letters, numbers, _ or .)",
        422,
    )


def _find_user_by_identifier(db: Session, parsed: ParsedIdentifier) -> User | None:
    if parsed.kind == "phone":
        candidates = [parsed.value]
        if not parsed.value.startswith("+"):
            candidates.append(f"+{parsed.value}")
        else:
            candidates.append(parsed.value.lstrip("+"))
        return db.scalar(select(User).where(or_(*[User.phone == c for c in candidates])))

    return db.scalar(select(User).where(func.lower(User.username) == parsed.value))


def request_otp(identifier: str) -> ParsedIdentifier:
    """Validate identifier for mock OTP flow (no SMS or email sent)."""
    return parse_identifier(identifier)


def verify_otp_and_create_session(
    db: Session, identifier: str, code: str
) -> tuple[str, UserSession, User, bool]:
    """Verify mock OTP 123456, upsert user if new, and issue hashed session token."""
    parsed = parse_identifier(identifier)
    if code.strip() != FIXED_MOCK_OTP:
        raise AuthServiceError("Invalid verification code. Demo code is 123456.", 401)

    user = _find_user_by_identifier(db, parsed)
    is_new_user = False
    now = utcnow()

    if user is None:
        is_new_user = True
        phone_val = parsed.value if parsed.kind == "phone" else None
        if phone_val and not phone_val.startswith("+"):
            phone_val = f"+{phone_val}"
        user = User(
            phone=phone_val,
            username=parsed.value if parsed.kind == "username" else None,
            display_name="",
            last_seen_at=now,
            created_at=now,
        )
        db.add(user)
        db.flush()
    else:
        user.last_seen_at = now
        is_new_user = not bool(user.display_name and user.display_name.strip())

    raw_token = generate_session_token()
    session_row = UserSession(
        user_id=user.id,
        token_hash=hash_token(raw_token),
        expires_at=session_expiry(),
    )
    db.add(session_row)
    db.commit()
    db.refresh(user)
    db.refresh(session_row)
    return raw_token, session_row, user, is_new_user


def revoke_session(db: Session, session_row: UserSession) -> None:
    """Invalidate the current session so its token can no longer be used."""
    db.delete(session_row)
    db.commit()
