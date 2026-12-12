from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UtcDatetime


class ContactCreateIn(BaseModel):
    """Add a contact by user_id or phone/username identifier."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {"identifier": "maya", "nickname": "Maya Demo"}
        }
    )

    user_id: int | None = None
    identifier: str | None = Field(default=None, max_length=64)
    nickname: str | None = Field(default=None, max_length=120)


class ContactOut(BaseModel):
    user_id: int
    display_name: str
    nickname: str | None = None
    username: str | None = None
    phone: str | None = None
    avatar_url: str | None = None
    about: str | None = None
    is_online: bool = False
    last_seen_at: UtcDatetime | None = None
    created_at: UtcDatetime
