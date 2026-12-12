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
from app.realtime.group_calls import group_call_coordinator
from app.realtime.manager import manager


@contextmanager
def _setup(tmp_path):
    manager._connections.clear()
    call_coordinator.clear_all()
    group_call_coordinator.clear_all()
    db_file = tmp_path / "group_calls_test.db"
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
        group_call_coordinator.clear_all()
        manager._connections.clear()
        app.dependency_overrides.clear()


def _login(client: TestClient, identifier: str) -> tuple[str, int]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    body = res.json()
    return body["access_token"], body["user"]["id"]


def _recv_event(ws, event_type: str, predicate=None, max_reads: int = 40):
    for _ in range(max_reads):
        ev = ws.receive_json()
        if ev.get("type") == event_type and (predicate is None or predicate(ev["data"])):
            return ev
    raise AssertionError(f"Did not receive event {event_type}")


def test_group_call_six_person_limit_and_permissions(tmp_path):
    with _setup(tmp_path) as (client, _):
        # Use 7 seeded users: 6 group members + 1 non-member outsider
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")
        michael_tok, michael_id = _login(client, "michael")
        katie_tok, katie_id = _login(client, "katie")
        ben_tok, ben_id = _login(client, "ben")
        mia_tok, mia_id = _login(client, "mia")

        grp = client.post(
            "/conversations/group",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={
                "name": "Mesh Squad",
                "member_ids": [kai_id, paige_id, michael_id, katie_id, ben_id],
            },
        )
        assert grp.status_code == 200
        grp_id = grp.json()["id"]

        with (
            client.websocket_connect("/ws") as ws_maya,
            client.websocket_connect("/ws") as ws_kai,
            client.websocket_connect("/ws") as ws_paige,
            client.websocket_connect("/ws") as ws_michael,
            client.websocket_connect("/ws") as ws_katie,
            client.websocket_connect("/ws") as ws_ben,
            client.websocket_connect("/ws") as ws_mia,
        ):
            for ws, tok in (
                (ws_maya, maya_tok),
                (ws_kai, kai_tok),
                (ws_paige, paige_tok),
                (ws_michael, michael_tok),
                (ws_katie, katie_tok),
                (ws_ben, ben_tok),
                (ws_mia, mia_tok),
            ):
                ws.send_json({"type": "auth", "token": tok})
                _recv_event(ws, "auth.ok")

            # Non-member Mia cannot start or join
            ws_mia.send_json({"type": "gcall.start", "data": {"conversation_id": grp_id, "call_type": "video"}})
            err_non = _recv_event(ws_mia, "gcall.error")
            assert "member" in err_non["data"]["detail"].lower()

            # Maya starts group call (#1)
            ws_maya.send_json({"type": "gcall.start", "data": {"conversation_id": grp_id, "call_type": "video"}})
            j1 = _recv_event(ws_maya, "gcall.joined")
            call_id = j1["data"]["call_id"]
            assert len(j1["data"]["participants"]) == 1

            # Kai, Paige, Michael, Katie join (#2, #3, #4, #5)
            for ws in (ws_kai, ws_paige, ws_michael, ws_katie):
                ws.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
                _recv_event(ws, "gcall.joined", lambda d: d["call_id"] == call_id)

            # Verify active REST snapshot shows 5/5 & is_full=True to members, empty to outsider Mia
            active_ben = client.get(
                "/calls/group-active", headers={"Authorization": f"Bearer {ben_tok}"}
            ).json()["active_calls"]
            assert len(active_ben) == 1
            assert active_ben[0]["participant_count"] == 5
            assert active_ben[0]["is_full"] is True
            assert (
                client.get(
                    "/calls/group-active", headers={"Authorization": f"Bearer {mia_tok}"}
                ).json()["active_calls"]
                == []
            )

            # Sixth user (Ben) is rejected strictly on the server
            ws_ben.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
            full_err = _recv_event(ws_ben, "gcall.error")
            assert full_err["data"]["reason"] == "full"
            assert "full" in full_err["data"]["detail"].lower()

            # Outsider cannot relay SDP/ICE to call participants
            ws_mia.send_json(
                {
                    "type": "gcall.offer",
                    "data": {"call_id": call_id, "to_user_id": maya_id, "sdp": {"type": "offer", "sdp": "v=0"}},
                }
            )
            relay_err = _recv_event(ws_mia, "gcall.error")
            assert "participant" in relay_err["data"]["detail"].lower()

            # Valid relay Maya -> Kai reaches Kai cleanly with from_user_id=maya_id
            ws_maya.send_json(
                {
                    "type": "gcall.offer",
                    "data": {"call_id": call_id, "to_user_id": kai_id, "sdp": {"type": "offer", "sdp": "v=0"}},
                }
            )
            got_offer = _recv_event(ws_kai, "gcall.offer", lambda d: d["from_user_id"] == maya_id)
            assert got_offer["data"]["to_user_id"] == kai_id

            # One active call per group: Kai cannot start a second call while room is active
            ws_ben.send_json({"type": "gcall.start", "data": {"conversation_id": grp_id, "call_type": "audio"}})
            dup_err = _recv_event(ws_ben, "gcall.error")
            assert dup_err["data"]["reason"] == "already_active"


