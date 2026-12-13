<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/logo-dark-256.png" />
    <source media="(prefers-color-scheme: light)" srcset="frontend/public/brand/logo-light-256.png" />
    <img src="frontend/public/brand/logo-light-256.png" alt="Relay logo" width="84" />
  </picture>
</p>

# Relay (Signal Messenger Clone)

A full-stack real-time messaging and WebRTC calling web application inspired by Signal Desktop and Signal Mobile, built with Next.js (App Router, TypeScript, Tailwind CSS, Zustand), FastAPI, SQLAlchemy 2, SQLite, and native WebSockets.

> **Student assignment demo inspired by Signal. Not affiliated with Signal. Do not enter sensitive information.**
>
> End-to-end Signal Protocol encryption is **simulated** for this assignment: messages are stored in the backend SQLite database so server-backed cursor pagination, unread counts, delivery receipts, disappearing message filtering, and search work directly.

---

## Live Deployment

- **Web App (Vercel):** https://signal-clone-six-gamma.vercel.app
- **API & WebSocket Server (Render):** https://signal-clone-sg7z.onrender.com (Health check: `/health`)
- **Interactive API Docs (Swagger UI):** https://signal-clone-sg7z.onrender.com/docs (ReDoc: `/redoc`)

---

## Screenshots (Demo Data Only)

<table>
  <tr>
    <td width="60%">
      <img src="docs/screenshots/desktop-chats.png" alt="Relay Desktop Chats — Light Mode (Demo Data)" />
      <br /><sub><b>Desktop 3-Column Layout (1280px):</b> Nav rail, conversation list, colored group senders, and read ticks using seeded demo data.</sub>
    </td>
    <td width="40%">
      <img src="docs/screenshots/login-light.png" alt="Relay Login Screen — Light Mode" />
      <br /><sub><b>Auth Onboarding:</b> India (+91) / username field, simulated-encryption notice, and quick demo accounts.</sub>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <img src="docs/screenshots/mobile-calls-tab.png" alt="Relay Mobile Calls Tab — Create a Call Link (390px)" />
      <br /><sub><b>Mobile Calls Tab (390px):</b> Create a Call Link top card and active links list above bottom tabs.</sub>
    </td>
    <td width="50%">
      <img src="docs/screenshots/mobile-chats-dark.png" alt="Relay Mobile Chats — Dark Theme (390px)" />
      <br /><sub><b>Mobile Dark Mode (390px):</b> Theme-matched Relay logo, unread badges, compose FAB, and bottom navigation.</sub>
    </td>
  </tr>
</table>

---

## Features Implemented

