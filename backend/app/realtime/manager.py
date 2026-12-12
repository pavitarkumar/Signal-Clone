from collections import defaultdict
from fastapi import WebSocket


class ConnectionManager:
    """Tracks active WebSocket connections per user across multiple tabs."""

    def __init__(self) -> None:
        self._connections: dict[int, set[WebSocket]] = defaultdict(set)

    async def connect(self, user_id: int, websocket: WebSocket) -> int:
        """Register an authenticated WebSocket and return the user's tab count."""
        self._connections[user_id].add(websocket)
        return len(self._connections[user_id])

    def disconnect(self, user_id: int, websocket: WebSocket) -> int:
        """Remove a WebSocket and return remaining active connection count."""
        sockets = self._connections.get(user_id)
        if not sockets:
            return 0
        sockets.discard(websocket)
        if not sockets:
            self._connections.pop(user_id, None)
            return 0
        return len(sockets)

    def is_online(self, user_id: int) -> bool:
        return bool(self._connections.get(user_id))

    def online_user_ids(self) -> set[int]:
        return set(self._connections.keys())

    async def send_to_user(self, user_id: int, payload: dict) -> None:
        """Send JSON event to all active tabs of a user, cleaning dead sockets."""
        sockets = list(self._connections.get(user_id, ()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(user_id, ws)

    async def send_to_users(self, user_ids: list[int] | set[int], payload: dict) -> None:
        """Broadcast JSON event to a set of user IDs."""
        for uid in set(user_ids):
            await self.send_to_user(uid, payload)


manager = ConnectionManager()
