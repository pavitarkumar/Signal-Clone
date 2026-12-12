from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UtcDatetime


class AttachmentIn(BaseModel):
    """Reference to an already-uploaded private file owned by the sender."""

    upload_key: str = Field(..., min_length=10, max_length=120)
    file_name: str = Field(..., min_length=1, max_length=200)


class AttachmentOut(BaseModel):
    """Serialized attachment metadata attached to a chat message."""

    id: int
    file_name: str
    mime_type: str
    size: int
    url: str


class CreateMessageIn(BaseModel):
    """Payload to send a message with client-side idempotency key."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "client_id": "demo-client-id-001",
                "type": "text",
                "body": "Hello from Swagger demo!",
                "reply_to_id": None,
            }
        }
    )

    client_id: str = Field(..., min_length=1, max_length=64)
    type: str = Field(default="text", min_length=1, max_length=24)
    body: str = Field(default="", max_length=4000)
    reply_to_id: int | None = None
    attachment: AttachmentIn | None = None


class ReplyPreviewOut(BaseModel):
    """Compact quoted preview of a replied-to message."""

    id: int
    sender_id: int
    sender_name: str
    type: str
    body: str | None = None


class ReactionSummary(BaseModel):
    emoji: str
    count: int
    user_ids: list[int]


class ReactionPutIn(BaseModel):
    """Payload to add or switch a reaction emoji on a message."""

    model_config = ConfigDict(json_schema_extra={"example": {"emoji": "👍"}})

    emoji: str = Field(..., min_length=1, max_length=16)


class ReactionUpdatedOut(BaseModel):
    """Aggregated reactions state broadcast over WebSocket and returned on update."""

    conversation_id: int
    message_id: int
    reactions: list[ReactionSummary] = []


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
    reply_to: ReplyPreviewOut | None = None
    created_at: UtcDatetime
    expires_at: UtcDatetime | None = None
    status: Literal["sent", "delivered", "read"] = "sent"
    reactions: list[ReactionSummary] = []
    attachments: list[AttachmentOut] = []


class MessagesPageOut(BaseModel):
    """Keyset-paginated message list (items ordered oldest -> newest)."""

    items: list[MessageOut]
    next_before: int | None = None
    has_more: bool = False
