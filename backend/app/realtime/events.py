from datetime import datetime, timezone


def build_event(event_type: str, data: dict) -> dict:
    """Wrap a typed WebSocket event envelope."""
    return {"type": event_type, "data": data}


def presence_event(user_id: int, is_online: bool, last_seen_at: datetime | None) -> dict:
    utc_last_seen = (
        (last_seen_at if last_seen_at.tzinfo is not None else last_seen_at.replace(tzinfo=timezone.utc))
        if last_seen_at
        else None
    )
    return build_event(
        "presence",
        {
            "user_id": user_id,
            "is_online": is_online,
            "last_seen_at": utc_last_seen.isoformat() if utc_last_seen else None,
        },
    )


def typing_event(
    conversation_id: int, user_id: int, display_name: str, is_typing: bool
) -> dict:
    return build_event(
        "typing",
        {
            "conversation_id": conversation_id,
            "user_id": user_id,
            "display_name": display_name,
            "is_typing": is_typing,
        },
    )


def message_status_event(conversation_id: int, message_id: int, status: str) -> dict:
    return build_event(
        "message.status",
        {
            "conversation_id": conversation_id,
            "message_id": message_id,
            "status": status,
        },
    )
