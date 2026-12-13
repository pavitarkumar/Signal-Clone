# Signal Clone — Build Progress

Source of truth: [SPEC.md](./SPEC.md)

Status legend:
- `[ ]` pending
- `[~]` in progress
- `[x]` done and tested
- `[!]` blocked or broken

## Summary

| Phase | Name | Done | Total | Percent |
|---|---|---|---|---|
| Phase 1 | Scaffold both apps, models, seed script, health check | 6 | 6 | 100% |
| Phase 2 | Auth, onboarding, session persistence | 4 | 4 | 100% |
| Phase 3 | Three-column layout with real data from the API | 4 | 4 | 100% |
| Phase 4 | Real-time direct messaging, receipts, typing, presence | 5 | 5 | 100% |
| Phase 5 | Groups and admin controls | 3 | 3 | 100% |
| Phase 6 | Search, contacts, settings, toasts | 4 | 4 | 100% |
| Phase 7 | Bonus: reply, reactions, attachments, disappearing messages, dark mode, shortcuts | 5 | 5 | 100% |
| Phase 8 | Tests, README, deployment | 4 | 4 | 100% |
| **Total** | **All Phases** | **35** | **35** | **100%** |

---

## Phase 1: Scaffold both apps, models, seed script, health check
- [x] **P1.1** Create root `.gitignore`, `backend/.env.example`, `frontend/.env.example`, and the folder structure defined in `SPEC.md`.
- [x] **P1.2** Scaffold FastAPI backend (`requirements.txt`, `app/main.py`, `app/core/config.py`, `app/core/security.py`, `app/core/deps.py`, `app/db/session.py`, `app/db/base.py`) with CORS and health check endpoint.
- [x] **P1.3** Implement SQLAlchemy 2 models (`users`, `sessions`, `contacts`, `conversations`, `conversation_members`, `messages`, `message_receipts`, `reactions`, `attachments`) with exact schema, `direct_key`, `UNIQUE(sender_id, client_id)`, and required indexes.
- [x] **P1.4** Implement idempotent `app/db/seed.py` (seeds only when DB is empty: >=8 users, >=6 direct chats, >=3 groups, >=100 messages with mixed statuses and unread counts, plus 2 documented demo logins).
- [x] **P1.5** Scaffold Next.js App Router frontend with TypeScript, Tailwind CSS, Zustand, `lucide-react`, CSS variables for light/dark themes, and Inter/system UI 14px base styling.
- [x] **P1.6** Run and verify backend health check, SQLite table creation + seed counts, and frontend dev server startup.

## Phase 2: Auth, onboarding, session persistence
- [x] **P2.1** Implement backend auth schemas, service, and routes (`POST /auth/request-otp`, `POST /auth/verify-otp` with fixed OTP `123456`, `POST /auth/logout`, `GET /me`, `PATCH /me`) backed by `sessions` (`token_hash`, `expires_at`).
- [x] **P2.2** Implement frontend API client (`src/lib/api.ts`), auth Zustand store (`src/store/auth.ts`), and session persistence / protected route handling.
- [x] **P2.3** Build `(auth)/login`, `(auth)/verify`, and `(auth)/profile` pages with demo login support and clear simulated-encryption notice.
- [x] **P2.4** Test full auth & onboarding flow (request OTP, verify `123456`, update profile, page reload persistence, logout).

## Phase 3: Three-column layout with real data from the API
- [x] **P3.1** Implement backend conversation/message read endpoints (`GET /conversations`, `POST /conversations/direct` with `direct_key`, `GET /conversations/{id}/messages?before=&limit=`) enforcing membership checks.
- [x] **P3.2** Implement frontend types (`src/types/`), formatting utilities (`src/lib/format.ts`), and Zustand stores (`conversations`, `messages`).
- [x] **P3.3** Build Signal Desktop three-column layout (`grid-template-columns: 72px 320px 1fr`): `NavRail`, `Sidebar` (`ConversationItem`, `SearchBar`, filter, compose), `ChatPane` (`ChatHeader`, `MessageList`, `MessageBubble`, date separators, empty state), and `<768px` responsive back navigation.
- [x] **P3.4** Wire UI to real API data and verify seeded chats, unread badges, message groups/radii, and cursor pagination.

