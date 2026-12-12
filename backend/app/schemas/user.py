from pydantic import BaseModel, ConfigDict

from app.schemas.common import UtcDatetime


class UserOut(BaseModel):
    """Public/self representation of a user."""

    model_config = ConfigDict(from_attributes=True)

    id: int
    phone: str | None = None
    username: str | None = None
    display_name: str
    avatar_url: str | None = None
    about: str | None = None
    last_seen_at: UtcDatetime | None = None
    created_at: UtcDatetime


class UserProfileUpdate(BaseModel):
    """Fields allowed when updating own profile via PATCH /me."""

    display_name: str | None = None
    username: str | None = None
    about: str | None = None
    avatar_url: str | None = None
