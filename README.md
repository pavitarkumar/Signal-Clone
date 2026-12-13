<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="frontend/public/brand/logo-dark-256.png" />
    <source media="(prefers-color-scheme: light)" srcset="frontend/public/brand/logo-light-256.png" />
    <img src="frontend/public/brand/logo-light-256.png" alt="Relay logo" width="84" />
  </picture>
</p>

# Relay (Signal Messenger Clone)

A full-stack real-time messaging web application inspired by Signal Desktop and Signal Mobile, built with Next.js (App Router, TypeScript, Tailwind CSS, Zustand), FastAPI, SQLAlchemy 2, SQLite, native WebSockets, and 1-to-1 WebRTC voice/video calling.

> **Student assignment demo inspired by Signal. Not affiliated with Signal. Do not enter sensitive information.**
>
> End-to-end Signal Protocol encryption is **simulated** for this assignment: messages are persisted on the backend SQLite database so features such as cursor pagination, unread counts, delivery receipts, server-enforced disappearing timers, and message search work directly on the server.

---

## Live Deployment

- **Web App (Vercel):** https://signal-clone-six-gamma.vercel.app
- **API & WebSocket Server (Render):** https://signal-clone-sg7z.onrender.com (Health check: `/health`)
- **Interactive API Docs (Swagger UI):** https://signal-clone-sg7z.onrender.com/docs (ReDoc: `/redoc`)

---

## Features Implemented

- **Authentication & Onboarding:** Phone number (`+91` auto-selected selector or E.164) or username login, 6-box OTP entry with paste + resend cooldown, profile setup (`display_name`, `username`, `about`, validated avatar upload with initials fallback), Bearer tokens hashed (`SHA-256`) in SQLite with expiry (`168h` default), and full route protection.
- **Chats & Contacts:** Conversation list ordered by newest activity, live sidebar search across chats and saved contacts, unread filter, Add Contact modal, and User Search (`GET /users/search`).
- **Real-Time Messaging (`/ws`):** First-message WebSocket token authentication (no token in URL), multi-tab delivery, monotonic status progression (`sending` → `sent` → `delivered` → `read`), idempotent sending (`client_id` deduplication), typing indicators, online/last-seen presence, automatic exponential-backoff reconnect with state refresh.
- **Group Chats & Admin Controls:** Group creation, member list, admin-only add/remove/re-add (checked on server), leave group with oldest-member admin auto-promotion, system event messages, join/leave visibility windows (removed members keep old history but receive no new messages or events; newly joined members see history only from join time).
- **1-to-1 Voice & Video Calls (WebRTC):** Audio and video calling over existing `/ws` signaling (`call.invite`, `call.accept`, `call.reject`, `call.offer`, `call.answer`, `call.ice`, `call.end`, `call.busy`), multi-tab ringing, 30s timeout, busy detection, ICE candidate queueing, mute/camera toggles, STUN by default + optional authenticated TURN via `/calls/ice-servers`.
- **Group Voice & Video Calls (WebRTC Mesh, max 5):** P2P mesh calls over isolated `/ws` `gcall.*` events (`gcall.start`, `gcall.join`, `gcall.leave`, `gcall.decline`, `gcall.offer`, `gcall.answer`, `gcall.ice`, `gcall.media`). Only active group members can start/join; server enforces a strict **5-participant cap** (even on concurrent joins) with 1 active call per group and 1 active call per user. The newest joiner creates offers to avoid SDP glare, video resolution/bitrate scales down as peers join (`<= 480x360`), removed/left members drop immediately, and the call ends cleanly when the last participant leaves or disconnects.
- **Bonus Features:**
  - **Replies:** Quoted message previews with cross-conversation target validation on server and click-to-jump highlight.
  - **Emoji Reactions:** Interactive quick picker and toggle pills, persisted with one reaction per user per message and live `reaction.updated` WebSocket sync.
  - **Secure Attachments:** 5 MB max for images (`JPG`, `PNG`, `WebP`, `GIF`) and 10 MB max for documents (`PDF`, `TXT`, `CSV`, `JSON`, `ZIP`, `DOCX`, `XLSX`); MIME + magic-byte content inspection on server, random UUID disk filenames in unmounted private directory, and Bearer-authenticated members-only download (`GET /attachments/{id}` with `X-Content-Type-Options: nosniff`).
  - **Disappearing Messages:** Preset timers (`Off`, `30s`, `5m`, `1h`, `24h`, `7d`; admin-only in groups), live UI countdown removal, and server-side SQL filtering across messages, conversation previews, unread counts, replies, reactions, and attachment downloads.
  - **Appearance & Shortcuts:** Light, Dark, and System theme persistence (`data-theme="dark"`), compact message density toggle, notification toast toggle, desktop resizable sidebar (`260px`–`480px`), responsive mobile layout (`<768px` with `100dvh` & safe-area insets), and keyboard shortcuts (`Ctrl/Cmd+K`, `/`, `Alt+↑/↓`, `Esc`, `?`).

---

## Tech Stack

