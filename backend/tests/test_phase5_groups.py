from contextlib import contextmanager
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import User
from app.realtime.manager import manager


@contextmanager
def _setup(tmp_path):
    manager._connections.clear()
    db_file = tmp_path / "phase5_test.db"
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


def _recv_event(ws, event_type: str, predicate=None, max_reads: int = 30):
    for _ in range(max_reads):
        ev = ws.receive_json()
        if ev.get("type") == event_type and (predicate is None or predicate(ev["data"])):
            return ev
    raise AssertionError(f"Did not receive event {event_type}")


def test_group_creation_and_non_admin_permissions(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        pav_tok, pav_id = _login(client, "pavitar")
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")

        pav_h = {"Authorization": f"Bearer {pav_tok}"}
        maya_h = {"Authorization": f"Bearer {maya_tok}"}
        paige_h = {"Authorization": f"Bearer {paige_tok}"}

        # Blank name rejected
        bad = client.post(
            "/conversations/group",
            headers=pav_h,
            json={"name": "   ", "member_ids": [maya_id, kai_id]},
        )
        assert bad.status_code == 422

        grp = client.post(
            "/conversations/group",
            headers=pav_h,
            json={"name": "Alpha Squad", "member_ids": [maya_id, kai_id]},
        )
        assert grp.status_code == 200
        g_data = grp.json()
        gid = g_data["id"]
        assert g_data["my_role"] == "admin"
        assert g_data["member_count"] == 3

        # Send a message before Paige joins
        client.post(
            f"/conversations/{gid}/messages",
            headers=pav_h,
            json={"client_id": "g-before-1", "type": "text", "body": "Before Paige joined"},
        )

        # Non-admin Maya cannot add or remove members via API
        add_denied = client.post(
            f"/conversations/{gid}/members",
            headers=maya_h,
            json={"user_ids": [paige_id]},
        )
        assert add_denied.status_code == 403

        rem_denied = client.delete(
            f"/conversations/{gid}/members/{kai_id}",
            headers=maya_h,
        )
        assert rem_denied.status_code == 403

        # Admin Pavitar adds Paige -> Paige only sees messages from her join time onward
        added = client.post(
            f"/conversations/{gid}/members",
            headers=pav_h,
            json={"user_ids": [paige_id]},
        )
        assert added.status_code == 200
        assert len(added.json()) == 4

        paige_msgs = client.get(f"/conversations/{gid}/messages", headers=paige_h).json()["items"]
        bodies = [m["body"] for m in paige_msgs]
        assert "Before Paige joined" not in bodies
        assert any("added Paige Hall" in (b or "") for b in bodies)


def test_three_users_live_group_messaging_and_all_recipient_receipts(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_tok, _ = _login(client, "pavitar")
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        pav_h = {"Authorization": f"Bearer {pav_tok}"}

        gid = client.post(
            "/conversations/group",
            headers=pav_h,
            json={"name": "Trio Chat", "member_ids": [maya_id, kai_id]},
        ).json()["id"]

        with (
            client.websocket_connect("/ws") as ws_pav,
            client.websocket_connect("/ws") as ws_maya,
            client.websocket_connect("/ws") as ws_kai,
        ):
            ws_pav.send_json({"type": "auth", "token": pav_tok})
            ws_maya.send_json({"type": "auth", "token": maya_tok})
            ws_kai.send_json({"type": "auth", "token": kai_tok})
            assert ws_pav.receive_json()["type"] == "auth.ok"
            assert ws_maya.receive_json()["type"] == "auth.ok"
            assert ws_kai.receive_json()["type"] == "auth.ok"

            sent = client.post(
                f"/conversations/{gid}/messages",
                headers=pav_h,
                json={"client_id": "trio-1", "type": "text", "body": "Hey Trio!"},
            ).json()
            assert sent["status"] == "sent"

            ev_maya = _recv_event(ws_maya, "message.new", lambda d: d["id"] == sent["id"])
            ev_kai = _recv_event(ws_kai, "message.new", lambda d: d["id"] == sent["id"])
            assert ev_maya["data"]["body"] == "Hey Trio!"
            assert ev_kai["data"]["body"] == "Hey Trio!"

            # Only Maya delivers -> Kai hasn't yet, so status stays sent
            ws_maya.send_json(
                {
                    "type": "message.delivered",
                    "data": {"conversation_id": gid, "message_ids": [sent["id"]]},
                }
            )
            ws_maya.send_json(
                {
                    "type": "message.read",
                    "data": {"conversation_id": gid, "message_ids": [sent["id"]]},
                }
            )
            mid_check = client.get(f"/conversations/{gid}/messages", headers=pav_h).json()["items"]
            assert next(m for m in mid_check if m["id"] == sent["id"])["status"] == "sent"

            # Now Kai delivers -> all recipients delivered -> status becomes delivered
            ws_kai.send_json(
                {
                    "type": "message.delivered",
                    "data": {"conversation_id": gid, "message_ids": [sent["id"]]},
                }
            )
            deliv_ev = _recv_event(
                ws_pav,
                "message.status",
                lambda d: d["message_id"] == sent["id"] and d["status"] == "delivered",
            )
            assert deliv_ev["data"]["status"] == "delivered"

            # Now Kai reads -> all recipients read -> status becomes read
            ws_kai.send_json(
                {
                    "type": "message.read",
                    "data": {"conversation_id": gid, "message_ids": [sent["id"]]},
                }
            )
            read_ev = _recv_event(
                ws_pav,
                "message.status",
                lambda d: d["message_id"] == sent["id"] and d["status"] == "read",
            )
            assert read_ev["data"]["status"] == "read"


def test_removed_member_gets_nothing_new_reads_old_and_readd_works(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_tok, _ = _login(client, "pavitar")
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        pav_h = {"Authorization": f"Bearer {pav_tok}"}
        kai_h = {"Authorization": f"Bearer {kai_tok}"}

        gid = client.post(
            "/conversations/group",
            headers=pav_h,
            json={"name": "Removal Test", "member_ids": [maya_id, kai_id]},
        ).json()["id"]

        client.post(
            f"/conversations/{gid}/messages",
            headers=pav_h,
            json={"client_id": "rem-old-1", "type": "text", "body": "Visible old history"},
        )

        with client.websocket_connect("/ws") as ws_kai:
            ws_kai.send_json({"type": "auth", "token": kai_tok})
            assert ws_kai.receive_json()["type"] == "auth.ok"

            rem_res = client.delete(f"/conversations/{gid}/members/{kai_id}", headers=pav_h)
            assert rem_res.status_code == 200

            # Kai receives removal notice and is_member=False
            _recv_event(
                ws_kai,
                "group.updated",
                lambda d: d["conversation"]["id"] == gid and d["conversation"]["is_member"] is False,
            )

            # Kai cannot send anymore
            forbidden_send = client.post(
                f"/conversations/{gid}/messages",
                headers=kai_h,
                json={"client_id": "kai-blocked", "type": "text", "body": "Should fail"},
            )
            assert forbidden_send.status_code == 403

            # Pavitar sends a message after removal -> Kai must NOT receive it over WS or REST
            client.post(
                f"/conversations/{gid}/messages",
                headers=pav_h,
                json={"client_id": "secret-after", "type": "text", "body": "Secret after removal"},
            )

            # Re-add Kai -> Kai gets live update and sees re-add onward, not "Secret after removal"
            readd = client.post(
                f"/conversations/{gid}/members",
                headers=pav_h,
                json={"user_ids": [kai_id]},
            )
            assert readd.status_code == 200

            # Verify no "Secret after removal" ever landed on Kai's WS before re-add
            saw_secret = False
            for _ in range(15):
                # Drain buffered events; none should contain Secret after removal
                ev = ws_kai.receive_json()
                if ev.get("type") == "message.new" and ev["data"].get("body") == "Secret after removal":
                    saw_secret = True
                if ev.get("type") == "group.updated" and ev["data"]["conversation"]["is_member"] is True:
                    break
            assert saw_secret is False

            kai_history = client.get(f"/conversations/{gid}/messages", headers=kai_h).json()["items"]
            kai_bodies = [m["body"] for m in kai_history]
            assert "Secret after removal" not in kai_bodies
            assert any("added Kai Guo" in (b or "") for b in kai_bodies)

            # Kai can send again after being re-added
            resumed = client.post(
                f"/conversations/{gid}/messages",
                headers=kai_h,
                json={"client_id": "kai-back", "type": "text", "body": "I am back!"},
            )
            assert resumed.status_code == 200


def test_last_admin_leaving_promotes_oldest_member_and_self_leave(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_tok, pav_id = _login(client, "pavitar")
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")

        pav_h = {"Authorization": f"Bearer {pav_tok}"}
        maya_h = {"Authorization": f"Bearer {maya_tok}"}
        kai_h = {"Authorization": f"Bearer {kai_tok}"}

        # Create group with Maya initially, then add Kai slightly later
        gid = client.post(
            "/conversations/group",
            headers=pav_h,
            json={"name": "Succession Group", "member_ids": [maya_id]},
        ).json()["id"]
        client.post(f"/conversations/{gid}/members", headers=pav_h, json={"user_ids": [kai_id]})

        # Last admin (Pavitar) leaves -> Maya (oldest member) promoted to admin
        left = client.delete(f"/conversations/{gid}/members/{pav_id}", headers=pav_h)
        assert left.status_code == 200
        assert left.json()["is_member"] is False

        members = client.get(f"/conversations/{gid}/members", headers=maya_h).json()
        roles = {m["user_id"]: m["role"] for m in members}
        assert roles[maya_id] == "admin"
        assert roles[kai_id] == "member"

        # Newly promoted admin Maya can add Paige
        add_ok = client.post(
            f"/conversations/{gid}/members",
            headers=maya_h,
            json={"user_ids": [paige_id]},
        )
        assert add_ok.status_code == 200

        # Non-admin Kai can leave voluntarily
        kai_left = client.delete(f"/conversations/{gid}/members/{kai_id}", headers=kai_h)
        assert kai_left.status_code == 200
        assert kai_left.json()["is_member"] is False
