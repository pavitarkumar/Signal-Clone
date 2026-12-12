from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.realtime.events import build_event
from app.realtime.group_calls import group_call_coordinator
from app.realtime.manager import manager
from app.schemas.common import RESP_401, RESP_403, RESP_404, RESP_422
from app.schemas.conversation import (
    AddMembersIn,
    ConversationListItem,
    CreateGroupIn,
    DirectConversationIn,
    GroupMemberOut,
    UpdateDisappearingIn,
)
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import (
    get_or_create_direct_conversation,
    hydrate_conversations,
    list_user_conversations,
)
from app.services.disappearing_service import update_disappearing_timer
from app.services.group_service import (
    add_group_members,
    create_group_conversation,
    hydrate_for_user,
    list_group_members,
    remove_or_leave_member,
)

router = APIRouter(prefix="/conversations", tags=["conversations"])


async def _broadcast_group_state(db: Session, conv, user_ids: list[int], sys_msgs: list) -> None:
    for msg_out in sys_msgs:
        await manager.send_to_users(
            user_ids, build_event("message.new", msg_out.model_dump(mode="json"))
        )
    for uid in set(user_ids):
        item = hydrate_for_user(db, conv, uid)
        await manager.send_to_user(
            uid,
            build_event("group.updated", {"conversation": item.model_dump(mode="json")}),
        )


@router.get(
    "",
    response_model=list[ConversationListItem],
    summary="List current user's conversations sorted by latest activity",
    responses={**RESP_401},
)
def get_conversations(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ConversationListItem]:
    """List the current user's conversations sorted by newest activity."""
    return list_user_conversations(db, current_user.id)


@router.post(
    "/direct",
    response_model=ConversationListItem,
    summary="Get or create a 1-to-1 direct conversation",
    responses={**RESP_401, **RESP_404, **RESP_422},
)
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


@router.post(
    "/group",
    response_model=ConversationListItem,
    summary="Create a group conversation with creator as admin",
    responses={**RESP_401, **RESP_422},
)
async def create_group(
    payload: CreateGroupIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationListItem:
    """Create a group conversation with creator as admin."""
    try:
        conv, member_ids, sys_msg = create_group_conversation(
            db, current_user, payload.name, payload.member_ids
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    await _broadcast_group_state(db, conv, member_ids, [sys_msg])
    return hydrate_for_user(db, conv, current_user.id)


@router.get(
    "/{conversation_id}/members",
    response_model=list[GroupMemberOut],
    summary="List active members of a group conversation",
    responses={**RESP_401, **RESP_403, **RESP_404},
)
def get_members(
    conversation_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[GroupMemberOut]:
    """List active members of a group conversation."""
    try:
        return list_group_members(db, conversation_id, current_user.id)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.post(
    "/{conversation_id}/members",
    response_model=list[GroupMemberOut],
    summary="Admin-only: add or re-add group members",
    responses={**RESP_401, **RESP_403, **RESP_404, **RESP_422},
)
async def add_members(
    conversation_id: int,
    payload: AddMembersIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[GroupMemberOut]:
    """Admin-only: add or re-add users to a group conversation."""
    try:
        conv, added_ids, active_ids, sys_msgs = add_group_members(
            db, conversation_id, current_user, payload.user_ids
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    if added_ids:
        await _broadcast_group_state(db, conv, active_ids, sys_msgs)
    return list_group_members(db, conversation_id, current_user.id)


@router.delete(
    "/{conversation_id}/members/{user_id}",
    response_model=ConversationListItem,
    summary="Remove a group member (admin) or leave group (self)",
    responses={**RESP_401, **RESP_403, **RESP_404},
)
async def remove_member(
    conversation_id: int,
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationListItem:
    """Admin removes a member, or active member leaves the group."""
    try:
        conv, remaining_ids, sys_msg = remove_or_leave_member(
            db, conversation_id, current_user, user_id
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    # Notify remaining members and send final removal notice to target_user_id
    notify_ids = list(dict.fromkeys([*remaining_ids, user_id]))
    await _broadcast_group_state(db, conv, notify_ids, [sys_msg])
    await group_call_coordinator.handle_member_removed(db, conversation_id, user_id)
    return hydrate_for_user(db, conv, current_user.id)


@router.patch(
    "/{conversation_id}/disappearing",
    response_model=ConversationListItem,
    summary="Set or disable disappearing messages timer",
    responses={**RESP_401, **RESP_403, **RESP_404, **RESP_422},
)
async def set_disappearing_timer(
    conversation_id: int,
    payload: UpdateDisappearingIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ConversationListItem:
    """Update disappearing messages timer (admin-only in groups) and notify active members."""
    try:
        conv, member_ids, sys_msg = update_disappearing_timer(
            db, conversation_id=conversation_id, actor=current_user, seconds=payload.seconds
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    await manager.send_to_users(
        member_ids, build_event("message.new", sys_msg.model_dump(mode="json"))
    )
    await manager.send_to_users(
        member_ids,
        build_event(
            "conversation.updated",
            {
                "conversation_id": conv.id,
                "updated_at": conv.updated_at.isoformat(),
                "disappearing_seconds": conv.disappearing_seconds,
                "last_message": {
                    "id": sys_msg.id,
                    "sender_id": sys_msg.sender_id,
                    "sender_name": sys_msg.sender_name,
                    "type": sys_msg.type,
                    "body": sys_msg.body,
                    "created_at": sys_msg.created_at.isoformat(),
                    "status": sys_msg.status,
                },
            },
        ),
    )
    return hydrate_conversations(db, [conv], current_user.id)[0]
