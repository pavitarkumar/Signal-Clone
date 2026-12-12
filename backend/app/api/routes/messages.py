from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.realtime.events import build_event
from app.realtime.manager import manager
from app.schemas.common import RESP_401, RESP_403, RESP_404, RESP_422
from app.schemas.message import (
    CreateMessageIn,
    MessageOut,
    MessagesPageOut,
    ReactionPutIn,
    ReactionUpdatedOut,
)
from app.services.auth_service import AuthServiceError
from app.services.message_service import create_message, list_messages_page
from app.services.reaction_service import delete_message_reaction, upsert_message_reaction

router = APIRouter(tags=["messages"])


@router.get(
    "/conversations/{conversation_id}/messages",
    response_model=MessagesPageOut,
    summary="Fetch cursor-paginated messages for a conversation",
    responses={**RESP_401, **RESP_403, **RESP_404, **RESP_422},
)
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


@router.post(
    "/conversations/{conversation_id}/messages",
    response_model=MessageOut,
    summary="Send a text, reply, or attachment message idempotently",
    responses={**RESP_401, **RESP_403, **RESP_404, **RESP_422},
)
async def send_conversation_message(
    conversation_id: int,
    payload: CreateMessageIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> MessageOut:
    """Create a message idempotently and broadcast message.new + conversation.updated."""
    try:
        msg_out, member_ids, created = create_message(
            db,
            conversation_id=conversation_id,
            sender_id=current_user.id,
            payload=payload,
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    if created:
        await manager.send_to_users(
            member_ids,
            build_event("message.new", msg_out.model_dump(mode="json")),
        )
        await manager.send_to_users(
            member_ids,
            build_event(
                "conversation.updated",
                {
                    "conversation_id": msg_out.conversation_id,
                    "updated_at": msg_out.created_at.isoformat(),
                    "last_message": {
                        "id": msg_out.id,
                        "sender_id": msg_out.sender_id,
                        "sender_name": msg_out.sender_name,
                        "type": msg_out.type,
                        "body": msg_out.body,
                        "created_at": msg_out.created_at.isoformat(),
                        "status": msg_out.status,
                    },
                },
            ),
        )
    return msg_out


@router.put(
    "/messages/{message_id}/reaction",
    response_model=ReactionUpdatedOut,
    summary="Add or replace the user's emoji reaction on a message",
    responses={**RESP_401, **RESP_403, **RESP_404, **RESP_422},
)
async def put_message_reaction(
    message_id: int,
    payload: ReactionPutIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReactionUpdatedOut:
    """Set or replace the current user's reaction on a message."""
    try:
        updated, member_ids = upsert_message_reaction(
            db, message_id=message_id, user_id=current_user.id, emoji=payload.emoji
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    await manager.send_to_users(
        member_ids,
        build_event("reaction.updated", updated.model_dump(mode="json")),
    )
    return updated


@router.delete(
    "/messages/{message_id}/reaction",
    response_model=ReactionUpdatedOut,
    summary="Remove the user's emoji reaction from a message",
    responses={**RESP_401, **RESP_403, **RESP_404},
)
async def remove_message_reaction(
    message_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ReactionUpdatedOut:
    """Remove the current user's reaction on a message."""
    try:
        updated, member_ids = delete_message_reaction(
            db, message_id=message_id, user_id=current_user.id
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    await manager.send_to_users(
        member_ids,
        build_event("reaction.updated", updated.model_dump(mode="json")),
    )
    return updated