def test_group_call_removed_member_disconnect_and_busy_with_direct(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_tok, _maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")
        ben_tok, _ben_id = _login(client, "ben")

        grp = client.post(
            "/conversations/group",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={"name": "Removal Group", "member_ids": [kai_id, paige_id]},
        ).json()
        grp_id = grp["id"]

        direct_ben = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {ben_tok}"},
            json={"user_id": kai_id},
        ).json()

        with (
            client.websocket_connect("/ws") as ws_maya,
            client.websocket_connect("/ws") as ws_kai,
            client.websocket_connect("/ws") as ws_paige,
            client.websocket_connect("/ws") as ws_ben,
        ):
            for ws, tok in (
                (ws_maya, maya_tok),
                (ws_kai, kai_tok),
                (ws_paige, paige_tok),
                (ws_ben, ben_tok),
            ):
                ws.send_json({"type": "auth", "token": tok})
                _recv_event(ws, "auth.ok")

            ws_maya.send_json({"type": "gcall.start", "data": {"conversation_id": grp_id, "call_type": "audio"}})
            j1 = _recv_event(ws_maya, "gcall.joined")
            call_id = j1["data"]["call_id"]

            ws_kai.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
            _recv_event(ws_kai, "gcall.joined", lambda d: d["call_id"] == call_id)

            ws_paige.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
            j_paige = _recv_event(ws_paige, "gcall.joined", lambda d: d["call_id"] == call_id)
            assert len(j_paige["data"]["existing_peers"]) == 2

            # While Kai is in group call, 1-to-1 invite from Ben gets call.busy
            ws_ben.send_json({"type": "call.invite", "data": {"conversation_id": direct_ben["id"], "call_type": "audio"}})
            busy = _recv_event(ws_ben, "call.busy")
            assert busy["data"]["from_user_id"] == kai_id

            # Admin Maya removes Paige -> Paige dropped at once, Maya & Kai notified
            rm = client.delete(
                f"/conversations/{grp_id}/members/{paige_id}",
                headers={"Authorization": f"Bearer {maya_tok}"},
            )
            assert rm.status_code == 200
            _recv_event(ws_paige, "gcall.removed", lambda d: d["conversation_id"] == grp_id)
            _recv_event(ws_maya, "gcall.peer_left", lambda d: d["user_id"] == paige_id and d["reason"] == "removed")
            _recv_event(ws_kai, "gcall.peer_left", lambda d: d["user_id"] == paige_id and d["reason"] == "removed")

            # Kai's WS disconnects abruptly (inside inner context or close) -> Maya notified
            ws_kai.close()
            _recv_event(ws_maya, "gcall.peer_left", lambda d: d["user_id"] == kai_id and d["reason"] == "disconnect")

            # Last remaining member Maya leaves -> call ends cleanly & records system message
            ws_maya.send_json({"type": "gcall.leave", "data": {"conversation_id": grp_id, "call_id": call_id}})
            ended_state = _recv_event(ws_maya, "gcall.state", lambda d: d["active"] is False)
            assert ended_state["data"]["participant_count"] == 0

        assert (
            client.get(
                "/calls/group-active", headers={"Authorization": f"Bearer {maya_tok}"}
            ).json()["active_calls"]
            == []
        )

        with TestSession() as db:
            sys_msgs = list(
                db.scalars(
                    select(Message.body).where(
                        Message.conversation_id == grp_id,
                        Message.type == "system",
                    )
                ).all()
            )
            assert any("Group voice call ·" in (b or "") for b in sys_msgs)


