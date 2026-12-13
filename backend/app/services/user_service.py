import re
from sqlalchemy import func, or_, select
from sqlalchemy.orm import Session

from app.models.user import User
from app.schemas.user import UserProfileUpdate
from app.services.auth_service import AuthServiceError

USERNAME_RE = re.compile(r"^[a-zA-Z0-9_.]{3,32}$")


def search_users(
    db: Session, current_user_id: int, query: str = "", limit: int = 25
) -> list[User]:
    """Search registered users by display name, username, or phone (excluding self)."""
    q = query.strip()
    stmt = select(User).where(User.id != current_user_id)
    if q:
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                User.display_name.ilike(like),
                User.username.ilike(like),
                User.phone.ilike(like),
            )
        )
    stmt = stmt.order_by(User.display_name.asc(), User.id.asc()).limit(max(1, min(limit, 50)))
    return list(db.scalars(stmt).all())


def update_profile(db: Session, user: User, payload: UserProfileUpdate) -> User:
    """Update authenticated user's profile fields with validation."""
    if payload.display_name is not None:
        name = payload.display_name.strip()
        if not name or len(name) > 120:
            raise AuthServiceError("Display name must be between 1 and 120 characters", 422)
        user.display_name = name

    if payload.username is not None:
        raw_handle = payload.username.strip().lstrip("@")
        if raw_handle == "":
            user.username = None
        else:
            if not USERNAME_RE.match(raw_handle):
                raise AuthServiceError(
                    "Username must be 3-32 characters (letters, numbers, _ or .)", 422
                )
            lowered = raw_handle.lower()
            existing = db.scalar(
                select(User).where(func.lower(User.username) == lowered, User.id != user.id)
            )
            if existing:
                raise AuthServiceError("Username is already taken", 409)
            user.username = lowered

    if payload.about is not None:
        about_clean = payload.about.strip()
        if len(about_clean) > 255:
            raise AuthServiceError("About text cannot exceed 255 characters", 422)
        user.about = about_clean or None

    if payload.avatar_url is not None:
        avatar_clean = payload.avatar_url.strip()
        if avatar_clean:
            if len(avatar_clean) > 512 or any(ch.isspace() for ch in avatar_clean):
                raise AuthServiceError("Invalid avatar URL", 422)
            if not (
                avatar_clean.startswith("/uploads/")
                or avatar_clean.startswith("https://")
                or avatar_clean.startswith("http://")
            ):
                raise AuthServiceError("Avatar URL must use /uploads/ or http(s)://", 422)
        user.avatar_url = avatar_clean or None

    db.commit()
    db.refresh(user)
    return user
