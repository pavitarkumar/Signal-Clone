# Signal Clone: Build Specification

You are building a functional clone of Signal Messenger for an SDE fullstack assignment.
Follow this file exactly. Build one phase at a time, then stop and wait for my review.

## 1. Stack
- Frontend: Next.js (App Router), TypeScript, Tailwind CSS, Zustand, lucide-react
- Backend: FastAPI, SQLAlchemy 2, Pydantic 2, SQLite
- Real-time: native FastAPI WebSockets
- Tests: pytest for the backend
- Deploy: Vercel (frontend), Render or Railway (backend)

## 2. Folder structure
```
signal-clone/
├── README.md
├── SPEC.md
├── .gitignore
├── backend/
│   ├── requirements.txt
│   ├── .env.example
│   ├── app/
│   │   ├── main.py              # app, CORS, router registration
│   │   ├── core/                # config.py, security.py, deps.py
│   │   ├── db/                  # session.py, base.py, seed.py
│   │   ├── models/              # user, contact, conversation, message
│   │   ├── schemas/             # request and response models
│   │   ├── api/routes/          # auth, users, contacts, conversations, messages, uploads
│   │   ├── services/            # business logic, no HTTP code here
│   │   └── realtime/            # manager.py, events.py, ws.py
│   └── tests/
└── frontend/
    ├── .env.example
    └── src/
        ├── app/                 # (auth)/login, (auth)/verify, (auth)/profile, (main)/chats
        ├── components/
        │   ├── layout/          # NavRail, Sidebar, ChatPane
        │   ├── chat-list/       # ConversationItem, SearchBar
        │   ├── chat/            # ChatHeader, MessageList, MessageBubble, Composer,
        │   │                    # TypingIndicator, StatusTicks
        │   ├── group/           # NewGroupModal, GroupInfoPanel
        │   ├── settings/
        │   └── ui/              # Avatar, Button, Modal, Toast, Input
        ├── hooks/               # useSocket, useShortcuts
        ├── store/               # auth, conversations, messages
        ├── lib/                 # api.ts, socket.ts, format.ts
        └── types/
```

## 3. Database schema
| Table | Columns |
|---|---|
| users | id, phone (unique, nullable), username (unique, nullable), display_name, avatar_url, about, last_seen_at, created_at |
| sessions | id, user_id FK, token_hash (unique), expires_at |
| contacts | owner_id FK, contact_id FK, nickname, created_at; PK (owner_id, contact_id) |
| conversations | id, type (direct/group), name, avatar_url, direct_key (unique, nullable), disappearing_seconds, created_by FK, updated_at |
| conversation_members | conversation_id FK, user_id FK, role (admin/member), joined_at, left_at; PK (conversation_id, user_id) |
| messages | id, conversation_id FK, sender_id FK, client_id, type, body, reply_to_id FK, created_at, expires_at; UNIQUE (sender_id, client_id) |
| message_receipts | message_id FK, user_id FK, delivered_at, read_at; PK (message_id, user_id) |
| reactions | message_id FK, user_id FK, emoji; PK (message_id, user_id) |
| attachments | id, message_id FK, file_name, mime_type, size, url |

Indexes: messages (conversation_id, id), conversation_members (user_id).
`direct_key` is "smallerUserId:largerUserId", which prevents duplicate direct chats.

## 4. API
- Auth: POST /auth/request-otp, /auth/verify-otp (one field for phone number or username; mock fixed OTP 123456, no SMS/email), /auth/logout; GET and PATCH /me
- Auth transport: Bearer token stored hashed in `sessions` with expiry, kept in `localStorage` on frontend.
- Contacts: GET /contacts, POST /contacts, GET /users/search?q=
- Conversations: GET /conversations, POST /conversations/direct, POST /conversations/group (creator is admin; name required)
- Members: GET, POST /conversations/{id}/members (admin only); DELETE /conversations/{id}/members/{userId} (admin removes others; any active member can leave self; if last admin leaves, oldest active member is promoted)
- Messages: GET /conversations/{id}/messages?before=&limit=, POST /conversations/{id}/messages
- Reactions: PUT and DELETE /messages/{id}/reaction (one per user per message, in `api/routes/messages.py`)
- Uploads: POST /uploads
- WebSocket: /ws
  - Auth: client sends Bearer token as the first WebSocket message (not in the URL)
  - Client sends: auth, typing.start, typing.stop, message.delivered, message.read
  - Server sends: message.new, message.status, typing, presence, conversation.updated, group.updated, reaction.updated

## 5. Rules
- Status flow: sending (client only), sent (saved), delivered (all recipients received), read (all recipients read).
- The client creates a client_id and shows the message at once, then replaces it with the server copy.
- On reconnect, refetch conversations and missed messages.
- Check membership on every conversation endpoint and socket event. Only admins add or remove other members; any active member may leave.
- A removed member cannot send and stops receiving new messages or events, but can read old history up to `left_at`. New/re-added members see messages only from `joined_at`.
- Encryption is simulated. Say so in the UI and README. Never claim real end-to-end encryption.
- No secrets in Git. Keep routes thin and logic in services. Avoid files over about 200 lines.

## 6. UI: match Signal Desktop & mobile screenshots, light theme first
The goal is to look like Signal. Do not invent a new design or use dashboard cards.
If any screenshot in `docs/reference/` disagrees with this section, follow the screenshot.

Layout (CSS grid, full height): `grid-template-columns: 72px 320px 1fr`
1. Nav rail: Chats, Calls, Stories, then Settings and profile avatar at the bottom
2. Sidebar: "Chats" title, compose button, rounded search, filter, conversation rows
3. Chat pane: header (avatar, name, call icons, menu), messages, composer

Design tokens (starting values; compare with screenshots and adjust):
- Accent #2C6BED, window background #FFFFFF, sidebar #F6F6F6
- Primary text #1B1B1B, secondary text #5E5E5E, divider #E5E5E5
- Outgoing bubble: accent with white text. Incoming bubble: #E9E9E9 with dark text
- Font: Inter or system UI, 14px base
- Bubbles: 18px radius, tighter corners within a group from the same sender

Details: date separators, time and ticks inside the bubble, colored sender names in groups,
unread badge, typing dots, round avatars with initials fallback, empty state, toasts.

Ticks: dashed circle (sending), one check circle (sent), two check circles (delivered),
two filled check circles (read).

Responsive: below 768px show either the list or the chat, with a back button.
Dark mode: use CSS variables from the start.

## 7. Placeholders
Calls, Stories, Linked devices: "Coming Soon". Settings: Privacy, Notifications, Appearance.

## 8. Seed data
At least 8 users, 6 direct chats, 3 groups and 100 messages with mixed statuses and unread counts.
Seed only when the database is empty. Provide two documented demo logins.

## 9. Phases
1. Scaffold both apps, models, seed script, health check
2. Auth, onboarding, session persistence
3. Three-column layout with real data from the API
4. Real-time direct messaging, receipts, typing, presence
5. Groups and admin controls
6. Search, contacts, settings, toasts
7. Bonus: reply, reactions, attachments, disappearing messages, dark mode, shortcuts
8. Tests, README, deployment

After each phase: run it, fix errors, list the files changed, explain the key decisions
in simple words, and suggest a commit message. Then stop.
