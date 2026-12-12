from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.call_link import CallLink
from app.models.user import User
from app.realtime.link_calls import link_call_coordinator
from app.schemas.call_link import (
    CallLinkCreateIn,
    CallLinkCreatedOut,
    CallLinkItemOut,
    CallLinkParticipantOut,
    CallLinkResolveOut,
)
from app.schemas.common import ErrorOut, OkOut, RESP_401, RESP_403, RESP_404, RESP_422
from app.services.call_link_service import (
    CallLinkServiceError,
    MAX_LINK_CALL_PARTICIPANTS,
    create_call_link,
    enforce_rate_limit,
    list_creator_call_links,
    resolve_active_call_link,
    revoke_call_link,
)

router = APIRouter(prefix="/call-links", tags=["calls"])


@router.post(
    "",
    response_model=CallLinkCreatedOut,
    status_code=status.HTTP_201_CREATED,
    summary="Create a temporary 24h shareable call link",
    responses={
        **RESP_401,
        **RESP_422,
        429: {"model": ErrorOut, "description": "Rate limit exceeded"},
    },
)
def create_call_link_route(
    payload: CallLinkCreateIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CallLinkCreatedOut:
    """Create a 24h call link storing only the token hash on the server."""
    try:
        row, raw_token = create_call_link(
            db,
            creator_id=current_user.id,
            name=payload.name,
            call_type=payload.call_type,
        )
    except CallLinkServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return CallLinkCreatedOut(
        id=row.id,
        name=row.name,
        call_type="audio" if row.call_type == "audio" else "video",
        token=raw_token,
        share_path=f"/call/{raw_token}",
        created_at=row.created_at,
        expires_at=row.expires_at,
        participant_count=0,
        max_participants=MAX_LINK_CALL_PARTICIPANTS,
    )


@router.get(
    "",
    response_model=list[CallLinkItemOut],
    summary="List active call links created by the current user",
    responses={**RESP_401},
)
def list_my_call_links_route(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[CallLinkItemOut]:
    """List active links created by the current user (never exposes raw tokens)."""
    rows = list_creator_call_links(db, current_user.id)
    items: list[CallLinkItemOut] = []
    for row in rows:
        count, participants = link_call_coordinator.get_room_snapshot(row.id)
        items.append(
            CallLinkItemOut(
                id=row.id,
                name=row.name,
                call_type="audio" if row.call_type == "audio" else "video",
                created_at=row.created_at,
                expires_at=row.expires_at,
                participant_count=count,
                max_participants=MAX_LINK_CALL_PARTICIPANTS,
                participants=[CallLinkParticipantOut(**p) for p in participants],
            )
        )
    return items


@router.get(
    "/resolve/{token}",
    response_model=CallLinkResolveOut,
    summary="Validate call link token and return preview metadata",
    responses={
        **RESP_401,
        **RESP_404,
        410: {"model": ErrorOut, "description": "Call link deleted or expired"},
        429: {"model": ErrorOut, "description": "Rate limit exceeded"},
    },
)
def resolve_call_link_route(
    token: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> CallLinkResolveOut:
    """Validate token hash + expiry for preview screen without exposing creator phone or chats."""
    try:
        enforce_rate_limit("resolve", current_user.id, max_requests=30, window_seconds=60)
        row = resolve_active_call_link(db, token)
    except CallLinkServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    count, _ = link_call_coordinator.get_room_snapshot(row.id)
    return CallLinkResolveOut(
        link_id=row.id,
        name=row.name,
        call_type="audio" if row.call_type == "audio" else "video",
        is_creator=row.creator_id == current_user.id,
        expires_at=row.expires_at,
        participant_count=count,
        max_participants=MAX_LINK_CALL_PARTICIPANTS,
        is_full=count >= MAX_LINK_CALL_PARTICIPANTS,
        already_joined=link_call_coordinator.is_user_in_link(row.id, current_user.id),
    )


@router.delete(
    "/{link_id}",
    response_model=OkOut,
    summary="Creator deletes a call link and ends any active call",
    responses={**RESP_401, **RESP_403, **RESP_404},
)
async def delete_call_link_route(
    link_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkOut:
    """Delete (revoke) a call link created by current_user and end any active call."""
    try:
        revoke_call_link(db, link_id=link_id, actor_id=current_user.id)
    except CallLinkServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    await link_call_coordinator.end_link_call(link_id, reason="link_deleted")
    return OkOut(ok=True)


@router.delete(
    "/{link_id}/participants/{target_user_id}",
    response_model=OkOut,
    summary="Creator removes an active participant from a call link",
    responses={
        **RESP_401,
        **RESP_403,
        **RESP_404,
        400: {"model": ErrorOut, "description": "Invalid participant removal request"},
    },
)
async def remove_call_link_participant_route(
    link_id: int,
    target_user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> OkOut:
    """Allow the link creator to remove a participant from an active call link."""
    row = db.get(CallLink, link_id)
    if not row or row.revoked_at is not None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Call link not found")
    if row.creator_id != current_user.id:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Only the call link creator can remove participants",
        )

    removed, code, detail = await link_call_coordinator.remove_participant(
        link_id=link_id,
        actor_id=current_user.id,
        target_user_id=target_user_id,
        db=db,
    )
    if not removed:
        status_code = (
            status.HTTP_403_FORBIDDEN
            if code == "forbidden"
            else status.HTTP_400_BAD_REQUEST
            if code == "invalid_target"
            else status.HTTP_404_NOT_FOUND
        )
        raise HTTPException(status_code=status_code, detail=detail or "Could not remove participant")
    return OkOut(ok=True)