## Phase 4: Real-time direct messaging, receipts, typing, presence
- [x] **P4.1** Implement `POST /conversations/{id}/messages` with `client_id` idempotency (`UNIQUE(sender_id, client_id)`) and `message_receipts` creation.
- [x] **P4.2** Implement backend WebSocket hub (`/ws`, `realtime/manager.py`, `events.py`, `ws.py`) with membership validation for client events (`typing.start`, `typing.stop`, `message.delivered`, `message.read`) and server broadcasts (`message.new`, `message.status`, `typing`, `presence`, `conversation.updated`).
- [x] **P4.3** Implement frontend socket client (`src/lib/socket.ts`) and `useSocket` hook with reconnect recovery (refetch conversations and missed messages).
- [x] **P4.4** Implement `Composer`, optimistic client sending (`client_id` -> server copy replacement), `StatusTicks` (sending, sent, delivered, read), `TypingIndicator`, and presence status.
- [x] **P4.5** Test real-time messaging, receipts progression, typing dots, online/last-seen presence, and reconnect sync across two concurrent sessions.

## Phase 5: Groups and admin controls
- [x] **P5.1** Implement backend group & member endpoints (`POST /conversations/group`, `GET /conversations/{id}/members`, `POST /conversations/{id}/members`, `DELETE /conversations/{id}/members/{userId}`) with admin-only add/remove checks and socket removal enforcement.
- [x] **P5.2** Implement frontend `NewGroupModal`, `GroupInfoPanel`, colored sender names in group bubbles, and admin member controls.
- [x] **P5.3** Test group creation, multi-recipient delivery/read aggregation, admin-only permissions, and verification that removed members stop receiving new messages.

## Phase 6: Search, contacts, settings, toasts
- [x] **P6.1** Implement backend contacts & user search endpoints (`GET /contacts`, `POST /contacts`, `GET /users/search?q=`).
- [x] **P6.2** Implement frontend `SearchBar` filtering, contact discovery/add flow, new direct chat creation, and `Toast` notifications (`src/components/ui/Toast`, wired to `toastAlerts` setting).
- [x] **P6.3** Build placeholder sections (`Calls`, `Stories`, `Linked devices` -> "Coming Soon") and `Settings` panels (`Privacy`, `Notifications`, `Appearance`, `compactDensity`, simulated-encryption disclosure).
- [x] **P6.4** Test contacts, search, settings persistence, placeholders, and toast feedback (`pytest`, `tsc`, `next build`, and browser verification passed).

## Phase 7: Bonus: reply, reactions, attachments, disappearing messages, dark mode, shortcuts
- [x] **P7.1** Implement message replies (`reply_to_id`, quoted preview, server conversation validation) and emoji reactions (`PUT`/`DELETE /messages/{id}/reaction`, `reaction.updated` WS sync, `ReactionBar`).
- [x] **P7.2** Implement file/image uploads (`POST /uploads?kind=attachment`, 5 MB image / 10 MB file + magic-byte checks, unmounted private storage, Bearer-authenticated `GET /attachments/{id}` members-only download, `AttachmentView`).
- [x] **P7.3** Implement disappearing messages (`PATCH /conversations/{id}/disappearing` admin-enforced in groups, `expires_at` SQL filtering across messages/previews/unread/replies/reactions/attachments, live UI expiry cleanup).
- [x] **P7.4** Implement dark mode toggle (via CSS variables, `data-theme="dark"`) and keyboard shortcuts (`src/hooks/useShortcuts.ts`, `ShortcutsModal`).
- [x] **P7.5** Test replies, reactions, attachments, disappearing messages, dark mode, and keyboard shortcuts (`pytest` API/WS + `tsc` + `next build` + single-browser desktop/390px dark/light verification passed).

