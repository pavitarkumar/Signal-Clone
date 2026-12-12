from datetime import datetime
from typing import Literal
from pydantic import BaseModel


class DirectConversationIn(BaseModel):
    """Request body to start or open a 1:1 conversation."""

    user_id: int


class LastMessagePreview(BaseModel):
    id: int
    sender_id: int
    sender_name: str
    type: str
    body: str | None = None
    created_at: datetime
    status: Literal["sent", "delivered", "read"] | None = None


class ConversationListItem(BaseModel):
    """Single row in the sidebar conversation list."""

    id: int
    type: Literal["direct", "group"]
    title: str
    avatar_url: str | None = None
    peer_user_id: int | None = None
    is_online: bool = False
    last_seen_at: datetime | None = None
    unread_count: int = 0
    updated_at: datetime
    last_message: LastMessagePreview | None = None
