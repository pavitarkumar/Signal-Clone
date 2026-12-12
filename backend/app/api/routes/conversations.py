from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.conversation import ConversationListItem, DirectConversationIn
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import (
    get_or_create_direct_conversation,
    list_user_conversations,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationListItem])
def get_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ConversationListItem]:
    """List the current user's conversations sorted by newest activity."""
    return list_user_conversations(db, current_user.id)


@router.post("/direct", response_model=ConversationListItem)
def create_direct_conversation(
    payload: DirectConversationIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationListItem:
    """Create or return an existing 1:1 conversation with another user."""
    try:
        return get_or_create_direct_conversation(db, current_user.id, payload.user_id)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