- **Authentication & Onboarding:** Phone number (`+91` default selector or international E.164) or username login, 6-box OTP entry with paste support and resend cooldown, profile setup (`display_name`, `username`, `about`, validated avatar upload with initials fallback), Bearer tokens stored as `SHA-256` hashes in SQLite (`168h` TTL default), and protected routes.
- **Chats & Contacts:** Conversation list ordered by newest activity, live sidebar search across chats and saved contacts, unread filter, Add Contact modal, and User Search (`GET /users/search`).
- **Real-Time Messaging (`/ws`):** First-message WebSocket token authentication (no token in query URL), multi-tab delivery, monotonic status flow (`sending` → `sent` → `delivered` → `read`), idempotent sending (`client_id` deduplication), typing indicators, online/last-seen presence, and exponential-backoff reconnect with conversation/message resync.
- **Group Chats & Admin Controls:** Group creation (name required, creator is admin), member list, server-checked admin-only add/remove/re-add, leave group with oldest-member admin auto-promotion, system messages, and join/leave history boundaries (removed members keep prior history up to `left_at` but receive no new messages or events; new members see messages only from `joined_at`).
- **1-to-1 Voice & Video Calls (WebRTC):** Signaling over `/ws` (`call.invite`, `call.accept`, `call.reject`, `call.offer`, `call.answer`, `call.ice`, `call.end`, `call.busy`), multi-tab ringing, 30s timeout, busy detection, ICE candidate queueing, mute/camera/flip toggles, touch-draggable corner-snapping preview window with tap-to-swap video, and STUN/TURN via `GET /calls/ice-servers`.
- **Group Voice & Video Calls (WebRTC Mesh, max 5):** Signaling over `/ws` (`gcall.*`), strict active-member checks, **5-participant cap** enforced atomically on the server (with shared 1-call-per-user busy checks), glare-free offers from newest joiner, resolution/bitrate step-down as peers join, and local-only tap spotlight (`100dvh` full screen + horizontal strip).
- **Shareable Call Links (`/call/{token}`):** Create 24h voice/video call links (`POST /call-links`) storing only `SHA-256` token hashes on the server, copy/share/join UI in the **Calls** tab, pre-join camera/mic preview screen (isolated from private chats/contacts/phone numbers), max 5 participants, creator remove-participant (`lcall.kick`) and delete-link revocation.
- **Bonus Features:**
  - **Replies & Emoji Reactions:** Quoted message previews with conversation validation, click-to-jump highlight, one reaction per user per message, and live `reaction.updated` WebSocket sync.
  - **Private Attachments:** 5 MB max for images (`JPG`, `PNG`, `WebP`, `GIF`) and 10 MB max for files (`PDF`, `TXT`, `CSV`, `JSON`, `ZIP`, `DOCX`, `XLSX`) verified via MIME + magic-byte checks, random UUID storage outside static mounts, and Bearer-authenticated member-only download (`GET /attachments/{id}` with `X-Content-Type-Options: nosniff`).
  - **Disappearing Messages:** Preset timers (`Off`, `30s`, `5m`, `1h`, `24h`, `7d`; admin-only in groups), live UI countdown removal, and server-side SQL filtering across messages, previews, unread counts, replies, reactions, and attachment downloads.
  - **Themes, Desktop Resize & Mobile Responsive UI:** Light / Dark / System themes with theme-matched Relay logos & favicons, compact message density toggle, notification toast toggle, desktop resizable sidebar (`260px`–`480px`), mobile layout (`<768px`, `100dvh` & safe-area insets), and keyboard shortcuts (`Ctrl/Cmd+K`, `/`, `Alt+↑/↓`, `Esc`, `?`).

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 3, Zustand 5, Lucide Icons, Firebase JS SDK (lazy-loaded when Firebase SMS OTP runs) |
| **Backend** | FastAPI 0.168, Uvicorn, SQLAlchemy 2.1, Pydantic v2, Pydantic Settings, Python 3.14 |
| **Database** | SQLite (auto-created and seeded on empty startup) |
| **Real-Time & Media** | Native FastAPI WebSockets (`/ws`), WebRTC (`RTCPeerConnection` + Google STUN / optional Metered TURN) |
| **Testing** | `pytest` + FastAPI `TestClient` (`53 passed`), TypeScript compiler (`tsc --noEmit`), Next.js production build |

---

## Architecture Overview

```mermaid
flowchart LR
    U["Browser / Mobile Web App\n(Next.js + Zustand + WebRTC)"]
    REST["FastAPI REST API\n(/auth, /conversations, /messages, /attachments, /call-links)"]
    WS["FastAPI WebSocket Hub\n(/ws - Chats, 1:1 Calls, Group Calls, Call Links)"]
    SVC["Domain Services\n(Auth, Groups, Messages, Disappearing, Uploads, CallLinks)"]
    DB[("SQLite DB\n(users, sessions, conversations, messages, call_links, ...)")]
    FS[("Local Storage\nuploads/ (avatars)\nuploads_attachments/ (private)")]
    FB["Firebase Auth\n(Optional +91 SMS OTP)"]
    TURN["STUN / TURN Servers\n(Google STUN / Metered TURN)"]

    U -- "HTTPS REST + Bearer Token" --> REST
    U -- "WSS / First-message Auth" --> WS
    REST --> SVC
    WS --> SVC
    SVC --> DB
    SVC --> FS
    U -. "Optional SMS OTP" .-> FB
    REST -. "Verify ID Token" .-> FB
    U <-. "ICE / Peer Media" .-> TURN
```

---

## Database Schema

```mermaid
erDiagram
    users ||--o{ sessions : owns
    users ||--o{ contacts : saves
    users ||--o{ conversation_members : joins
    users ||--o{ call_links : creates
    conversations ||--o{ conversation_members : has
    conversations ||--o{ messages : contains
    users ||--o{ messages : sends
    messages ||--o{ message_receipts : tracks
    messages ||--o{ reactions : has
    messages ||--o{ attachments : includes
    messages ||--o| messages : replies_to

    users {
        int id PK
        string phone UK
        string username UK
        string display_name
        string avatar_url
        string about
        datetime last_seen_at
        datetime created_at
    }
    sessions {
        int id PK
        int user_id FK
        string token_hash UK
        datetime expires_at
    }
    contacts {
        int owner_id PK,FK
        int contact_id PK,FK
        string nickname
        datetime created_at
    }
    conversations {
        int id PK
        string type
        string name
        string avatar_url
        string direct_key UK
        int disappearing_seconds
        int created_by FK
        datetime updated_at
    }
    conversation_members {
        int conversation_id PK,FK
        int user_id PK,FK
        string role
        datetime joined_at
        datetime left_at
    }
    messages {
        int id PK
        int conversation_id FK
        int sender_id FK
        string client_id
        string type
        text body
        int reply_to_id FK
        datetime created_at
        datetime expires_at
    }
    message_receipts {
        int message_id PK,FK
        int user_id PK,FK
        datetime delivered_at
        datetime read_at
    }
    reactions {
        int message_id PK,FK
        int user_id PK,FK
        string emoji
    }
    attachments {
        int id PK
        int message_id FK
        string file_name
        string mime_type
        int size
        string url
    }
    call_links {
        int id PK
        int creator_id FK
        string token_hash UK
        string name
        string call_type
        datetime created_at
        datetime expires_at
        datetime revoked_at
    }
```