## Phase 8: Tests, README, deployment
- [x] **P8.1** Write and run `pytest` test suite (`53` tests across `backend/tests/`) covering auth, Firebase token mock, calls/ICE, group calls, call links, contacts, direct & 3-user group chats, admin checks, receipts, idempotency, WebSockets, replies, reactions, attachments, disappearing messages, `avatar_url` validation, and endpoint permission matrix.
- [x] **P8.2** Verify frontend TypeScript check (`tsc --noEmit`) and production build (`npm run build`).
- [x] **P8.3** Write `README.md` (live URLs, Swagger `/docs`, demo screenshots, setup, architecture & database Mermaid diagrams, API/WS overview, demo credentials, OTP modes, TURN setup, simulated-encryption note, Render free reset limits, known limitations, AI disclosure).
- [x] **P8.4** Run full regression audit, verify git cleanliness, merge to `main`, and push for Vercel/Render live deployment.

---

## UI notes (from `docs/reference/` screenshots)
- **Desktop Chat (`desktop ui.png`)**:
  - **Layout**: Three-column grid (`72px` nav rail, `320px` sidebar, `1fr` chat pane).
  - **Nav Rail**: `#F6F6F6` background, top hamburger icon (`≡`), Chats (active rounded-square `#E2E2E2` pill with red unread badge), Calls (phone), Stories (cards with red badge). Bottom of rail (Settings/profile avatar) is cropped out of this screenshot.
  - **Sidebar**: Bold `"Chats"` title on left; compose (`square-pen`) & `...` menu on right; rounded pill search input (`#ECECEC`) with filter-lines icon beside it; `44px` circular avatars, bold names, preview snippets (`Sender: ...` in groups, thumbnail + `Photo`/`GIF`/`Sticker`), right-aligned short timestamp (`1m`, `2:30 PM`, `Tue`) above blue unread count circle (`#2C6BED`) or double-check circle ticks; selected row uses rounded gray highlight pill (`#E2E2E2`) with horizontal inset.
  - **Chat Pane**: White `#FFFFFF` background; header with avatar + bold name on left and video, search, `...` icons on right. Incoming bubbles `#EAEAEA` with dark text `#1B1B1B`, `18px` radius; group incoming messages show small circular avatar to bottom-left and colored sender name inside bubble top (`purple`, `ochre`, `red`). Outgoing bubbles Signal blue (`#1D63ED` / `#2C6BED`) with white text, inline timestamp + double check-circle ticks at bottom-right. Reaction chips (`👍 3`, `🙌`) sit as small white rounded pills overlapping bottom-left of bubbles. **Unclear/cropped**: the bottom message composer and bottom nav rail are cropped off in `desktop ui.png`, so composer styling follows Signal Desktop conventions and `SPEC.md`.
- **Desktop Settings (`desktop setting functions.jpeg`)**:
  - Photo of a dark-mode desktop monitor (some screen glare; items below `Backups` scroll below frame).
  - Nav rail keeps bottom Settings gear active in a rounded square. Left settings list shows `"Settings"` title, top Profile card (avatar + display name + phone), `Account`, `Donate to Signal`, divider, `General`, `Appearance`, `Chats`, `Calls` (hovered/selected pill), `Notifications`, `Privacy`, `Data usage`, `Backups`. Right detail pane shows `"Profile"` centered header, large avatar + `"Edit photo"` pill, rounded grouped cards for Name/About and `@ Username` with muted helper text below.
- **Mobile Auth — Identifier / Phone (`phonescreen ui phone no screen.jpeg`)**:
  - White `#FFFFFF` background, top-right `⋮` menu, large `"Phone number"` heading, muted subtitle, clean outlined input (adapted to one input for phone number or username per Decision 3), bottom-right pill `"Next"` button (`#DCE4F9` / `#2C6BED`).
- **Mobile Auth — OTP (`phone otp verification.jpeg`)**:
  - White background, `"Verification code"` heading, `"Enter the code we sent to ..."` subtitle, blue `"Wrong number?"` link, 6 separate soft-gray (`#EAECEF`) rounded-square digit boxes grouped `3 - 3` (`XXX - XXX`), centered blue spinner, bottom `"Resend Code"` and `"Call me"` muted actions.