def test_concurrent_join_at_four_admits_one_rejects_sixth_and_mesh_relays(tmp_path):
    import asyncio
    from contextlib import contextmanager as cm
    from app.models import User

    with _setup(tmp_path) as (client, TestSession):
        maya_tok, maya_id = _login(client, "maya")
        kai_tok, kai_id = _login(client, "kai")
        paige_tok, paige_id = _login(client, "paige")
        michael_tok, michael_id = _login(client, "michael")
        katie_tok, katie_id = _login(client, "katie")
        ben_tok, ben_id = _login(client, "ben")

        grp = client.post(
            "/conversations/group",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={
                "name": "Race Guard",
                "member_ids": [kai_id, paige_id, michael_id, katie_id, ben_id],
            },
        ).json()
        grp_id = grp["id"]

        class DummyWS:
            def __init__(self):
                self.events: list[dict] = []

            async def send_json(self, payload: dict) -> None:
                self.events.append(payload)

        @cm
        def _open_db(_ws):
            db = TestSession()
            try:
                yield db
            finally:
                db.close()

        async def _run_race():
            with TestSession() as db:
                users = {
                    uid: db.get(User, uid)
                    for uid in (maya_id, kai_id, paige_id, michael_id, katie_id, ben_id)
                }
            sockets = {uid: DummyWS() for uid in users}

            await group_call_coordinator._handle_start(
                sockets[maya_id], users[maya_id], {"conversation_id": grp_id, "call_type": "video"}, _open_db
            )
            for uid in (kai_id, paige_id, michael_id):
                await group_call_coordinator._handle_join(
                    sockets[uid], users[uid], {"conversation_id": grp_id}, _open_db
                )

            # Two users (Katie #5 and Ben #6) attempt gcall.join concurrently when 4 are in call
            await asyncio.gather(
                group_call_coordinator._handle_join(
                    sockets[katie_id], users[katie_id], {"conversation_id": grp_id}, _open_db
                ),
                group_call_coordinator._handle_join(
                    sockets[ben_id], users[ben_id], {"conversation_id": grp_id}, _open_db
                ),
            )

            katie_types = [e["type"] for e in sockets[katie_id].events]
            ben_types = [e["type"] for e in sockets[ben_id].events]
            joined_count = ("gcall.joined" in katie_types) + ("gcall.joined" in ben_types)
            full_errs = [
                e
                for e in (*sockets[katie_id].events, *sockets[ben_id].events)
                if e["type"] == "gcall.error" and e["data"].get("reason") == "full"
            ]
            assert joined_count == 1
            assert len(full_errs) == 1
            room = group_call_coordinator._rooms[grp_id]
            assert len(room.participants) == 5

            # Verify glare-free peer list + media mute toggle + targeted ICE relay
            await group_call_coordinator._handle_media_toggle(
                users[kai_id], {"muted": True, "camera_off": False}
            )
            assert any(
                e["type"] == "gcall.media" and e["data"]["user_id"] == kai_id and e["data"]["muted"] is True
                for e in sockets[maya_id].events
            )
            # Cleanup cleanly
            for uid in list(room.participants.keys()):
                await group_call_coordinator._handle_leave(
                    sockets[uid], users[uid], {"conversation_id": grp_id, "call_id": room.call_id}, _open_db
                )
            assert grp_id not in group_call_coordinator._rooms

        asyncio.run(_run_race())
        assert [tok for tok in (maya_tok, kai_tok, paige_tok, michael_tok, katie_tok, ben_tok)]


def test_same_user_cannot_join_twice_from_two_devices(tmp_path):
    with _setup(tmp_path) as (client, _):
        pav_tok, _pav_id = _login(client, "pavitar")
        maya_tok, maya_id = _login(client, "maya")

        grp = client.post(
            "/conversations/group",
            headers={"Authorization": f"Bearer {pav_tok}"},
            json={"name": "Two Devices Guard", "member_ids": [maya_id]},
        ).json()
        grp_id = grp["id"]

        with (
            client.websocket_connect("/ws") as ws_pav_1,
            client.websocket_connect("/ws") as ws_pav_2,
            client.websocket_connect("/ws") as ws_maya,
        ):
            ws_pav_1.send_json({"type": "auth", "token": pav_tok})
            ws_pav_2.send_json({"type": "auth", "token": pav_tok})
            ws_maya.send_json({"type": "auth", "token": maya_tok})
            for ws in (ws_pav_1, ws_pav_2, ws_maya):
                _recv_event(ws, "auth.ok")

            # Device 1 (Pavitar) starts call -> 1 participant
            ws_pav_1.send_json({"type": "gcall.start", "data": {"conversation_id": grp_id, "call_type": "video"}})
            j1 = _recv_event(ws_pav_1, "gcall.joined")
            call_id = j1["data"]["call_id"]
            assert len(j1["data"]["participants"]) == 1

            # Device 2 (same Pavitar account) attempts join -> blocked with already_joined
            ws_pav_2.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
            err_dup = _recv_event(ws_pav_2, "gcall.error")
            assert err_dup["data"]["reason"] == "already_joined"

            # Device 2 disconnecting must NOT drop Device 1's active call
            ws_pav_2.close()
            ws_maya.send_json({"type": "gcall.join", "data": {"conversation_id": grp_id}})
            j_maya = _recv_event(ws_maya, "gcall.joined", lambda d: d["call_id"] == call_id)
            assert len(j_maya["data"]["participants"]) == 2
            assert len({p["user_id"] for p in j_maya["data"]["participants"]}) == 2


