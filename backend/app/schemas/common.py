from datetime import datetime, timezone
from typing import Annotated, Any, Literal
from pydantic import AfterValidator, BaseModel, ConfigDict


def ensure_utc(dt: datetime) -> datetime:
    """Attach UTC timezone to naive SQLite datetimes so JSON outputs include an explicit offset."""
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


UtcDatetime = Annotated[datetime, AfterValidator(ensure_utc)]


class ErrorOut(BaseModel):
    """Standard JSON error payload raised by API handlers."""

    model_config = ConfigDict(json_schema_extra={"example": {"detail": "Session expired or invalid"}})

    detail: str


class ValidationErrorOut(BaseModel):
    """Schema or domain validation error payload (HTTP 422)."""

    detail: str | list[dict[str, Any]]


class HealthOut(BaseModel):
    """Health check response."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {"status": "ok", "db": "connected", "service": "Signal Clone API"}
        }
    )

    status: str
    db: str
    service: str


class OkOut(BaseModel):
    """Simple confirmation payload."""

    model_config = ConfigDict(json_schema_extra={"example": {"ok": True}})

    ok: bool = True


class AvatarUploadOut(BaseModel):
    """Public avatar image upload metadata."""

    file_name: str
    mime_type: str
    size: int
    url: str


class AttachmentUploadOut(BaseModel):
    """Private attachment staging metadata owned by the uploader."""

    upload_key: str
    file_name: str
    mime_type: str
    size: int
    kind: Literal["image", "file"]
    url: str


class IceServerEntryOut(BaseModel):
    """Single STUN or TURN ICE server entry."""

    urls: list[str]
    username: str | None = None
    credential: str | None = None


class IceServersOut(BaseModel):
    """ICE configuration returned to authenticated callers."""

    model_config = ConfigDict(
        json_schema_extra={
            "example": {
                "ice_servers": [{"urls": ["stun:stun.l.google.com:19302"]}],
                "has_turn": False,
            }
        }
    )

    ice_servers: list[IceServerEntryOut]
    has_turn: bool


class GroupCallParticipantOut(BaseModel):
    """Participant metadata for an active group call."""

    user_id: int
    display_name: str
    username: str | None = None
    avatar_url: str | None = None
    muted: bool
    camera_off: bool
    joined_seq: int


class GroupCallStateOut(BaseModel):
    """Active group call room summary."""

    active: bool
    call_id: str | None = None
    conversation_id: int
    call_type: Literal["audio", "video"]
    started_by: int
    started_by_name: str
    participant_count: int
    max_participants: int
    is_full: bool
    participants: list[GroupCallParticipantOut] = []


class ActiveGroupCallsOut(BaseModel):
    """Active group calls across groups the authenticated user belongs to."""

    active_calls: list[GroupCallStateOut]


RESP_401: dict[int | str, dict[str, Any]] = {
    401: {"model": ErrorOut, "description": "Missing, invalid, or expired Bearer token"},
}
RESP_403: dict[int | str, dict[str, Any]] = {
    403: {"model": ErrorOut, "description": "Forbidden: missing membership or admin permission"},
}
RESP_404: dict[int | str, dict[str, Any]] = {
    404: {"model": ErrorOut, "description": "Requested resource was not found"},
}
RESP_422: dict[int | str, dict[str, Any]] = {
    422: {"model": ValidationErrorOut, "description": "Validation error or invalid input format"},
}
