from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import get_current_session
from app.db.session import get_db
from app.models.user import Session as UserSession
from app.schemas.auth import (
    AuthSessionOut,
    FirebaseVerifyIn,
    RequestOtpIn,
    RequestOtpOut,
    VerifyOtpIn,
)
from app.schemas.common import OkOut, RESP_401, RESP_422
from app.schemas.user import UserOut
from app.services.auth_service import (
    AuthServiceError,
    is_firebase_mode,
    request_otp,
    revoke_session,
    verify_firebase_and_create_session,
    verify_otp_and_create_session,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post(
    "/request-otp",
    response_model=RequestOtpOut,
    summary="Request OTP flow for a phone number or username",
    responses={**RESP_422},
)
def request_otp_route(payload: RequestOtpIn) -> RequestOtpOut:
    """Validate phone/username and indicate active OTP flow."""
    try:
        parsed = request_otp(payload.identifier)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    provider = "firebase" if (parsed.kind == "phone" and is_firebase_mode()) else "mock"
    msg = (
        "Send SMS verification code via Firebase."
        if provider == "firebase"
        else "Demo mode: no SMS is sent. Use code 123456."
    )
    return RequestOtpOut(
        ok=True,
        identifier=parsed.value,
        identifier_type=parsed.kind,
        otp_provider=provider,
        message=msg,
    )


@router.post(
    "/verify-otp",
    response_model=AuthSessionOut,
    summary="Verify demo OTP and issue Bearer session token",
    responses={**RESP_401, **RESP_422},
)
def verify_otp_route(payload: VerifyOtpIn, db: Session = Depends(get_db)) -> AuthSessionOut:
    """Verify mock OTP 123456 (username login or mock mode)."""
    try:
        raw_token, session_row, user, is_new_user = verify_otp_and_create_session(
            db, payload.identifier, payload.code
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return AuthSessionOut(
        access_token=raw_token,
        expires_at=session_row.expires_at,
        is_new_user=is_new_user,
        user=UserOut.model_validate(user),
    )


@router.post(
    "/firebase",
    response_model=AuthSessionOut,
    summary="Verify Firebase Phone Auth ID token and issue Bearer session",
    responses={**RESP_401, **RESP_422},
)
def verify_firebase_route(
    payload: FirebaseVerifyIn, db: Session = Depends(get_db)
) -> AuthSessionOut:
    """Verify Firebase ID token and issue a Signal Clone Bearer session."""
    try:
        raw_token, session_row, user, is_new_user = verify_firebase_and_create_session(
            db, payload.id_token
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return AuthSessionOut(
        access_token=raw_token,
        expires_at=session_row.expires_at,
        is_new_user=is_new_user,
        user=UserOut.model_validate(user),
    )


@router.post(
    "/logout",
    response_model=OkOut,
    summary="Revoke the active Bearer session token",
    responses={**RESP_401},
)
def logout_route(
    session_row: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> OkOut:
    """Revoke the active Bearer session token."""
    revoke_session(db, session_row)
    return OkOut(ok=True)
