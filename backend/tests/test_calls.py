from contextlib import contextmanager
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import Message
from app.realtime.calls import call_coordinator
from app.realtime.manager import manager


@contextmanager
def _setup(tmp_path):
    manager._connections.clear()
    call_coordinator.clear_all()
    db_file = tmp_path / "calls_test.db"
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
    prev_otp = settings.otp_provider
    settings.seed_on_startup = False
    settings.otp_provider = "mock"
    app.dependency_overrides[get_db] = override_get_db
    try:
        with TestClient(app) as client:
            yield client, TestSession
    finally:
        settings.seed_on_startup = prev_seed
        settings.otp_provider = prev_otp
        call_coordinator.clear_all()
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


def test_ice_servers_auth_and_turn_config(tmp_path):
    with _setup(tmp_path) as (client, _):
        unauth = client.get("/calls/ice-servers")
        assert unauth.status_code == 401

        token, _ = _login(client, "maya")
        prev_turn_urls = settings.turn_urls
        prev_turn_user = settings.turn_username
        prev_turn_cred = settings.turn_credential
        try:
            settings.turn_urls = ""
            res_stun = client.get("/calls/ice-servers", headers={"Authorization": f"Bearer {token}"})
            assert res_stun.status_code == 200
            body_stun = res_stun.json()
            assert body_stun["has_turn"] is False
            servers = body_stun["ice_servers"]
            assert len(servers) == 1
            assert any("stun:" in u for u in servers[0]["urls"])

            settings.turn_urls = "turn:relay.example.com:443?transport=tcp"
            settings.turn_username = "demo_user"
            settings.turn_credential = "demo_pass"
            res_turn = client.get("/calls/ice-servers", headers={"Authorization": f"Bearer {token}"})
            assert res_turn.status_code == 200
            body_turn = res_turn.json()
            assert body_turn["has_turn"] is True
            servers_turn = body_turn["ice_servers"]
            assert len(servers_turn) == 2
            assert servers_turn[1]["username"] == "demo_user"
            assert servers_turn[1]["credential"] == "demo_pass"
        finally:
            settings.turn_urls = prev_turn_urls
            settings.turn_username = prev_turn_user
            settings.turn_credential = prev_turn_cred


def test_call_permissions_group_and_third_user_rejected(tmp_path):
    with _setup(tmp_path) as (client, _):
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, _ = _login(client, "paige")

        direct = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={"user_id": kai_id},
        ).json()
        group = client.post(
            "/conversations/group",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={"name": "Call Reject Group", "member_ids": [kai_id]},
        ).json()

        with client.websocket_connect("/ws") as ws_maya, client.websocket_connect("/ws") as ws_kai, client.websocket_connect("/ws") as ws_paige:
            ws_maya.send_json({"type": "auth", "token": maya_tok})
            ws_kai.send_json({"type": "auth", "token": kai_tok})
            ws_paige.send_json({"type": "auth", "token": paige_tok})
            _recv_event(ws_maya, "auth.ok")
            _recv_event(ws_kai, "auth.ok")
            _recv_event(ws_paige, "auth.ok")

            # Group calls are rejected
            ws_maya.send_json({"type": "call.invite", "data": {"conversation_id": group["id"], "call_type": "video"}})
            grp_err = _recv_event(ws_maya, "call.error")
            assert "1-to-1" in grp_err["data"]["detail"]

            # Non-member cannot invite on another pair's direct chat
            ws_paige.send_json({"type": "call.invite", "data": {"conversation_id": direct["id"], "call_type": "audio"}})
            non_mem_err = _recv_event(ws_paige, "call.error")
            assert "member" in non_mem_err["data"]["detail"].lower()

            # Valid 1-to-1 invite Maya -> Kai
            ws_maya.send_json({"type": "call.invite", "data": {"conversation_id": direct["id"], "call_type": "video"}})
            ack = _recv_event(ws_maya, "call.invite", lambda d: d.get("ack") is True)
            call_id = ack["data"]["call_id"]
            _recv_event(ws_kai, "call.invite", lambda d: d["call_id"] == call_id)

            # Third user Paige cannot accept or end or send SDP/ICE for Maya<->Kai call
            ws_paige.send_json({"type": "call.accept", "data": {"call_id": call_id}})
            err1 = _recv_event(ws_paige, "call.error")
            assert "participant" in err1["data"]["detail"].lower()

            ws_paige.send_json({"type": "call.end", "data": {"call_id": call_id}})
            err2 = _recv_event(ws_paige, "call.error")
            assert "participant" in err2["data"]["detail"].lower()

            # Kai still successfully accepts and ends call
            ws_kai.send_json({"type": "call.accept", "data": {"call_id": call_id}})
            _recv_event(ws_maya, "call.accept", lambda d: d["call_id"] == call_id)
            assert maya_id != kai_id

            ws_maya.send_json({"type": "call.offer", "data": {"call_id": call_id, "sdp": {"type": "offer", "sdp": "v=0"}}})
            offer = _recv_event(ws_kai, "call.offer", lambda d: d["call_id"] == call_id)
            assert offer["data"]["from_user_id"] == maya_id

            ws_kai.send_json({"type": "call.end", "data": {"call_id": call_id}})
            _recv_event(ws_maya, "call.end", lambda d: d["call_id"] == call_id)


