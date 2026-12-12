# Signal-Clone

A functional Signal Messenger clone built with Next.js (App Router, TypeScript, Tailwind CSS, Zustand), FastAPI, SQLAlchemy 2, SQLite, and native FastAPI WebSockets.

> **Student assignment demo inspired by Signal. Not affiliated with Signal. Do not enter sensitive information.**
>
> Encryption is **simulated** for this assignment, and OTP verification uses a fixed mock code (`123456`) with no SMS or email delivery.

---

## Demo Accounts

When the database starts empty, it seeds 9 users, 7 direct chats, 3 groups (`Roommates`, `Family`, `Weekend Builders`), and 128 messages.

| User | Phone | Username | Mock OTP |
|---|---|---|---|
| **Pavitar** | `+919306604268` | `pavitar` | `123456` |
| **Maya Johnson** | `+14155550101` | `maya` | `123456` |

*(You can also sign in with any seeded username such as `kai`, `paige`, or create a new user with OTP `123456`.)*

---

## Local Development

### 1. Backend (FastAPI)
```powershell
cd backend
# Create venv with Python 3.14 (pinned in backend/.python-version)
python -m venv .venv
.venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env
.venv\Scripts\python.exe -m uvicorn app.main:app --reload --port 8000
```
Health check: `http://127.0.0.1:8000/health`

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
App URL: `http://localhost:3000`

---

## Early Test Deployment (Render + Vercel)

### Backend on Render (Single Instance)
- **Root Directory:** `backend`
- **Python Version:** `3.14` (pinned via `backend/.python-version`; you may also set `PYTHON_VERSION=3.14.10`)
- **Build Command:** `pip install -r requirements.txt`
- **Start Command:** `uvicorn app.main:app --host 0.0.0.0 --port $PORT`
  - **Important:** Run a **single backend instance and single uvicorn worker** (no `--workers` flag), because active WebSocket connections (`ConnectionManager`) are stored in process memory.
- **Health Check Path:** `/health`
- **Environment Variables:**
  - `ENV=production`
  - `DATABASE_URL=sqlite:///./signal_clone.db`
  - `CORS_ORIGINS=https://your-vercel-app.vercel.app` *(comma-separated, no trailing slashes)*
  - `SEED_ON_STARTUP=true` *(creates tables and seeds only if DB is empty)*
  - `UPLOAD_DIR=uploads`
  - `MAX_UPLOAD_MB=10`
  - `SESSION_TTL_HOURS=168`
  - Optional WebRTC TURN (only needed for strict symmetric NATs; STUN is enabled by default):
    - `STUN_URLS=stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302`
    - `TURN_URLS=` / `TURN_USERNAME=` / `TURN_CREDENTIAL=`

### 1-to-1 Voice & Video Calls (WebRTC + Free/Cheap TURN Setup)
- **Signaling:** Handled over `/ws` (`call.invite`, `call.accept`, `call.reject`, `call.offer`, `call.answer`, `call.ice`, `call.end`, `call.busy`) strictly between two active members of a direct chat (no group calls).
- **STUN by default:** `GET /calls/ice-servers` (Bearer-authenticated) returns public Google STUN servers out of the box, which covers local testing and most residential/mobile networks.
- **Recommended Free / Low-Cost TURN Provider (for strict firewall/NAT networks):**
  - **[Metered.ca Open Relay / Free Tier](https://www.metered.ca/tools/openrelay/)** (50 GB/month free) or **[Cloudflare Calls TURN](https://developers.cloudflare.com/calls/turn/)**.
  - **Setup steps (Metered):**
    1. Create a free Metered account -> **TURN Servers -> Add Credential**.
    2. Copy the TURN URL (`turn:global.relay.metered.ca:80,turn:global.relay.metered.ca:443?transport=tcp`), `username`, and `password`.
    3. Set `TURN_URLS`, `TURN_USERNAME`, and `TURN_CREDENTIAL` in Render -> Environment (or `backend/.env` locally) — credentials are served only to logged-in users via `GET /calls/ice-servers`.

### Frontend on Vercel
- **Root Directory:** `frontend`
- **Framework Preset:** `Next.js`
- **Environment Variables:**
  - `NEXT_PUBLIC_API_URL=https://your-render-service.onrender.com`
  - `NEXT_PUBLIC_WS_URL=wss://your-render-service.onrender.com/ws`
  - *(Next.js inlines `NEXT_PUBLIC_*` variables at build time — always trigger a **Redeploy** after editing them.)*

---

## Free Plan Limits (Important)

If you deploy using **Render Free** and **Vercel Hobby**:
1. **Server Sleep & Cold Starts (~15 min inactivity):** Render Free web services automatically spin down after 15 minutes with no inbound HTTP or WebSocket traffic. The first request after sleep takes ~50–60 seconds to wake the backend up, and idle WebSocket connections drop (the frontend automatically reconnects with backoff once the server wakes).
2. **Ephemeral Filesystem (Restarts & Redeploys Reset Data):** Render Free web services have no persistent disk. Whenever the service sleeps, restarts, or redeploys, the local SQLite file (`signal_clone.db`) and uploaded files/avatars in `uploads/` are wiped and **reset back to the seed data** on startup (`SEED_ON_STARTUP=true`). Any newly registered accounts, messages, or uploaded avatars from earlier sessions will not survive restarts or redeploys on the free plan (keeping a Persistent Disk on Render requires Starter \$7/mo + Disk \$0.25/mo).
3. **Single Instance / In-Memory Sockets:** WebSocket connections live in Python memory on a single instance (`1` worker). Do not scale horizontally across multiple instances or workers without adding an external pub/sub broker (like Redis).
