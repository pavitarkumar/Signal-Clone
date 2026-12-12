from pydantic import BaseModel, Field

from app.schemas.common import UtcDatetime
from app.schemas.user import UserOut


class RequestOtpIn(BaseModel):
    """Single-field identifier for phone number or username login."""

    identifier: str = Field(..., min_length=2, max_length=64)


class RequestOtpOut(BaseModel):
    ok: bool
    identifier: str
    identifier_type: str
    message: str


class VerifyOtpIn(BaseModel):
    identifier: str = Field(..., min_length=2, max_length=64)
    code: str = Field(..., min_length=6, max_length=6)


class AuthSessionOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: UtcDatetime
    is_new_user: bool
    user: UserOut
