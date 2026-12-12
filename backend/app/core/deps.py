from datetime import datetime, timezone
from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.security import hash_token
from app.db.session import get_db
from app.models.user import Session as UserSession
from app.models.user import User

bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name="BearerAuth",
    bearerFormat="Opaque Bearer Token",
    description=(
        "Paste the `access_token` returned by `POST /auth/verify-otp` or `POST /auth/firebase` "
        "(without the `Bearer ` prefix). Swagger sends `Authorization: Bearer <token>` on protected calls."
    ),
)


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def get_current_session(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> UserSession:
    """Validate Bearer token and return the active Session row."""
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing or invalid authentication token",
        )

    token_hash = hash_token(credentials.credentials)
    session_row = db.scalar(
        select(UserSession).where(UserSession.token_hash == token_hash)
    )
    if not session_row or _as_utc(session_row.expires_at) <= datetime.now(timezone.utc):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Session expired or invalid",
        )
    return session_row


def get_current_user(
    session_row: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> User:
    """Return the authenticated User associated with the current session."""
    user = db.get(User, session_row.user_id)
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )
    return user