| Layer | Technology |
|---|---|
| **Frontend** | Next.js 15 (App Router), React 19, TypeScript 5, Tailwind CSS 3, Zustand 5, Lucide Icons, Firebase JS SDK (optional SMS OTP) |
| **Backend** | FastAPI 0.168, Uvicorn, SQLAlchemy 2.1, Pydantic v2, Pydantic Settings, Python 3.14 |
| **Database** | SQLite (zero external DB dependencies; auto-created and seeded on empty startup) |
| **Real-Time & Media** | Native FastAPI WebSockets (`/ws`), WebRTC (`RTCPeerConnection` + STUN/TURN) |
| **Testing** | Pytest + FastAPI `TestClient` / `httpx`, TypeScript compiler (`tsc --noEmit`), Next.js production build |

---

## Architecture Overview

```mermaid
flowchart LR
    U["Browser / Mobile Web App\n(Next.js + Zustand + WebRTC)"]
    REST["FastAPI REST API\n(/auth, /conversations, /messages, /attachments)"]
    WS["FastAPI WebSocket Hub\n(/ws - ConnectionManager & CallCoordinator)"]
    SVC["Domain Services\n(Auth, Groups, Messages, Reactions, Disappearing, Uploads)"]
    DB[("SQLite DB\n(users, sessions, conversations, messages, ...)")]
    FS[("Local Storage\nuploads/ (public avatars)\nuploads_attachments/ (private)")]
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
```

---

## API & WebSocket Overview

### REST Endpoints
Interactive OpenAPI / Swagger UI is available at `/docs` (Live: `https://signal-clone-sg7z.onrender.com/docs`, Local: `http://127.0.0.1:8000/docs`) with built-in **BearerAuth** (`Authorize`) support.

| Area | Endpoints | Auth & Notes |
|---|---|---|
| **Health** | `GET /health` | Public DB connectivity check |
| **Auth** | `POST /auth/request-otp`, `POST /auth/verify-otp`, `POST /auth/firebase`, `POST /auth/logout` | Returns Bearer session token; stored as SHA-256 hash |
| **Users & Contacts** | `GET /me`, `PATCH /me`, `GET /users/search`, `GET /contacts`, `POST /contacts` | Authenticated profile & address book |
| **Conversations & Groups** | `GET /conversations`, `POST /conversations/direct`, `POST /conversations/group`, `GET/POST /conversations/{id}/members`, `DELETE /conversations/{id}/members/{uid}`, `PATCH /conversations/{id}/disappearing` | Server-enforced membership & group admin checks |
| **Messages & Reactions** | `GET /conversations/{id}/messages?before=&limit=`, `POST /conversations/{id}/messages`, `PUT /messages/{id}/reaction`, `DELETE /messages/{id}/reaction` | Keyset pagination, `client_id` idempotency, SQL expiry filtering |
| **Uploads & Downloads** | `POST /uploads?kind=avatar\|attachment`, `GET /attachments/{id}` | Magic-byte inspection; avatars in `/uploads`, chat files private behind member check |
| **Calls** | `GET /calls/ice-servers`, `GET /calls/group-active` | Returns STUN defaults/configured TURN credentials and active group call states for the user's groups |

### WebSocket (`/ws`)
- **Authentication:** Client connects to `/ws` and must send `{"type": "auth", "token": "<bearer>"}` within 5 seconds (tokens are never passed in the WebSocket query string). Server responds with `auth.ok` or closes with `4001`.
- **Client → Server:** `typing.start`, `typing.stop`, `message.delivered`, `message.read`, 1:1 `call.*` (`invite`, `accept`, `reject`, `offer`, `answer`, `ice`, `end`, `busy`), and group mesh `gcall.*` (`start`, `join`, `leave`, `decline`, `offer`, `answer`, `ice`, `media`).
- **Server → Client:** `message.new`, `message.status`, `reaction.updated`, `typing`, `presence`, `conversation.updated`, `group.updated`, 1:1 `call.*`, and group `gcall.*` (`state`, `ring`, `joined`, `peer_joined`, `peer_left`, `media`, `removed`, `offer`, `answer`, `ice`, `error`).

---

## Demo Accounts

When starting against an empty SQLite database (`SEED_ON_STARTUP=true`), the backend creates all tables and seeds **9 users**, **7 direct chats**, **3 groups** (`Roommates`, `Family`, `Weekend Builders`), and sample message history:

| User | Phone | Username | Mock OTP |
|---|---|---|---|
| **Pavitar** | `+919999900001` | `pavitar` | `123456` |
| **Maya Johnson** | `+14155550101` | `maya` | `123456` |

*(You can also sign in as any seeded user such as `kai` or `paige`, or register a fresh phone/username with mock OTP `123456`.)*

---

## OTP Modes (`mock` vs `firebase`)

