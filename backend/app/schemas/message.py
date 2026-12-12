from datetime import datetime
from typing import Literal
from pydantic import BaseModel


class ReactionSummary(BaseModel):
    emoji: str
    count: int
    user_ids: list[int]


class MessageOut(BaseModel):
    """Serialized message item returned to the chat pane."""

    id: int
    conversation_id: int
    sender_id: int
    sender_name: str
    sender_avatar_url: str | None = None
    client_id: str
    type: str
    body: str | None = None
    reply_to_id: int | None = None
    created_at: datetime
    expires_at: datetime | None = None
    status: Literal["sent", "delivered", "read"] = "sent"
    reactions: list[ReactionSummary] = []


class MessagesPageOut(BaseModel):
    """Keyset-paginated message list (items ordered oldest -> newest)."""

    items: list[MessageOut]
    next_before: int | None = None
    has_more: bool = False
