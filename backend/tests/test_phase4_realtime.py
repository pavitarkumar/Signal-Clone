from contextlib import contextmanager
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker
from starlette.websockets import WebSocketDisconnect

from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import Conversation, Message, MessageReceipt, User
from app.realtime.manager import manager


@contextmanager
def _setup(tmp_path):
    manager._connections.clear()
    db_file = tmp_path / "phase4_test.db"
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
    settings.seed_on_startup = False
    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestSession
    finally:
        settings.seed_on_startup = prev_seed
        manager._connections.clear()
        app.dependency_overrides.clear()


def _login(client: TestClient, identifier: str) -> tuple[str, int]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    body = res.json()
    return body["access_token"], body["user"]["id"]


def _recv_event(ws, event_type: str, predicate=None, max_reads: int = 25):
    for _ in range(max_reads):
        ev = ws.receive_json()
        if ev.get("type") == event_type and (predicate is None or predicate(ev["data"])):
            return ev
    raise AssertionError(f"Did not receive event {event_type}")


def test_duplicate_client_id_idempotent(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        token, pavitar_id = _login(client, "pavitar")
        headers = {"Authorization": f"Bearer {token}"}
        convs = client.get("/conversations", headers=headers).json()
        maya_chat = next(c for c in convs if c["title"] == "Maya Johnson")

        payload = {"client_id": "cli-dedup-001", "type": "text", "body": "Hello Maya!"}
        r1 = client.post(f"/conversations/{maya_chat['id']}/messages", headers=headers, json=payload)
        r2 = client.post(f"/conversations/{maya_chat['id']}/messages", headers=headers, json=payload)

        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.json()["id"] == r2.json()["id"]
        assert r1.json()["status"] == "sent"

        with TestSession() as db:
            msg_count = db.scalar(
                select(func.count(Message.id)).where(
                    Message.sender_id == pavitar_id,
                    Message.client_id == "cli-dedup-001",
                )
            )
            receipt_count = db.scalar(
                select(func.count(MessageReceipt.message_id)).where(
                    MessageReceipt.message_id == r1.json()["id"]
                )
            )
        assert msg_count == 1
        assert receipt_count == 1


def test_non_member_rejected_on_post(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        ben_token, _ = _login(client, "ben")
        with TestSession() as db:
            roommates = db.scalar(select(Conversation).where(Conversation.name == "Roommates"))

        res = client.post(
            f"/conversations/{roommates.id}/messages",
            headers={"Authorization": f"Bearer {ben_token}"},
            json={"client_id": "intruder-1", "type": "text", "body": "Let me in"},
        )
        assert res.status_code == 403


def test_bad_socket_token_rejected(tmp_path):
    with _setup(tmp_path) as (client, _):
        with client.websocket_connect("/ws") as ws:
            ws.send_json({"type": "auth", "token": "invalid-token-xyz"})
            err = ws.receive_json()
            assert err["type"] == "auth.error"
            try:
                ws.receive_json()
                assert False, "Expected WebSocket close"
            except WebSocketDisconnect as exc:
                assert exc.code == 4001


def test_status_never_goes_backwards_and_sender_cannot_mark(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_token, _ = _login(client, "pavitar")
        maya_token, _ = _login(client, "maya")
        pav_headers = {"Authorization": f"Bearer {pav_token}"}

        convs = client.get("/conversations", headers=pav_headers).json()
        chat = next(c for c in convs if c["title"] == "Maya Johnson")

        with client.websocket_connect("/ws") as ws_pav:
            ws_pav.send_json({"type": "auth", "token": pav_token})
            assert ws_pav.receive_json()["type"] == "auth.ok"

            sent = client.post(
                f"/conversations/{chat['id']}/messages",
                headers=pav_headers,
                json={"client_id": "cli-order-1", "type": "text", "body": "Testing status"},
            ).json()
            assert sent["status"] == "sent"
            _recv_event(ws_pav, "message.new", lambda d: d["id"] == sent["id"])

            # Sender attempting to mark their own message read must have no effect
            ws_pav.send_json(
                {
                    "type": "message.read",
                    "data": {"conversation_id": chat["id"], "message_ids": [sent["id"]]},
                }
            )
            page_check = client.get(
                f"/conversations/{chat['id']}/messages?limit=5", headers=pav_headers
            ).json()
            latest = next(m for m in page_check["items"] if m["id"] == sent["id"])
            assert latest["status"] == "sent"

            with client.websocket_connect("/ws") as ws_maya:
                ws_maya.send_json({"type": "auth", "token": maya_token})
                assert ws_maya.receive_json()["type"] == "auth.ok"

                _recv_event(
                    ws_pav,
                    "message.status",
                    lambda d: d["message_id"] == sent["id"] and d["status"] == "delivered",
                )

                ws_maya.send_json(
                    {
                        "type": "message.read",
                        "data": {"conversation_id": chat["id"], "message_ids": [sent["id"]]},
                    }
                )
                read_ev = _recv_event(
                    ws_pav,
                    "message.status",
                    lambda d: d["message_id"] == sent["id"] and d["status"] == "read",
                )
                assert read_ev["data"]["status"] == "read"

                # Re-sending message.delivered after read must never downgrade status
                ws_maya.send_json(
                    {
                        "type": "message.delivered",
                        "data": {"conversation_id": chat["id"], "message_ids": [sent["id"]]},
                    }
                )

            page_after = client.get(
                f"/conversations/{chat['id']}/messages?limit=5", headers=pav_headers
            ).json()
            latest_after = next(m for m in page_after["items"] if m["id"] == sent["id"])
            assert latest_after["status"] == "read"


def test_delivery_typing_presence_and_reconnect_between_two_users(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        pav_token, _ = _login(client, "pavitar")
        maya_token, maya_id = _login(client, "maya")
        pav_headers = {"Authorization": f"Bearer {pav_token}"}

        convs = client.get("/conversations", headers=pav_headers).json()
        chat = next(c for c in convs if c["title"] == "Maya Johnson")

        with client.websocket_connect("/ws") as ws_pav:
            ws_pav.send_json({"type": "auth", "token": pav_token})
            assert ws_pav.receive_json()["type"] == "auth.ok"

            with client.websocket_connect("/ws") as ws_maya:
                ws_maya.send_json({"type": "auth", "token": maya_token})
                assert ws_maya.receive_json()["type"] == "auth.ok"

                pres_on = _recv_event(
                    ws_pav,
                    "presence",
                    lambda d: d["user_id"] == maya_id and d["is_online"] is True,
                )
                assert pres_on["data"]["is_online"] is True

                ws_maya.send_json(
                    {"type": "typing.start", "data": {"conversation_id": chat["id"]}}
                )
                typing_ev = _recv_event(ws_pav, "typing", lambda d: d["conversation_id"] == chat["id"])
                assert typing_ev["data"]["is_typing"] is True

                msg = client.post(
                    f"/conversations/{chat['id']}/messages",
                    headers=pav_headers,
                    json={"client_id": "live-1", "type": "text", "body": "Hi Maya live!"},
                ).json()

                maya_new = _recv_event(ws_maya, "message.new", lambda d: d["id"] == msg["id"])
                assert maya_new["data"]["id"] == msg["id"]
                _recv_event(ws_pav, "message.new", lambda d: d["id"] == msg["id"])

            # Maya closed her last connection -> Pavitar receives offline presence
            pres_off = _recv_event(
                ws_pav,
                "presence",
                lambda d: d["user_id"] == maya_id and d["is_online"] is False,
            )
            assert pres_off["data"]["is_online"] is False

            with TestSession() as db:
                maya_row = db.get(User, maya_id)
                assert maya_row.last_seen_at is not None

            # Pavitar sends while Maya is offline
            offline_msg = client.post(
                f"/conversations/{chat['id']}/messages",
                headers=pav_headers,
                json={"client_id": "offline-1", "type": "text", "body": "Catch this on reconnect"},
            ).json()
            assert offline_msg["status"] == "sent"
            _recv_event(ws_pav, "message.new", lambda d: d["id"] == offline_msg["id"])

            # Maya reconnects -> pending message marked delivered -> Pavitar receives message.status
            with client.websocket_connect("/ws") as ws_maya_re:
                ws_maya_re.send_json({"type": "auth", "token": maya_token})
                assert ws_maya_re.receive_json()["type"] == "auth.ok"

                status_ev = _recv_event(
                    ws_pav,
                    "message.status",
                    lambda d: d["message_id"] == offline_msg["id"] and d["status"] == "delivered",
                )
                assert status_ev["data"]["status"] == "delivered"


def test_new_message_moves_chat_to_top_and_group_unread_isolated_per_user(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_token, _ = _login(client, "pavitar")
        kai_token, _ = _login(client, "kai")
        michael_token, _ = _login(client, "michael")

        pav_h = {"Authorization": f"Bearer {pav_token}"}
        kai_h = {"Authorization": f"Bearer {kai_token}"}
        mic_h = {"Authorization": f"Bearer {michael_token}"}

        pav_before = client.get("/conversations", headers=pav_h).json()
        kai_before = client.get("/conversations", headers=kai_h).json()
        wb_pav_before = next(c for c in pav_before if c["title"] == "Weekend Builders")
        wb_kai_before = next(c for c in kai_before if c["title"] == "Weekend Builders")
        assert pav_before[0]["title"] != "Weekend Builders"

        sent = client.post(
            f"/conversations/{wb_pav_before['id']}/messages",
            headers=mic_h,
            json={"client_id": "wb-top-1", "type": "text", "body": "New group ping!"},
        ).json()

        pav_after = client.get("/conversations", headers=pav_h).json()
        kai_after = client.get("/conversations", headers=kai_h).json()
        assert pav_after[0]["title"] == "Weekend Builders"
        assert kai_after[0]["title"] == "Weekend Builders"
        assert pav_after[0]["unread_count"] == wb_pav_before["unread_count"] + 1
        assert kai_after[0]["unread_count"] == wb_kai_before["unread_count"] + 1

        # Pavitar reads the message via WS; only Pavitar's unread_count clears
        with client.websocket_connect("/ws") as ws_pav:
            ws_pav.send_json({"type": "auth", "token": pav_token})
            assert ws_pav.receive_json()["type"] == "auth.ok"
            ws_pav.send_json(
                {
                    "type": "message.read",
                    "data": {
                        "conversation_id": wb_pav_before["id"],
                        "up_to_id": sent["id"],
                    },
                }
            )
            _recv_event(
                ws_pav,
                "conversation.updated",
                lambda d: d["conversation_id"] == wb_pav_before["id"]
                and d.get("unread_cleared_by") is not None,
            )

        pav_read = client.get("/conversations", headers=pav_h).json()
        kai_unchanged = client.get("/conversations", headers=kai_h).json()
        assert pav_read[0]["unread_count"] == 0
        assert kai_unchanged[0]["unread_count"] == wb_kai_before["unread_count"] + 1
