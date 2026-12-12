from contextlib import contextmanager
from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import User


@contextmanager
def _setup(tmp_path):
    db_file = tmp_path / "phase7_test.db"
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
            yield client, TestSession
    finally:
        settings.seed_on_startup = prev_seed
        settings.upload_dir = prev_upload
        app.dependency_overrides.clear()


def _auth_headers(client: TestClient, identifier: str) -> dict[str, str]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_reply_to_message_validation_and_preview(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_h = _auth_headers(client, "maya")
        kai_h = _auth_headers(client, "kai")

        with TestSession() as db:
            kai_id = db.scalar(select(User.id).where(User.username == "kai"))
            paige_id = db.scalar(select(User.id).where(User.username == "paige"))

        direct_conv = client.post("/conversations/direct", headers=maya_h, json={"user_id": kai_id}).json()
        other_conv = client.post("/conversations/direct", headers=maya_h, json={"user_id": paige_id}).json()

        first = client.post(
            f"/conversations/{direct_conv['id']}/messages",
            headers=kai_h,
            json={"client_id": "reply-parent-1", "type": "text", "body": "Parent message body"},
        )
        assert first.status_code == 200
        parent_id = first.json()["id"]

        # Valid reply includes quoted reply_to object
        reply = client.post(
            f"/conversations/{direct_conv['id']}/messages",
            headers=maya_h,
            json={
                "client_id": "reply-child-1",
                "type": "text",
                "body": "Replying right back!",
                "reply_to_id": parent_id,
            },
        )
        assert reply.status_code == 200
        body = reply.json()
        assert body["reply_to_id"] == parent_id
        assert body["reply_to"]["id"] == parent_id
        assert body["reply_to"]["body"] == "Parent message body"
        assert body["reply_to"]["sender_name"]

        # Cross-conversation reply target is rejected
        cross = client.post(
            f"/conversations/{other_conv['id']}/messages",
            headers=maya_h,
            json={
                "client_id": "reply-cross-1",
                "type": "text",
                "body": "Trying cross conv",
                "reply_to_id": parent_id,
            },
        )
        assert cross.status_code == 404

        # Non-existent target is rejected
        missing = client.post(
            f"/conversations/{direct_conv['id']}/messages",
            headers=maya_h,
            json={
                "client_id": "reply-missing-1",
                "type": "text",
                "body": "Missing ref",
                "reply_to_id": 999999,
            },
        )
        assert missing.status_code == 404


def test_reactions_single_per_user_permissions_and_ws(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_h = _auth_headers(client, "maya")
        kai_h = _auth_headers(client, "kai")
        paige_h = _auth_headers(client, "paige")
        maya_token = maya_h["Authorization"].split(" ", 1)[1]
        kai_token = kai_h["Authorization"].split(" ", 1)[1]

        with TestSession() as db:
            kai_id = db.scalar(select(User.id).where(User.username == "kai"))
            maya_id = db.scalar(select(User.id).where(User.username == "maya"))

        conv = client.post("/conversations/direct", headers=maya_h, json={"user_id": kai_id}).json()
        sent = client.post(
            f"/conversations/{conv['id']}/messages",
            headers=maya_h,
            json={"client_id": "rx-msg-1", "type": "text", "body": "React to me"},
        )
        assert sent.status_code == 200
        msg_id = sent.json()["id"]

        # Non-member rejected
        outsider = client.put(
            f"/messages/{msg_id}/reaction",
            headers=paige_h,
            json={"emoji": "❤️"},
        )
        assert outsider.status_code == 403

        # Connect WebSocket for Kai to observe live reaction.updated broadcast
        with client.websocket_connect("/ws") as ws_kai:
            ws_kai.send_json({"type": "auth", "token": kai_token})
            assert ws_kai.receive_json()["type"] == "auth.ok"

            with client.websocket_connect("/ws") as ws_maya:
                ws_maya.send_json({"type": "auth", "token": maya_token})
                assert ws_maya.receive_json()["type"] == "auth.ok"

                # Maya adds reaction
                r1 = client.put(f"/messages/{msg_id}/reaction", headers=maya_h, json={"emoji": "❤️"})
                assert r1.status_code == 200
                assert r1.json()["reactions"] == [{"emoji": "❤️", "count": 1, "user_ids": [maya_id]}]

                # Verify Kai receives reaction.updated over WS
                ev = ws_kai.receive_json()
                while ev["type"] in {"presence", "message.status"}:
                    ev = ws_kai.receive_json()
                assert ev["type"] == "reaction.updated"
                assert ev["data"]["message_id"] == msg_id
                assert ev["data"]["reactions"] == [{"emoji": "❤️", "count": 1, "user_ids": [maya_id]}]

                # Maya changes her reaction -> still max 1 reaction per user per message
                r2 = client.put(f"/messages/{msg_id}/reaction", headers=maya_h, json={"emoji": "😂"})
                assert r2.status_code == 200
                assert r2.json()["reactions"] == [{"emoji": "😂", "count": 1, "user_ids": [maya_id]}]

                # Kai also reacts with same emoji -> count 2
                r3 = client.put(f"/messages/{msg_id}/reaction", headers=kai_h, json={"emoji": "😂"})
                assert r3.status_code == 200
                assert r3.json()["reactions"][0]["count"] == 2
                assert set(r3.json()["reactions"][0]["user_ids"]) == {maya_id, kai_id}

                # Delete reaction removes only Maya's reaction
                d1 = client.delete(f"/messages/{msg_id}/reaction", headers=maya_h)
                assert d1.status_code == 200
                assert d1.json()["reactions"] == [{"emoji": "😂", "count": 1, "user_ids": [kai_id]}]


def test_attachment_validation_limits_and_members_only_download(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_h = _auth_headers(client, "maya")
        kai_h = _auth_headers(client, "kai")
        paige_h = _auth_headers(client, "paige")

        with TestSession() as db:
            kai_id = db.scalar(select(User.id).where(User.username == "kai"))

        conv = client.post("/conversations/direct", headers=maya_h, json={"user_id": kai_id}).json()

        # Reject spoofed PNG (HTML bytes with image/png mime)
        spoofed = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("evil.png", b"<html><script>alert(1)</script></html>", "image/png")},
        )
        assert spoofed.status_code == 400

        # Reject SVG/HTML outright
        svg = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("vec.svg", b"<svg></svg>", "image/svg+xml")},
        )
        assert svg.status_code == 400

        # Reject image > 5 MB
        big_png = b"\x89PNG\r\n\x1a\n" + (b"0" * (5 * 1024 * 1024 + 16))
        oversized_img = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("huge.png", big_png, "image/png")},
        )
        assert oversized_img.status_code == 413

        # Reject document > 10 MB
        big_pdf = b"%PDF-1.4\n" + (b"0" * (10 * 1024 * 1024 + 16))
        oversized_file = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("huge.pdf", big_pdf, "application/pdf")},
        )
        assert oversized_file.status_code == 413

        # Valid 1 KB PDF upload (allowed up to 10 MB)
        up = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("notes.pdf", b"%PDF-1.4\n%ok\n", "application/pdf")},
        )
        assert up.status_code == 200
        up_json = up.json()
        assert up_json["kind"] == "file"
        assert up_json["upload_key"]
        assert up_json["url"] == ""

        # Attach using another user's upload_key must fail
        hijack = client.post(
            f"/conversations/{conv['id']}/messages",
            headers=kai_h,
            json={
                "client_id": "att-hijack-1",
                "type": "file",
                "body": "",
                "attachment": {"upload_key": up_json["upload_key"], "file_name": "notes.pdf"},
            },
        )
        assert hijack.status_code == 400

        # Valid attachment message without text caption
        sent = client.post(
            f"/conversations/{conv['id']}/messages",
            headers=maya_h,
            json={
                "client_id": "att-ok-1",
                "type": "file",
                "body": "",
                "attachment": {"upload_key": up_json["upload_key"], "file_name": "notes.pdf"},
            },
        )
        assert sent.status_code == 200
        data = sent.json()
        assert data["type"] == "file"
        assert len(data["attachments"]) == 1
        att_url = data["attachments"][0]["url"]
        assert att_url.startswith("/attachments/")

        # Unauthenticated download rejected
        assert client.get(att_url).status_code == 401
        # Non-member rejected
        assert client.get(att_url, headers=paige_h).status_code == 403
        # Member downloads cleanly with nosniff header
        dl = client.get(att_url, headers=kai_h)
        assert dl.status_code == 200
        assert dl.content == b"%PDF-1.4\n%ok\n"
        assert dl.headers.get("x-content-type-options") == "nosniff"


