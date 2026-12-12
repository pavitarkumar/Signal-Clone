from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UtcDatetime


class DirectConversationIn(BaseModel):
    """Request body to start or open a 1:1 conversation."""

    model_config = ConfigDict(json_schema_extra={"example": {"user_id": 2}})

    user_id: int


class CreateGroupIn(BaseModel):
    """Request body to create a group conversation."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"name": "Weekend Study Group", "member_ids": [2, 3]}}
    )

    name: str = Field(..., min_length=1, max_length=160)
    member_ids: list[int] = Field(default_factory=list)


class AddMembersIn(BaseModel):
    """Request body to add one or more users to a group."""

    model_config = ConfigDict(json_schema_extra={"example": {"user_ids": [4]}})

    user_ids: list[int] = Field(..., min_length=1)


class UpdateDisappearingIn(BaseModel):
    """Request body to set or disable disappearing messages timer."""

    model_config = ConfigDict(json_schema_extra={"example": {"seconds": 300}})

    seconds: int | None = None


class GroupMemberOut(BaseModel):
    """Member entry returned for a group conversation."""

    user_id: int
    display_name: str
    username: str | None = None
    phone: str | None = None
    avatar_url: str | None = None
    role: Literal["admin", "member"]
    is_online: bool = False
    joined_at: UtcDatetime


class LastMessagePreview(BaseModel):
    id: int
    sender_id: int
    sender_name: str
    type: str
    body: str | None = None
    created_at: UtcDatetime
    status: Literal["sent", "delivered", "read"] | None = None


class ConversationListItem(BaseModel):
    """Single row in the sidebar conversation list."""

    id: int
    type: Literal["direct", "group"]
    title: str
    avatar_url: str | None = None
    peer_user_id: int | None = None
    is_online: bool = False
    last_seen_at: UtcDatetime | None = None
    unread_count: int = 0
    is_member: bool = True
    my_role: Literal["admin", "member"] | None = None
    member_count: int = 2
    disappearing_seconds: int | None = None
    updated_at: UtcDatetime
    last_message: LastMessagePreview | None = None
