from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UtcDatetime


class CallLinkCreateIn(BaseModel):
    model_config = ConfigDict(
        json_schema_extra={"example": {"name": "Weekend Catchup", "call_type": "video"}}
    )

    name: str | None = Field(default=None, max_length=80)
    call_type: Literal["audio", "video"] = "video"


class CallLinkParticipantOut(BaseModel):
    user_id: int
    display_name: str
    avatar_url: str | None = None
    is_creator: bool = False


class CallLinkCreatedOut(BaseModel):
    id: int
    name: str | None = None
    call_type: Literal["audio", "video"]
    token: str
    share_path: str
    created_at: UtcDatetime
    expires_at: UtcDatetime
    participant_count: int
    max_participants: int


class CallLinkItemOut(BaseModel):
    id: int
    name: str | None = None
    call_type: Literal["audio", "video"]
    created_at: UtcDatetime
    expires_at: UtcDatetime
    participant_count: int
    max_participants: int
    participants: list[CallLinkParticipantOut] = Field(default_factory=list)


class CallLinkResolveOut(BaseModel):
    link_id: int
    name: str | None = None
    call_type: Literal["audio", "video"]
    is_creator: bool
    expires_at: UtcDatetime
    participant_count: int
    max_participants: int
    is_full: bool
    already_joined: bool
