import logging
from fastapi import APIRouter, Depends

from app.core.config import settings
from app.core.deps import get_current_user
from app.models.user import User

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/calls", tags=["calls"])


@router.get("/ice-servers")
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
