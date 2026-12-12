from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
import secrets
import threading
from fastapi import status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_token
from app.db.base import utcnow
from app.models.call_link import CallLink

CALL_LINK_TTL_HOURS = 24
MAX_LINK_CALL_PARTICIPANTS = 5


class CallLinkServiceError(Exception):
    """Domain error mapped cleanly to HTTP responses or WS errors."""

    def __init__(self, detail: str, status_code: int = 400, code: str = "call_link_error") -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code
        self.code = code


class SlidingWindowRateLimiter:
    """In-memory per-user sliding window limiter for link creation and joins."""

    def __init__(self) -> None:
        self._buckets: dict[tuple[str, int], deque[float]] = defaultdict(deque)
        self._lock = threading.Lock()

    def check_and_record(
        self, action: str, user_id: int, max_requests: int, window_seconds: int, now_ts: float
    ) -> bool:
        key = (action, user_id)
        cutoff = now_ts - window_seconds
        with self._lock:
            q = self._buckets[key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= max_requests:
                return False
            q.append(now_ts)
            return True

    def clear(self) -> None:
        with self._lock:
            self._buckets.clear()


call_link_rate_limiter = SlidingWindowRateLimiter()


def as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def generate_call_link_token() -> str:
    """Generate a high-entropy URL-safe random token (~43 chars)."""
    return secrets.token_urlsafe(32)


def enforce_rate_limit(
    action: str,
    user_id: int,
    max_requests: int,
    window_seconds: int,
) -> None:
    """Raise 429 CallLinkServiceError if user exceeds the rate limit."""
    now_ts = datetime.now(timezone.utc).timestamp()
    allowed = call_link_rate_limiter.check_and_record(
        action=action,
        user_id=user_id,
        max_requests=max_requests,
        window_seconds=window_seconds,
        now_ts=now_ts,
    )
    if not allowed:
        raise CallLinkServiceError(
            "Too many requests. Please wait a minute and try again.",
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            code="rate_limited",
        )


def create_call_link(
    db: Session,
    creator_id: int,
    name: str | None = None,
    call_type: str = "video",
) -> tuple[CallLink, str]:
    """Create a 24h call link storing only its SHA-256 hash; returns (row, raw_token)."""
    enforce_rate_limit("create", creator_id, max_requests=10, window_seconds=60)

    clean_name = name.strip() if name else None
    if clean_name == "":
        clean_name = None
    if clean_name and len(clean_name) > 80:
        clean_name = clean_name[:80]

    normalized_type = "audio" if call_type == "audio" else "video"
    raw_token = generate_call_link_token()
    token_hash = hash_token(raw_token)
    created_at = utcnow()
    expires_at = created_at + timedelta(hours=CALL_LINK_TTL_HOURS)

    row = CallLink(
        creator_id=creator_id,
        token_hash=token_hash,
        name=clean_name,
        call_type=normalized_type,
        created_at=created_at,
        expires_at=expires_at,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row, raw_token


def list_creator_call_links(db: Session, creator_id: int) -> list[CallLink]:
    """Return all active (non-revoked, non-expired) links created by this user."""
    now = utcnow()
    rows = list(
        db.scalars(
            select(CallLink)
            .where(
                CallLink.creator_id == creator_id,
                CallLink.revoked_at.is_(None),
            )
            .order_by(CallLink.created_at.desc(), CallLink.id.desc())
        ).all()
    )
    return [row for row in rows if as_utc(row.expires_at) > now]


def resolve_active_call_link(db: Session, raw_token: str) -> CallLink:
    """Validate raw token hash, revocation status, and 24h expiry."""
    clean = (raw_token or "").strip()
    if len(clean) < 16 or len(clean) > 256:
        raise CallLinkServiceError(
            "This call link is invalid.",
            status_code=status.HTTP_404_NOT_FOUND,
            code="invalid_link",
        )

    token_digest = hash_token(clean)
    row = db.scalar(select(CallLink).where(CallLink.token_hash == token_digest))
    if not row:
        raise CallLinkServiceError(
            "This call link was not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            code="invalid_link",
        )
    if row.revoked_at is not None:
        raise CallLinkServiceError(
            "This call link has been deleted.",
            status_code=status.HTTP_410_GONE,
            code="deleted",
        )
    if as_utc(row.expires_at) <= utcnow():
        raise CallLinkServiceError(
            "This call link has expired.",
            status_code=status.HTTP_410_GONE,
            code="expired",
        )
    return row


def is_call_link_still_active(db: Session, link_id: int) -> tuple[bool, str]:
    """Fast server check executed on every signaling event for a link call."""
    row = db.get(CallLink, link_id)
    if not row or row.revoked_at is not None:
        return False, "link_deleted"
    if as_utc(row.expires_at) <= utcnow():
        return False, "link_expired"
    return True, "ok"


def revoke_call_link(db: Session, link_id: int, actor_id: int) -> CallLink:
    """Creator-only deletion (revocation) of a call link."""
    row = db.get(CallLink, link_id)
    if not row or row.revoked_at is not None:
        raise CallLinkServiceError(
            "Call link not found.",
            status_code=status.HTTP_404_NOT_FOUND,
            code="invalid_link",
        )
    if row.creator_id != actor_id:
        raise CallLinkServiceError(
            "Only the link creator can delete this call link.",
            status_code=status.HTTP_403_FORBIDDEN,
            code="forbidden",
        )
    row.revoked_at = utcnow()
    db.add(row)
    db.commit()
    db.refresh(row)
    return row