- **Mobile Main (`phone inside app ui.jpeg`)**:
  - Below `768px`: Top app bar with small circular profile avatar, `"Signal"` title, search icon, `⋮` menu; centered empty state (`"No chats yet. Get started by messaging a friend."`); bottom-right stacked rounded-square FABs (camera above light-blue-tinted compose pencil); bottom 3-tab navigation bar (`Chats` with active `#DCE3F9` pill, `Calls`, `Stories`).

## Known issues
- `python` on `PATH` resolves first to the WindowsApps alias (`C:\Users\Pavitar Kumar\AppData\Local\Microsoft\WindowsApps\python.exe`), which fails in this shell. Always use `C:\Users\Pavitar Kumar\AppData\Local\Python\bin\python.exe` (Python 3.14.6) to create/run `backend/.venv`.
- In `desktop ui.png`, the bottom composer and bottom of the nav rail are cropped out; in `desktop setting functions.jpeg`, settings rows below `Backups` are scrolled/cropped out and screen glare slightly softens fine borders.
- **Git history / repo audit note**: Replaced prior seeded demo number with fake demo number `+919999900001` in tracked files (`backend/app/db/seed.py`, `README.md`, `backend/tests/`, `login/page.tsx`) without rewriting prior git history (`264e766`–`fc6f863`); test fixture string `signal-clone-e0251` appears in mocked auth tests (`test_firebase_auth.py`). No `.env`, `.db`, `docs/reference/` screenshots, private secrets, or Metered TURN passwords appear in tracked files or git history.
- **Dependency & Rate-Limit Notes**: `npm audit` reports a transitive advisory in `postcss <=8.5.22` via `next@15.5.29` (fix requires breaking Next 16 upgrade); `pip-audit` is not bundled in `.venv`; `/auth/*` and `/uploads` do not enforce dedicated per-IP throttling in local/mock mode.
- **Multi-Device Live Test Note**: Physical multi-lens phone camera switching, real cellular TURN relay, and concurrent 2-phone WebRTC spotlight/swap behavior are not testable inside single-context headless browser automation and should be verified on the live deployment with two physical phones.

## Decisions made
- `SPEC.md` is the single source of truth for folder structure, SQLite/SQLAlchemy 2 schema, REST/WS APIs, design tokens, and phased execution; when `docs/reference/` screenshots differ visually from `SPEC.md` Section 6, follow the screenshots.
- **Python**: Create `backend/.venv` using `C:\Users\Pavitar Kumar\AppData\Local\Python\bin\python.exe` (Python 3.14.6), pin package versions that install and pass, and ask before installing another Python.
- **Auth**: Bearer token stored hashed (`token_hash`) in `sessions` with `expires_at`, persisted in `localStorage` on the frontend. For WebSocket (`/ws`), send the token as the first JSON message after connecting, never in the URL.
- **Login**: Single input field accepting either phone number or username; mock fixed OTP `123456` with no real SMS or email.
- **Reactions**: `PUT /messages/{id}/reaction` and `DELETE /messages/{id}/reaction` (one reaction per user per message), broadcasting `reaction.updated`, implemented in `api/routes/messages.py`.
- Use CSS custom properties (variables) from Phase 1 so light theme is default and Phase 7 dark mode requires zero refactor.
- Keep route handlers thin and isolate business logic inside `backend/app/services/`.
- **Groups & Permissions (Phase 5)**: Separate history-read checks (`ensure_member_history_access`, enforcing `joined_at <= created_at <= left_at`) from active-member write/WS checks (`ensure_active_member`, `left_at IS NULL`) and admin checks (`ensure_group_admin`, `role == "admin"`). Added `GET /users/search?q=` early so `NewGroupModal` and `GroupInfoPanel` search real database users.
- **Branding & Theme (`Relay`)**: Rebranded visible app UI to **Relay** using `RelayLogo` (`public/relay-logo-light.jpg` and `public/relay-logo-dark.jpg`), zero-FOUC theme initialization in `layout.tsx`, CSS custom properties (`light` / `dark` / `system`) in `globals.css` + `store/settings.ts`, and quick theme toggle buttons in `NavRail` and mobile `Sidebar`.

## Next task
- Final live verification with two physical phones on the deployed Vercel + Render URL before submission.