---

## API & WebSocket Overview

### REST Endpoints
Interactive Swagger UI is available at `/docs` (Live: https://signal-clone-sg7z.onrender.com/docs, Local: `http://127.0.0.1:8000/docs`) with BearerAuth (`Authorize`) support.

| Area | Endpoints | Auth & Notes |
|---|---|---|
| **Health** | `GET /health` | Public DB connectivity check |
| **Auth** | `POST /auth/request-otp`, `POST /auth/verify-otp`, `POST /auth/firebase`, `POST /auth/logout` | Returns Bearer session token; stored hashed (`SHA-256`) |
| **Users & Contacts** | `GET /me`, `PATCH /me`, `GET /users/search`, `GET /contacts`, `POST /contacts` | Validated `avatar_url` schemes; address book with presence |
| **Conversations & Groups** | `GET /conversations`, `POST /conversations/direct`, `POST /conversations/group`, `GET/POST /conversations/{id}/members`, `DELETE /conversations/{id}/members/{uid}`, `PATCH /conversations/{id}/disappearing` | Server-enforced membership & admin checks |
| **Messages & Reactions** | `GET /conversations/{id}/messages?before=&limit=`, `POST /conversations/{id}/messages`, `PUT /messages/{id}/reaction`, `DELETE /messages/{id}/reaction` | Keyset pagination, `client_id` idempotency, SQL expiry filtering |
| **Uploads & Downloads** | `POST /uploads?kind=avatar\|attachment`, `GET /attachments/{id}` | Magic-byte inspection; chat files private behind member check |
| **Calls & Call Links** | `GET /calls/ice-servers`, `GET /calls/group-active`, `POST /call-links`, `GET /call-links`, `GET /call-links/resolve/{token}`, `DELETE /call-links/{id}`, `DELETE /call-links/{id}/participants/{uid}` | Authenticated TURN credentials, rate-limited link resolve/create, creator-only kick/delete |

### WebSocket (`/ws`)
- **Authentication:** Client connects to `/ws` and sends `{"type": "auth", "token": "<bearer>"}` within 5 seconds (tokens are never placed in the query URL). Server responds with `auth.ok` or closes with `4001`.
- **Client → Server:** `typing.start`, `typing.stop`, `message.delivered`, `message.read`, 1:1 `call.*` (`invite`, `accept`, `reject`, `offer`, `answer`, `ice`, `end`, `busy`), group mesh `gcall.*` (`start`, `join`, `leave`, `decline`, `offer`, `answer`, `ice`, `media`), and call links `lcall.*` (`join`, `leave`, `offer`, `answer`, `ice`, `media`, `kick`). *(Note: tile spotlight in group/link calls is purely local UI state and emits no WebSocket event.)*
- **Server → Client:** `message.new`, `message.status`, `reaction.updated`, `typing`, `presence`, `conversation.updated`, `group.updated`, `call.*`, `gcall.*` (`state`, `ring`, `joined`, `peer_joined`, `peer_left`, `media`, `removed`, `offer`, `answer`, `ice`, `error`), and `lcall.*` (`joined`, `peer_joined`, `peer_left`, `media`, `removed`, `ended`, `offer`, `answer`, `ice`, `error`).

---

## Demo Accounts

When booting against an empty SQLite database (`SEED_ON_STARTUP=true`), the backend creates all tables and seeds **9 users**, **7 direct chats**, **3 groups** (`Roommates`, `Family`, `Weekend Builders`), and sample messages:

| User | Phone (Fake Demo) | Username | Mock OTP |
|---|---|---|---|
| **Pavitar** | `+919999900001` | `pavitar` | `123456` |
| **Maya Johnson** | `+14155550101` | `maya` | `123456` |

*(Demo buttons and username logins work in both `mock` and `firebase` OTP modes; when `OTP_PROVIDER=firebase`, arbitrary phone numbers cannot use `123456`.)*

---

## Fresh Local Setup (Empty Database)

### 1. Backend (FastAPI)
```powershell
cd backend
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Open `http://127.0.0.1:8000/health` (or `http://127.0.0.1:8000/docs`). On first startup with no DB file, SQLAlchemy creates all tables and seeds sample users/conversations.

Run backend tests:
```powershell
cd backend
.venv\Scripts\python.exe -m pytest -v
```

### 2. Frontend (Next.js)
```powershell
cd frontend
npm install
copy .env.example .env.local
npm run dev -- -p 3000
```
Open `http://localhost:3000`. Verify TypeScript and production build:
```powershell
cd frontend
npx tsc --noEmit
npm run build
```

---

## Deployment (Render + Vercel)

- **Backend on Render (Single Instance):** Root Directory `backend`, Python `3.14`, Build `pip install -r requirements.txt`, Start `uvicorn app.main:app --host 0.0.0.0 --port $PORT` (single worker only because WebSocket connections and call coordinators live in memory). Configure `CORS_ORIGINS`, `DATABASE_URL`, `SEED_ON_STARTUP=true`, `OTP_PROVIDER`, `FIREBASE_PROJECT_ID`, `STUN_URLS`, and optional `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL` (e.g., Metered TURN).
- **Frontend on Vercel:** Root Directory `frontend`, configure `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` (`wss://...`), `NEXT_PUBLIC_OTP_PROVIDER`, and Firebase web config variables if `firebase` mode is enabled. Redeploy whenever `NEXT_PUBLIC_*` changes.

---

## Real vs. Mocked Parts, Known Limitations & Hosting Reset

1. **Real vs. Mocked / Simulated:**
   - **Real:** FastAPI REST endpoints, SQLite persistence, hashed Bearer sessions, multi-tab WebSockets, server-enforced group admin/membership checks, SQL disappearing expiry filtering, magic-byte upload checks + private downloads, WebRTC 1:1 / group mesh / temporary Call Links + TURN credentials, and optional Firebase `+91` SMS OTP verification.
   - **Mocked / Simulated:** Signal X3DH / Double Ratchet end-to-end encryption is **simulated** (`Message encryption is simulated` disclosed in UI and here); OTP defaults to fixed mock code `123456` when `OTP_PROVIDER=mock` (and demo/username logins keep `123456` when `firebase` is enabled); **Stories**, **Call History**, and **Linked Devices** show *Coming Soon* placeholders.
2. **Group Mesh Call Scaling Limits (Why 5-Person Calls Can Lag):**
   - Full P2P WebRTC mesh opens `N×(N-1)/2` peer connections (up to 10 connections per call at `N=5`), meaning each client uploads 4 separate video streams and decodes 4 incoming video streams simultaneously without a centralized SFU media server.
   - To keep mobile browsers responsive, client video scales down (`480×360` at 1–2 users → `360×270` at 3 users → `320×240 @ 15fps`, `160 kbps` at 4–5 users) and grid views ≥3 skip secondary blur `<video>` decoders, but multi-stream client CPU and upstream carrier bandwidth still cap mesh calls around 4–5 participants.
3. **Security & Audit Notes:**
   - Call Link create (`10/hr`), resolve (`30/min`), and `lcall.join` (`15/min`) are rate-limited; `/auth/*` and `/uploads` rely on strict input/size/MIME validation without IP rate throttling (Firebase handles SMS throttling in `firebase` mode).
   - `npm audit` reports a transitive advisory in `postcss <=8.5.22` bundled under `next@15.5.29` (the upstream fix requires upgrading to Next 16). `pip-audit` is not bundled in `requirements.txt`.
   - Earlier git history commits prior to demo-number replacement contain an old test phone string (not rewritten). Current `HEAD` tracked files contain zero `.env` files, databases, private secrets, or real phone numbers.
4. **Render Free Plan Sleep & Ephemeral Storage Reset:**
   - Render Free sleeps after ~15 minutes of inactivity (~30–50s cold start; the login screen sends a non-blocking background `/health` wakeup ping) and uses an **ephemeral filesystem**. Every sleep restart or redeploy wipes `signal_clone.db`, `uploads/`, and `uploads_attachments/`, resetting data back to seeded accounts.

---

## AI Tool Usage

An AI coding assistant was used as a pair-programming tool during this assignment to help scaffold components, draft backend services/tests, refine mobile/dark-mode layouts, and organize documentation. Every change, API/WebSocket handler, security rule, and test case was reviewed and verified locally against `pytest`, `tsc --noEmit`, `npm run build`, and browser walkthroughs (with two-phone cellular/hardware behavior left for manual device testing on the live deployment).
