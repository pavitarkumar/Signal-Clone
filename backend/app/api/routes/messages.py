from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.message import MessagesPageOut
from app.services.auth_service import AuthServiceError
from app.services.message_service import list_messages_page

router = APIRouter(tags=["messages"])


@router.get("/conversations/{conversation_id}/messages", response_model=MessagesPageOut)
def get_conversation_messages(
    conversation_id: int,
    before: int | None = Query(default=None, ge=1),
    limit: int = Query(default=30, ge=1, le=100),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessagesPageOut:
    """Return cursor-paginated messages for a conversation the user belongs to."""
    try:
        return list_messages_page(
            db,
            conversation_id=conversation_id,
            current_user_id=current_user.id,
            before=before,
            limit=limit,
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
