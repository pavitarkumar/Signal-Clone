import hashlib
import secrets
from datetime import datetime, timedelta, timezone

from app.core.config import settings

FIXED_MOCK_OTP = "123456"


def generate_session_token() -> str:
    """Return a URL-safe random bearer token."""
    return secrets.token_urlsafe(32)


def hash_token(token: str) -> str:
    """Hash a bearer token with SHA-256 for storage in sessions.token_hash."""
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def session_expiry() -> datetime:
    """Compute UTC expiry timestamp for a new session."""
    return datetime.now(timezone.utc) + timedelta(hours=settings.session_ttl_hours)
