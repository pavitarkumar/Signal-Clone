from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import RESP_401, RESP_404, RESP_422
from app.schemas.contact import ContactCreateIn, ContactOut
from app.services.auth_service import AuthServiceError
from app.services.contact_service import add_or_update_contact, list_contacts

router = APIRouter(prefix="/contacts", tags=["contacts"])


@router.get(
    "",
    response_model=list[ContactOut],
    summary="List saved contacts with online status",
    responses={**RESP_401},
)
def get_contacts(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ContactOut]:
    """Return the authenticated user's contacts."""
    return list_contacts(db, current_user.id)


@router.post(
    "",
    response_model=ContactOut,
    summary="Add or update a saved contact",
    responses={**RESP_401, **RESP_404, **RESP_422},
)
def create_contact(
    payload: ContactCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ContactOut:
    """Add or update a contact for the authenticated user."""
    try:
        return add_or_update_contact(db, current_user.id, payload)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