def test_disappearing_messages_server_enforced(tmp_path):
    from app.models import Message

    with _setup(tmp_path) as (client, TestSession):
        maya_h = _auth_headers(client, "maya")
        kai_h = _auth_headers(client, "kai")

        with TestSession() as db:
            kai_id = db.scalar(select(User.id).where(User.username == "kai"))

        # Group permission check: non-admin rejected, admin allowed
        grp = client.post(
            "/conversations/group",
            headers=maya_h,
            json={"name": "Ephemeral Group", "member_ids": [kai_id]},
        ).json()
        assert (
            client.patch(
                f"/conversations/{grp['id']}/disappearing",
                headers=kai_h,
                json={"seconds": 30},
            ).status_code
            == 403
        )
        assert (
            client.patch(
                f"/conversations/{grp['id']}/disappearing",
                headers=maya_h,
                json={"seconds": 42},
            ).status_code
            == 422
        )

        # Enable 30s disappearing messages on direct chat
        direct_conv = client.post(
            "/conversations/direct", headers=maya_h, json={"user_id": kai_id}
        ).json()
        timer_res = client.patch(
            f"/conversations/{direct_conv['id']}/disappearing",
            headers=maya_h,
            json={"seconds": 30},
        )
        assert timer_res.status_code == 200
        assert timer_res.json()["disappearing_seconds"] == 30

        # Upload and send disappearing attachment + text message
        up = client.post(
            "/uploads?kind=attachment",
            headers=maya_h,
            files={"file": ("secret.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        ).json()
        exp_msg = client.post(
            f"/conversations/{direct_conv['id']}/messages",
            headers=maya_h,
            json={
                "client_id": "disappear-1",
                "type": "image",
                "body": "Self destruct soon",
                "attachment": {"upload_key": up["upload_key"], "file_name": "secret.png"},
            },
        )
        assert exp_msg.status_code == 200
        exp_data = exp_msg.json()
        assert exp_data["expires_at"] is not None
        att_url = exp_data["attachments"][0]["url"]

        # Send reply referencing disappearing message while alive
        reply_res = client.post(
            f"/conversations/{direct_conv['id']}/messages",
            headers=kai_h,
            json={
                "client_id": "disappear-reply-1",
                "type": "text",
                "body": "Saw it before expiry",
                "reply_to_id": exp_data["id"],
            },
        )
        assert reply_res.status_code == 200
        assert reply_res.json()["reply_to"] is not None

        # Simulate server-side time passing beyond expires_at
        with TestSession() as db:
            db_msg = db.get(Message, exp_data["id"])
            db_msg.expires_at = datetime.now(timezone.utc) - timedelta(seconds=5)
            db.commit()

        # Server omits expired message from history, sidebar preview, unread, reply_to, reactions, attachment download
        history = client.get(f"/conversations/{direct_conv['id']}/messages", headers=kai_h).json()
        assert all(m["id"] != exp_data["id"] for m in history["items"])
        reply_item = next(m for m in history["items"] if m["id"] == reply_res.json()["id"])
        assert reply_item["reply_to"] is None

        convs_kai = client.get("/conversations", headers=kai_h).json()
        direct_row = next(c for c in convs_kai if c["id"] == direct_conv["id"])
        assert direct_row["last_message"]["id"] != exp_data["id"]

        assert (
            client.put(
                f"/messages/{exp_data['id']}/reaction",
                headers=kai_h,
                json={"emoji": "❤️"},
            ).status_code
            == 404
        )
        assert client.get(att_url, headers=kai_h).status_code == 404



