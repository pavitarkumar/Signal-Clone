from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import get_current_session
from app.db.session import get_db
from app.models.user import Session as UserSession
from app.schemas.auth import AuthSessionOut, RequestOtpIn, RequestOtpOut, VerifyOtpIn
from app.schemas.user import UserOut
from app.services.auth_service import (
    AuthServiceError,
    request_otp,
    revoke_session,
    verify_otp_and_create_session,
)

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/request-otp", response_model=RequestOtpOut)
def request_otp_route(payload: RequestOtpIn) -> RequestOtpOut:
    """Validate phone/username and return demo OTP instructions."""
    try:
        parsed = request_otp(payload.identifier)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return RequestOtpOut(
        ok=True,
        identifier=parsed.value,
        identifier_type=parsed.kind,
        message="Demo mode: no SMS is sent. Use code 123456.",
    )


@router.post("/verify-otp", response_model=AuthSessionOut)
def verify_otp_route(payload: VerifyOtpIn, db: Session = Depends(get_db)) -> AuthSessionOut:
    """Verify fixed OTP 123456, create/load user, and issue a Bearer session token."""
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


@router.post("/logout")
def logout_route(
    session_row: UserSession = Depends(get_current_session),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Revoke the active Bearer session token."""
    revoke_session(db, session_row)
    return {"ok": True}
