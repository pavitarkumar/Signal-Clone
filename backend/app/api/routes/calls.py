import logging
from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.realtime.group_calls import group_call_coordinator
from app.schemas.common import ActiveGroupCallsOut, IceServersOut, RESP_401

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/calls", tags=["calls"])


@router.get(
    "/ice-servers",
    response_model=IceServersOut,
    response_model_exclude_none=True,
    summary="Get WebRTC STUN/TURN ICE server configuration",
    responses={**RESP_401},
)
def get_ice_servers(_current_user: User = Depends(get_current_user)) -> dict[str, object]:
    """Return WebRTC STUN servers and optional authenticated TURN credentials."""
    ice_servers: list[dict] = []
    if settings.stun_url_list:
        ice_servers.append({"urls": settings.stun_url_list})

    has_turn = bool(settings.turn_url_list)
    if has_turn:
        turn_entry: dict[str, object] = {"urls": settings.turn_url_list}
        if settings.turn_username:
            turn_entry["username"] = settings.turn_username
        if settings.turn_credential:
            turn_entry["credential"] = settings.turn_credential
        ice_servers.append(turn_entry)

    logger.info("ICE servers served (stun=%s, has_turn=%s)", bool(settings.stun_url_list), has_turn)
    return {"ice_servers": ice_servers, "has_turn": has_turn}


@router.get(
    "/group-active",
    response_model=ActiveGroupCallsOut,
    summary="List active group calls across user's groups",
    responses={**RESP_401},
)
def get_active_group_calls(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, list[dict]]:
    """Return active group calls for groups the user currently belongs to."""
    return {"active_calls": group_call_coordinator.get_active_calls_for_user(db, current_user.id)}
