import re
from dataclasses import dataclass
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.firebase import verify_firebase_id_token
from app.core.security import FIXED_MOCK_OTP, generate_session_token, hash_token, session_expiry
from app.db.base import utcnow
from app.models.user import Session as UserSession
from app.models.user import User

PHONE_RE = re.compile(r"^\+?\d{7,15}$")
INDIAN_E164_RE = re.compile(r"^\+91\d{10}$")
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


def is_firebase_mode() -> bool:
    return settings.otp_provider.strip().lower() == "firebase"


def normalize_indian_phone(raw: str) -> str:
    """Normalize an Indian mobile number to +91XXXXXXXXXX or raise 422."""
    compact = re.sub(r"[\s\-()]", "", raw.strip())
    if INDIAN_E164_RE.match(compact):
        return compact
    if re.fullmatch(r"\+910\d{10}", compact):
        return f"+91{compact[4:]}"
    if re.fullmatch(r"00910?\d{10}", compact):
        return f"+91{compact[-10:]}"
    if re.fullmatch(r"910?\d{10}", compact):
        return f"+91{compact[-10:]}"
    if re.fullmatch(r"0\d{10}", compact):
        return f"+91{compact[1:]}"
    if re.fullmatch(r"\d{10}", compact):
        return f"+91{compact}"
    raise AuthServiceError("Only Indian phone numbers (+91) are supported", 422)


def normalize_phone_number(raw: str) -> str:
    """Normalize phone formats (spaces, dashes, leading 0, +91/00 prefixes) canonically."""
    compact = re.sub(r"[\s\-()]", "", raw.strip())
    try:
        return normalize_indian_phone(compact)
    except AuthServiceError:
        pass
    if compact.startswith("00"):
        compact = f"+{compact[2:]}"
    return compact if compact.startswith("+") else f"+{compact}"


def parse_identifier(raw: str) -> ParsedIdentifier:
    """Classify and normalize a phone number or username from a single input."""
    trimmed = raw.strip()
    if not trimmed:
        raise AuthServiceError("Enter a phone number or username", 422)

    compact_phone = re.sub(r"[\s\-()]", "", trimmed)
    if PHONE_RE.match(compact_phone):
        return ParsedIdentifier(kind="phone", value=normalize_phone_number(compact_phone))

    handle = trimmed[1:] if trimmed.startswith("@") else trimmed
    if USERNAME_RE.match(handle):
        return ParsedIdentifier(kind="username", value=handle.lower())

    raise AuthServiceError(
        "Enter a valid phone number (7-15 digits) or username (3-32 letters, numbers, _ or .)",
        422,
    )


def _find_user_by_phone(db: Session, phone: str) -> User | None:
    canonical = normalize_phone_number(phone)
    candidates = {phone, canonical, canonical.lstrip("+")}
    if canonical.startswith("+91") and len(canonical) == 13:
        local10 = canonical[3:]
        candidates.update(
            {
                local10,
                f"+{local10}",
                f"0{local10}",
                f"+0{local10}",
                f"91{local10}",
                f"910{local10}",
                f"+910{local10}",
                f"0091{local10}",
            }
        )
    return db.scalar(
        select(User).where(or_(*[User.phone == c for c in candidates])).order_by(User.id.asc())
    )


def _find_user_by_identifier(db: Session, parsed: ParsedIdentifier) -> User | None:
    if parsed.kind == "phone":
        return _find_user_by_phone(db, parsed.value)
    return db.scalar(select(User).where(func.lower(User.username) == parsed.value))


def _issue_session(db: Session, user: User, is_new_user: bool) -> tuple[str, UserSession, User, bool]:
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


def request_otp(identifier: str) -> ParsedIdentifier:
    """Validate identifier; enforce Indian phone numbers in firebase mode."""
    parsed = parse_identifier(identifier)
    if parsed.kind == "phone" and is_firebase_mode():
        return ParsedIdentifier(kind="phone", value=normalize_indian_phone(parsed.value))
    return parsed


def verify_otp_and_create_session(
    db: Session, identifier: str, code: str
) -> tuple[str, UserSession, User, bool]:
    """Verify mock OTP 123456 (rejected for phone logins when OTP_PROVIDER=firebase)."""
    parsed = parse_identifier(identifier)
    if parsed.kind == "phone" and is_firebase_mode():
        raise AuthServiceError("Phone login requires Firebase OTP verification", 401)

    if code.strip() != FIXED_MOCK_OTP:
        raise AuthServiceError("Invalid verification code. Demo code is 123456.", 401)

    user = _find_user_by_identifier(db, parsed)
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

    return _issue_session(db, user, is_new_user)


def verify_firebase_and_create_session(
    db: Session, id_token: str
) -> tuple[str, UserSession, User, bool]:
    """Verify Firebase ID token, trust only token phone_number claim, and issue our session."""
    if not is_firebase_mode():
        raise AuthServiceError("Firebase OTP is not enabled on this server", 400)

    try:
        claims = verify_firebase_id_token(id_token, settings.firebase_project_id)
    except Exception as exc:
        raise AuthServiceError(f"Invalid or expired Firebase verification: {exc}", 401) from exc

    verified_phone = normalize_indian_phone(str(claims["phone_number"]))
    user = _find_user_by_phone(db, verified_phone)
    now = utcnow()

    if user is None:
        is_new_user = True
        user = User(
            phone=verified_phone,
            username=None,
            display_name="",
            last_seen_at=now,
            created_at=now,
        )
        db.add(user)
        db.flush()
    else:
        user.last_seen_at = now
        is_new_user = not bool(user.display_name and user.display_name.strip())

    return _issue_session(db, user, is_new_user)


def revoke_session(db: Session, session_row: UserSession) -> None:
    """Invalidate the current session so its token can no longer be used."""
    db.delete(session_row)
    db.commit()
