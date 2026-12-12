from pydantic import BaseModel, ConfigDict, Field

from app.schemas.common import UtcDatetime
from app.schemas.user import UserOut


class RequestOtpIn(BaseModel):
    """Single-field identifier for phone number or username login."""

    model_config = ConfigDict(json_schema_extra={"example": {"identifier": "pavitar"}})

    identifier: str = Field(..., min_length=2, max_length=64)


class RequestOtpOut(BaseModel):
    ok: bool
    identifier: str
    identifier_type: str
    otp_provider: str = "mock"
    message: str


class VerifyOtpIn(BaseModel):
    """Demo OTP verification request (seeded demo accounts use code 123456)."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"identifier": "pavitar", "code": "123456"}}
    )

    identifier: str = Field(..., min_length=2, max_length=64)
    code: str = Field(..., min_length=6, max_length=6)


class FirebaseVerifyIn(BaseModel):
    """Verified Firebase ID token issued after client SMS OTP confirmation."""

    model_config = ConfigDict(
        json_schema_extra={"example": {"id_token": "<firebase-id-token-placeholder>"}}
    )

    id_token: str = Field(..., min_length=10, max_length=8192)


class AuthSessionOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    expires_at: UtcDatetime
    is_new_user: bool
    user: UserOut
