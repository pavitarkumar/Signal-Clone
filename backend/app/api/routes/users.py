from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import RESP_401, RESP_422
from app.schemas.user import UserOut, UserProfileUpdate
from app.services.auth_service import AuthServiceError
from app.services.user_service import search_users, update_profile

router = APIRouter(tags=["users"])


@router.get(
    "/me",
    response_model=UserOut,
    summary="Get the authenticated user profile",
    responses={**RESP_401},
)
def get_me(current_user: User = Depends(get_current_user)) -> UserOut:
    """Return the authenticated user's profile."""
    return UserOut.model_validate(current_user)


@router.patch(
    "/me",
    response_model=UserOut,
    summary="Update display name, username, bio, or avatar URL",
    responses={**RESP_401, **RESP_422},
)
def patch_me(
    payload: UserProfileUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> UserOut:
    """Update the authenticated user's profile."""
    try:
        updated = update_profile(db, current_user, payload)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return UserOut.model_validate(updated)


@router.get(
    "/users/search",
    response_model=list[UserOut],
    summary="Search registered users by name, handle, or phone",
    responses={**RESP_401, **RESP_422},
)
def search_users_route(
    q: str = Query(default="", max_length=64),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[UserOut]:
    """Search users by display name, username, or phone."""
    users = search_users(db, current_user.id, q)
    return [UserOut.model_validate(u) for u in users]