def test_call_busy_parallel_pairs_offline_and_multitab(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")
        michael_tok, michael_id = _login(client, "michael")

        maya_kai = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={"user_id": kai_id},
        ).json()
        paige_kai = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {paige_tok}"},
            json={"user_id": kai_id},
        ).json()
        paige_michael = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {paige_tok}"},
            json={"user_id": michael_id},
        ).json()

        # Calling offline user logs missed call and returns call.end(offline)
        with client.websocket_connect("/ws") as ws_maya:
            ws_maya.send_json({"type": "auth", "token": maya_tok})
            _recv_event(ws_maya, "auth.ok")
            ws_maya.send_json({"type": "call.invite", "data": {"conversation_id": maya_kai["id"], "call_type": "audio"}})
            end_ev = _recv_event(ws_maya, "call.end", lambda d: d.get("reason") == "offline")
            assert end_ev["data"]["conversation_id"] == maya_kai["id"]

        # Kai connects 2 tabs; Maya calls Kai; both Kai tabs ring; tab 2 accepts -> tab 1 gets call.accept
        with (
            client.websocket_connect("/ws") as ws_maya,
            client.websocket_connect("/ws") as ws_kai_1,
            client.websocket_connect("/ws") as ws_kai_2,
            client.websocket_connect("/ws") as ws_paige,
            client.websocket_connect("/ws") as ws_michael,
        ):
            ws_maya.send_json({"type": "auth", "token": maya_tok})
            ws_kai_1.send_json({"type": "auth", "token": kai_tok})
            ws_kai_2.send_json({"type": "auth", "token": kai_tok})
            ws_paige.send_json({"type": "auth", "token": paige_tok})
            ws_michael.send_json({"type": "auth", "token": michael_tok})
            for ws in (ws_maya, ws_kai_1, ws_kai_2, ws_paige, ws_michael):
                _recv_event(ws, "auth.ok")

            ws_maya.send_json({"type": "call.invite", "data": {"conversation_id": maya_kai["id"], "call_type": "audio"}})
            ack1 = _recv_event(ws_maya, "call.invite", lambda d: d.get("ack") is True)
            c1 = ack1["data"]["call_id"]
            _recv_event(ws_kai_1, "call.invite", lambda d: d["call_id"] == c1)
            _recv_event(ws_kai_2, "call.invite", lambda d: d["call_id"] == c1)

            ws_kai_2.send_json({"type": "call.accept", "data": {"call_id": c1}})
            _recv_event(ws_maya, "call.accept", lambda d: d["call_id"] == c1)
            _recv_event(ws_kai_1, "call.accept", lambda d: d["call_id"] == c1)

            # Paige calls busy Kai -> receives call.busy
            ws_paige.send_json({"type": "call.invite", "data": {"conversation_id": paige_kai["id"], "call_type": "audio"}})
            busy = _recv_event(ws_paige, "call.busy")
            assert busy["data"]["reason"] == "busy"
            assert busy["data"]["from_user_id"] == kai_id

            # Meanwhile Paige calls Michael (different pair) at the same time -> succeeds!
            ws_paige.send_json({"type": "call.invite", "data": {"conversation_id": paige_michael["id"], "call_type": "video"}})
            ack2 = _recv_event(ws_paige, "call.invite", lambda d: d.get("ack") is True)
            c2 = ack2["data"]["call_id"]
            assert c2 != c1
            _recv_event(ws_michael, "call.invite", lambda d: d["call_id"] == c2)

            ws_kai_2.send_json({"type": "call.end", "data": {"call_id": c1}})
            ws_michael.send_json({"type": "call.reject", "data": {"call_id": c2}})
            _recv_event(ws_maya, "call.end", lambda d: d["call_id"] == c1)
            _recv_event(ws_paige, "call.reject", lambda d: d["call_id"] == c2)

        # Verify missed & ended call system messages were saved cleanly
        with TestSession() as db:
            sys_msgs = list(
                db.scalars(
                    select(Message.body).where(
                        Message.conversation_id == maya_kai["id"],
                        Message.type == "system",
                    )
                ).all()
            )
            assert any("Missed voice call" in (b or "") for b in sys_msgs)
            assert any("Voice call ·" in (b or "") for b in sys_msgs)
            assert maya_id != paige_id
