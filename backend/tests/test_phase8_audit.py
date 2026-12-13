from contextlib import contextmanager
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker
from fastapi.testclient import TestClient

from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import Conversation, User


@contextmanager
def _setup(tmp_path):
    db_file = tmp_path / "phase8_audit.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    TestSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    with TestSession() as db:
        seed_database(db)

    def override_get_db():
        db = TestSession()
        try:
            yield db
        finally:
            db.close()

    prev_seed = settings.seed_on_startup
    prev_upload = settings.upload_dir
    settings.seed_on_startup = False
    settings.upload_dir = str(tmp_path / "uploads")
    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestSession, engine
    finally:
        settings.seed_on_startup = prev_seed
        settings.upload_dir = prev_upload
        app.dependency_overrides.clear()


def _auth(client: TestClient, identifier: str) -> tuple[dict[str, str], str]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    tok = res.json()["access_token"]
    return {"Authorization": f"Bearer {tok}"}, tok


def test_every_protected_endpoint_requires_auth(tmp_path):
    with _setup(tmp_path) as (client, _TestSession, _engine):
        protected = [
            ("GET", "/me"),
            ("PATCH", "/me"),
            ("GET", "/users/search?q=maya"),
            ("GET", "/contacts"),
            ("POST", "/contacts"),
            ("GET", "/conversations"),
            ("POST", "/conversations/direct"),
            ("POST", "/conversations/group"),
            ("GET", "/conversations/1/members"),
            ("POST", "/conversations/1/members"),
            ("DELETE", "/conversations/1/members/2"),
            ("PATCH", "/conversations/1/disappearing"),
            ("GET", "/conversations/1/messages"),
            ("POST", "/conversations/1/messages"),
            ("PUT", "/messages/1/reaction"),
            ("DELETE", "/messages/1/reaction"),
            ("GET", "/attachments/1"),
            ("GET", "/calls/ice-servers"),
            ("GET", "/calls/group-active"),
            ("GET", "/call-links"),
            ("POST", "/call-links"),
            ("GET", "/call-links/resolve/invalid-token"),
            ("DELETE", "/call-links/1"),
            ("DELETE", "/call-links/1/participants/2"),
        ]
        for method, path in protected:
            resp = client.request(method, path)
            assert resp.status_code == 401, f"{method} {path} returned {resp.status_code}"

        up = client.post("/uploads", files={"file": ("a.png", b"\x89PNG\r\n\x1a\nx", "image/png")})
        assert up.status_code == 401


def test_three_user_group_permissions_ws_and_restart_persistence(tmp_path):
    with _setup(tmp_path) as (client, TestSession, engine):
        maya_h, maya_tok = _auth(client, "maya")
        kai_h, kai_tok = _auth(client, "kai")
        paige_h, paige_tok = _auth(client, "paige")
        ben_h, ben_tok = _auth(client, "ben")

        with TestSession() as db:
            kai_id = db.scalar(select(User.id).where(User.username == "kai"))
            paige_id = db.scalar(select(User.id).where(User.username == "paige"))
            ben_id = db.scalar(select(User.id).where(User.username == "ben"))

        # 3-user group created by Maya
        grp = client.post(
            "/conversations/group",
            headers=maya_h,
            json={"name": "Audit Trio", "member_ids": [kai_id, paige_id]},
        )
        assert grp.status_code == 200
        grp_id = grp.json()["id"]

        # Outsider Ben rejected from reading, sending, reacting, members, timer, WS events
        assert client.get(f"/conversations/{grp_id}/messages", headers=ben_h).status_code == 403
        assert (
            client.post(
                f"/conversations/{grp_id}/messages",
                headers=ben_h,
                json={"client_id": "outsider-1", "type": "text", "body": "hack"},
            ).status_code
            == 403
        )
        assert client.get(f"/conversations/{grp_id}/members", headers=ben_h).status_code == 403
        assert (
            client.patch(
                f"/conversations/{grp_id}/disappearing",
                headers=ben_h,
                json={"seconds": 300},
            ).status_code
            == 403
        )

        # Maya sends message; Ben attempts WS message.read/delivered/typing (must be ignored)
        m_res = client.post(
            f"/conversations/{grp_id}/messages",
            headers=maya_h,
            json={"client_id": "trio-msg-1", "type": "text", "body": "Hello Trio"},
        )
        assert m_res.status_code == 200
        msg_id = m_res.json()["id"]

        with client.websocket_connect("/ws") as ws_ben:
            ws_ben.send_json({"type": "auth", "token": ben_tok})
            assert ws_ben.receive_json()["type"] == "auth.ok"
            ws_ben.send_json({"type": "message.read", "conversation_id": grp_id, "message_ids": [msg_id]})
            ws_ben.send_json({"type": "typing.start", "conversation_id": grp_id})

        # Verify status stayed 'sent' despite Ben's spoofed WS message.read
        maya_msgs = client.get(f"/conversations/{grp_id}/messages", headers=maya_h).json()["items"]
        target = next(m for m in maya_msgs if m["id"] == msg_id)
        assert target["status"] == "sent"

        # Non-admin Kai cannot remove Paige or add Ben
        assert client.delete(f"/conversations/{grp_id}/members/{paige_id}", headers=kai_h).status_code == 403
        assert client.post(f"/conversations/{grp_id}/members", headers=kai_h, json={"user_ids": [ben_id]}).status_code == 403

        # Admin Maya removes Paige; Paige keeps old history but cannot post or react
        rem = client.delete(f"/conversations/{grp_id}/members/{paige_id}", headers=maya_h)
        assert rem.status_code == 200
        assert len(client.get(f"/conversations/{grp_id}/messages", headers=paige_h).json()["items"]) >= 1
        assert (
            client.post(
                f"/conversations/{grp_id}/messages",
                headers=paige_h,
                json={"client_id": "removed-send-1", "type": "text", "body": "still here"},
            ).status_code
            == 403
        )
        assert client.put(f"/messages/{msg_id}/reaction", headers=paige_h, json={"emoji": "👍"}).status_code == 403

        # Re-run create_all + idempotent seed_database (simulating restart against existing DB)
        Base.metadata.create_all(bind=engine)
        with TestSession() as db:
            seed_database(db)
            conv_count = len(db.scalars(select(Conversation).where(Conversation.id == grp_id)).all())
            assert conv_count == 1


def test_patch_me_rejects_unsafe_avatar_url(tmp_path):
    with _setup(tmp_path) as (client, _TestSession, _engine):
        maya_h, _ = _auth(client, "maya")
        for bad in ("javascript:alert(1)", "data:text/html,<script>", "http://bad url with spaces"):
            res = client.patch("/me", headers=maya_h, json={"avatar_url": bad})
            assert res.status_code == 422, f"{bad} returned {res.status_code}"

        ok = client.patch("/me", headers=maya_h, json={"avatar_url": "/uploads/avatar.png"})
        assert ok.status_code == 200