1. **`mock` mode (default):** Set `OTP_PROVIDER=mock` in backend and `NEXT_PUBLIC_OTP_PROVIDER=mock` in frontend. Zero external keys needed; code `123456` signs in any phone or username.
2. **`firebase` mode (real Indian `+91` SMS OTP):**
   - Set `OTP_PROVIDER=firebase` + `FIREBASE_PROJECT_ID=<your-project-id>` in `backend/.env`.
   - Set `NEXT_PUBLIC_OTP_PROVIDER=firebase` + `NEXT_PUBLIC_FIREBASE_*` keys in `frontend/.env.local`.
   - Frontend uses invisible reCAPTCHA + Firebase Phone Auth; backend cryptographically verifies the Firebase ID token (`signature`, `aud`, `iss`, `exp`, verified phone claim) without needing a service account JSON key.
   - Seeded demo buttons and username logins continue to work in both modes; unknown phone numbers cannot use `123456` when `OTP_PROVIDER=firebase`.

---

## Fresh Local Setup (Empty Database)

### 1. Backend (FastAPI)
```powershell
cd backend
# Create virtual environment with Python 3.14 (pinned in backend/.python-version)
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Open `http://127.0.0.1:8000/health` to confirm `{"status":"ok","db":"connected",...}` (or open `http://127.0.0.1:8000/docs` for Swagger UI). On first boot against a missing/empty `.db` file, FastAPI automatically creates tables and seeds sample users/conversations.

Run all backend tests:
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
Open `http://localhost:3000`. To verify production TypeScript & bundle build:
```powershell
cd frontend
npx tsc --noEmit
npm run build
```

---

## Deployment (Render + Vercel)

### Backend on Render (Single Instance)
- **Root Directory:** `backend`
- **Python Version:** `3.14` (`backend/.python-version`, or `PYTHON_VERSION=3.14.10`)
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT` (single instance / single worker only — active WebSockets live in process memory)
- **Environment Variables:** `ENV=production`, `DATABASE_URL=sqlite:///./signal_clone.db`, `CORS_ORIGINS=https://your-app.vercel.app`, `SEED_ON_STARTUP=true`, `SESSION_TTL_HOURS=168`, `UPLOAD_DIR=uploads`, `MAX_UPLOAD_MB=10`, `OTP_PROVIDER=mock|firebase`, `FIREBASE_PROJECT_ID`, `STUN_URLS`, and optional `TURN_URLS`, `TURN_USERNAME`, `TURN_CREDENTIAL`.

### 1-to-1 & Group Voice/Video Calls + Metered TURN
- `GET /calls/ice-servers` serves Google STUN URLs by default.
- For strict mobile carrier or symmetric NAT firewalls, configure a free **[Metered TURN](https://www.metered.ca/tools/openrelay/)** credential and set `TURN_URLS`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in Render Environment Variables. Credentials are returned only to authenticated users.
- **Group Call Limits (WebRTC Mesh):**
  - Strictly capped at **5 participants** per group call (attempts by a 6th user—or two users racing for the 5th seat—receive `"Call is full"`).
  - Each user can participate in **1 active call at a time** (1-to-1 and group busy states are shared), and each group supports **1 active call at a time**.
  - Because WebRTC mesh connects every peer directly (`N×(N-1)/2` peer connections, up to 10 connections per call at `N=5`), outgoing video starts capped at `480×360` and steps down (`360×270` at 3 peers, `320×240` + lower bitrate at 4–5 peers) to protect client CPU and upload bandwidth.
  - Active group call rooms live in single-worker backend memory; server sleeps or restarts drop ongoing rooms cleanly.

### Frontend on Vercel
- **Root Directory:** `frontend` (`Next.js`)
- **Environment Variables:** `NEXT_PUBLIC_API_URL`, `NEXT_PUBLIC_WS_URL` (`wss://...`), `NEXT_PUBLIC_OTP_PROVIDER`, and Firebase web variables if `firebase` OTP mode is enabled. Trigger a fresh **Redeploy** whenever `NEXT_PUBLIC_*` changes.

---

## Mocked Parts, Assumptions & Hosting Limits

1. **Simulated Encryption & Coming Soon Sections:** Message encryption is simulated (no Signal X3DH/Double Ratchet key exchange on client). Under navigation/settings, **Stories**, **Call History**, and **Linked Devices** are labeled *Coming Soon* placeholders while live 1-to-1 and group calling run directly from chat headers.
2. **Assumptions & Call Architecture Limits:** Single-node backend deployment (in-memory `ConnectionManager`, `CallCoordinator`, and `GroupCallCoordinator`); group calls use full-mesh WebRTC without an SFU media server, which intentionally limits calls to **5 participants** and requires adequate client upload bandwidth; no email/SMS fallback outside Firebase phone mode; English UI labels.
3. **Render Free Plan Reset Limit:** Render Free sleeps after ~15 minutes of inactivity (causing ~50s cold-start wakeups and temporary WebSocket disconnects handled via backoff reconnect) and uses an **ephemeral filesystem**. Every sleep restart or redeploy wipes `signal_clone.db`, `uploads/`, and `uploads_attachments/`, resetting the database cleanly to seed data. Persistent storage requires a paid Render instance + disk (outside free assignment hosting).

---

## AI Tool Usage

An AI coding assistant was used as a pair-programming tool during this assignment to help scaffold components, draft backend services/tests, refine mobile/dark-mode styling, and assemble documentation. Every change, API contract, security rule, and test suite was reviewed, executed locally, and verified with `pytest`, `tsc`, `next build`, and multi-user browser walkthroughs.
