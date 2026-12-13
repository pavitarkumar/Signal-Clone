API_TITLE = "Relay — Signal Clone API"
API_VERSION = "1.0.0"

API_DESCRIPTION = """
Backend REST + WebSocket API for **Relay**, a Signal-inspired real-time messaging and WebRTC calling web app.

> **Disclaimer & Encryption Notice:** Student assignment demo inspired by Signal. Not affiliated with Signal. Do not enter sensitive information.
>
> End-to-end Signal Protocol encryption is **simulated** for this assignment: messages are persisted on the backend SQLite database so server-side cursor pagination, delivery/read receipts, disappearing timers, and reactions work cleanly across tabs.

---

### How to Use `Authorize` in Swagger UI
1. Run **`POST /auth/verify-otp`** with `{"identifier": "pavitar", "code": "123456"}` (demo account; OTP `123456` works for seeded demo usernames even when Firebase SMS OTP is enabled).
2. Copy the returned `access_token`.
3. Click the **Authorize** button at the top right, paste the token into **BearerAuth**, and execute any protected endpoint.

---

### WebSocket Protocol (`/ws`)
OpenAPI/Swagger does not list WebSocket routes in the endpoint table below, so the real-time `/ws` contract is documented here:

- **Connect:** `ws://localhost:8000/ws` locally or `wss://<host>/ws` in production.
- **First-Message Authentication (5s timeout):** Do **not** put tokens in the WebSocket URL query string. Immediately after connecting, send:
  ```json
  {"type": "auth", "token": "<access_token>"}
  ```
  The server replies with `{"type": "auth.ok", "data": {"user_id": 1}}` or sends `auth.error` and closes with WebSocket code `4001`.

#### Client → Server Events (`{"type": "...", "data": {...}}`)
- **Typing:** `typing.start`, `typing.stop` (`{conversation_id}`)
- **Receipts:** `message.delivered` (`{conversation_id, message_ids}`), `message.read` (`{conversation_id, message_ids?, up_to_id?}`)
- **1-to-1 Calls (WebRTC signaling):** `call.invite`, `call.accept`, `call.reject`, `call.offer`, `call.answer`, `call.ice`, `call.end`, `call.busy`
- **Group Calls (WebRTC mesh, max 5):** `gcall.start`, `gcall.join`, `gcall.leave`, `gcall.decline`, `gcall.offer`, `gcall.answer`, `gcall.ice`, `gcall.media`, `gcall.spotlight`
- **Call Links (WebRTC mesh, max 5):** `lcall.join`, `lcall.leave`, `lcall.offer`, `lcall.answer`, `lcall.ice`, `lcall.media`, `lcall.spotlight`, `lcall.kick`

#### Server → Client Events
- **Auth:** `auth.ok`, `auth.error`
- **Messaging & Groups:** `message.new`, `message.status`, `reaction.updated`, `typing`, `presence`, `conversation.updated`, `group.updated`
- **1-to-1 Calls:** `call.invite`, `call.accept`, `call.reject`, `call.offer`, `call.answer`, `call.ice`, `call.end`, `call.busy`, `call.error`
- **Group Calls:** `gcall.state`, `gcall.ring`, `gcall.joined`, `gcall.peer_joined`, `gcall.peer_left`, `gcall.media`, `gcall.spotlight`, `gcall.removed`, `gcall.offer`, `gcall.answer`, `gcall.ice`, `gcall.error`
- **Call Links:** `lcall.joined`, `lcall.peer_joined`, `lcall.peer_left`, `lcall.media`, `lcall.spotlight`, `lcall.removed`, `lcall.ended`, `lcall.offer`, `lcall.answer`, `lcall.ice`, `lcall.error`
""".strip()

OPENAPI_TAGS = [
    {
        "name": "auth",
        "description": "Phone/username OTP flow, Firebase ID token verification, Bearer session issuance, and logout.",
    },
    {
        "name": "users",
        "description": "Authenticated user profile (`GET/PATCH /me`) and user discovery search.",
    },
    {
        "name": "contacts",
        "description": "Saved address book contacts with online presence status.",
    },
    {
        "name": "conversations",
        "description": "1-to-1 direct chats, group chat creation, admin/member controls, and disappearing timers.",
    },
    {
        "name": "messages",
        "description": "Cursor-paginated history, idempotent message sending (`client_id`), and emoji reactions.",
    },
    {
        "name": "uploads",
        "description": "Validated avatar/attachment uploads and members-only attachment downloads.",
    },
    {
        "name": "calls",
        "description": "WebRTC STUN/TURN ICE server discovery, active group call state, and shareable 24h call links.",
    },
    {
        "name": "health",
        "description": "API and SQLite connectivity check.",
    },
]
