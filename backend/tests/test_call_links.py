from datetime import timedelta
from pathlib import Path
from typing import Any
from fastapi.testclient import TestClient
import pytest
from sqlalchemy import create_engine, select
from sqlalchemy.orm import Session, sessionmaker

from app.core.security import hash_token
from app.db.base import Base, utcnow
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models.call_link import CallLink
from app.models.conversation import Conversation
from app.realtime.calls import call_coordinator


def _make_client(tmp_path: Path):
    db_file = tmp_path / "test_call_links.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(
        bind=engine, autoflush=False, autocommit=False, expire_on_commit=False
    )

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    with TestingSessionLocal() as db:
        seed_database(db)

    app.dependency_overrides[get_db] = override_get_db
    call_coordinator.clear_all()
    client = TestClient(app)
    return client, TestingSessionLocal, engine


def _login(client: TestClient, identifier: str) -> tuple[str, dict[str, Any]]:
    resp = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert resp.status_code == 200, resp.text
    payload = resp.json()
    return payload["access_token"], payload["user"]


def _auth_ws(client: TestClient, token: str):
    ctx = client.websocket_connect("/ws")
    ws = ctx.__enter__()
    ws.send_json({"type": "auth", "token": token})
    first = ws.receive_json()
    assert first["type"] == "auth.ok", first
    return ctx, ws


def _recv_until(ws, expected_types: set[str], limit: int = 20) -> dict[str, Any]:
    for _ in range(limit):
        msg = ws.receive_json()
        if msg.get("type") in expected_types:
            return msg
    raise AssertionError(f"Did not receive any of {expected_types} within {limit} events")


def test_call_link_hashes_token_and_rejects_wrong_expired_deleted(tmp_path: Path) -> None:
    client, SessionLocal, engine = _make_client(tmp_path)
    try:
        ben_tok, ben = _login(client, "ben")
        mia_tok, _mia = _login(client, "mia")
        headers = {"Authorization": f"Bearer {ben_tok}"}
        mia_headers = {"Authorization": f"Bearer {mia_tok}"}

        create_res = client.post(
            "/call-links",
            headers=headers,
            json={"name": "Sync Room", "call_type": "video"},
        )
        assert create_res.status_code == 201, create_res.text
        created = create_res.json()
        raw_token = created["token"]
        assert len(raw_token) >= 32
        assert created["share_path"] == f"/call/{raw_token}"

        # DB stores ONLY the hash, never raw token
        with SessionLocal() as db:
            row = db.get(CallLink, created["id"])
            assert row is not None
            assert row.token_hash == hash_token(raw_token)
            assert raw_token not in row.token_hash

        # Wrong / missing token returns 404
        wrong_res = client.get(
            "/call-links/resolve/invalid-token-value-1234567890",
            headers=mia_headers,
        )
        assert wrong_res.status_code == 404

        # Non-creator cannot delete creator's link
        forbidden_del = client.delete(f"/call-links/{created['id']}", headers=mia_headers)
        assert forbidden_del.status_code == 403

        # Creator deletes link -> resolve returns 410 deleted
        del_res = client.delete(f"/call-links/{created['id']}", headers=headers)
        assert del_res.status_code == 200
        after_del = client.get(f"/call-links/resolve/{raw_token}", headers=mia_headers)
        assert after_del.status_code == 410

        # Expired link (>24h) is rejected cleanly
        create_exp = client.post("/call-links", headers=headers, json={"call_type": "audio"})
        assert create_exp.status_code == 201
        exp_data = create_exp.json()
        with SessionLocal() as db:
            exp_row = db.get(CallLink, exp_data["id"])
            assert exp_row is not None
            exp_row.expires_at = utcnow() - timedelta(minutes=1)
            db.commit()

        exp_res = client.get(f"/call-links/resolve/{exp_data['token']}", headers=mia_headers)
        assert exp_res.status_code == 410

        # WS join against expired & wrong token is also rejected
        c_ws, ws = _auth_ws(client, mia_tok)
        try:
            ws.send_json({"type": "lcall.join", "data": {"token": exp_data["token"]}})
            err1 = _recv_until(ws, {"lcall.error"})
            assert err1["data"]["code"] == "expired"

            ws.send_json({"type": "lcall.join", "data": {"token": raw_token}})
            err2 = _recv_until(ws, {"lcall.error"})
            assert err2["data"]["code"] == "deleted"

            ws.send_json({"type": "lcall.join", "data": {"token": "wrong-token-1234567890abcdef"}})
            err3 = _recv_until(ws, {"lcall.error"})
            assert err3["data"]["code"] == "invalid_link"
        finally:
            c_ws.__exit__(None, None, None)
    finally:
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()


def test_call_link_max_five_and_sixth_rejected_and_two_strangers_privacy(tmp_path: Path) -> None:
    client, SessionLocal, engine = _make_client(tmp_path)
    sockets: list[tuple[Any, Any]] = []
    try:
        # ben and mia share zero direct chats and zero group chats in seed.py
        ben_tok, ben = _login(client, "ben")
        mia_tok, _mia = _login(client, "mia")
        kai_tok, _ = _login(client, "kai")
        maya_tok, _ = _login(client, "maya")
        paige_tok, _ = _login(client, "paige")
        michael_tok, _ = _login(client, "michael")

        res = client.post(
            "/call-links",
            headers={"Authorization": f"Bearer {ben_tok}"},
            json={"name": "Open Sync", "call_type": "video"},
        )
        assert res.status_code == 201
        link = res.json()
        raw_token = link["token"]
        link_id = link["id"]

        # Verify Mia cannot read Ben's Family group before or after joining the link
        with SessionLocal() as db:
            family_conv = db.scalar(select(Conversation).where(Conversation.name == "Family"))
            assert family_conv is not None
            family_id = family_conv.id

        pre_check = client.get(
            f"/conversations/{family_id}/messages",
            headers={"Authorization": f"Bearer {mia_tok}"},
        )
        assert pre_check.status_code == 403

        # Resolve checks privacy: no phone numbers in resolve payload
        resolve_res = client.get(
            f"/call-links/resolve/{raw_token}",
            headers={"Authorization": f"Bearer {mia_tok}"},
        )
        assert resolve_res.status_code == 200
        assert "+91" not in resolve_res.text and "+1415" not in resolve_res.text

        # First 5 users join cleanly
        tokens = [ben_tok, mia_tok, kai_tok, maya_tok, paige_tok]
        for tok in tokens:
            ctx, ws = _auth_ws(client, tok)
            sockets.append((ctx, ws))
            ws.send_json({"type": "lcall.join", "data": {"token": raw_token}})
            joined = _recv_until(ws, {"lcall.joined"})
            assert joined["data"]["link_id"] == link_id
            # Zero phone numbers or chat IDs leaked in joined participants
            for p in joined["data"]["participants"]:
                assert set(p.keys()) == {
                    "user_id",
                    "display_name",
                    "avatar_url",
                    "muted",
                    "camera_off",
                    "is_creator",
                }

        # Joining call link still gives Mia ZERO access to Ben's chats
        post_check = client.get(
            f"/conversations/{family_id}/messages",
            headers={"Authorization": f"Bearer {mia_tok}"},
        )
        assert post_check.status_code == 403

        # 6th user is rejected with "full"
        c6, ws6 = _auth_ws(client, michael_tok)
        sockets.append((c6, ws6))
        ws6.send_json({"type": "lcall.join", "data": {"token": raw_token}})
        err6 = _recv_until(ws6, {"lcall.error"})
        assert err6["data"]["code"] == "full"

        # Same user cannot join twice from a second tab/device
        c_dup, ws_dup = _auth_ws(client, mia_tok)
        sockets.append((c_dup, ws_dup))
        ws_dup.send_json({"type": "lcall.join", "data": {"token": raw_token}})
        err_dup = _recv_until(ws_dup, {"lcall.error"})
        assert err_dup["data"]["code"] == "busy"
    finally:
        for ctx, _ws in sockets:
            try:
                ctx.__exit__(None, None, None)
            except Exception:
                pass
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()


def test_call_link_outsider_rejected_creator_removes_participant_and_delete_ends_call(
    tmp_path: Path,
) -> None:
    client, _SessionLocal, engine = _make_client(tmp_path)
    sockets: list[tuple[Any, Any]] = []
    try:
        ben_tok, _ben = _login(client, "ben")
        mia_tok, mia = _login(client, "mia")
        kai_tok, kai = _login(client, "kai")
        outsider_tok, _ = _login(client, "matthew")

        res = client.post(
            "/call-links",
            headers={"Authorization": f"Bearer {ben_tok}"},
            json={"name": "Team Call", "call_type": "video"},
        )
        assert res.status_code == 201
        link = res.json()
        raw_token = link["token"]
        link_id = link["id"]

        c_ben, ws_ben = _auth_ws(client, ben_tok)
        c_mia, ws_mia = _auth_ws(client, mia_tok)
        c_kai, ws_kai = _auth_ws(client, kai_tok)
        c_out, ws_out = _auth_ws(client, outsider_tok)
        sockets.extend([(c_ben, ws_ben), (c_mia, ws_mia), (c_kai, ws_kai), (c_out, ws_out)])

        for ws in (ws_ben, ws_mia, ws_kai):
            ws.send_json({"type": "lcall.join", "data": {"token": raw_token}})
            _recv_until(ws, {"lcall.joined"})

        # Outsider trying to inject offer/ICE/kick must be rejected
        ws_out.send_json(
            {"type": "lcall.offer", "data": {"link_id": link_id, "to_user_id": mia["id"], "sdp": {}}}
        )
        out_err = _recv_until(ws_out, {"lcall.error"})
        assert out_err["data"]["code"] == "not_in_call"

        # Non-creator Mia cannot kick Kai
        ws_mia.send_json(
            {"type": "lcall.kick", "data": {"link_id": link_id, "target_user_id": kai["id"]}}
        )
        mia_err = _recv_until(ws_mia, {"lcall.error"})
        assert mia_err["data"]["code"] == "forbidden"

        # Creator Ben removes Kai via REST -> Kai receives lcall.removed, Ben gets peer_left
        rm_res = client.delete(
            f"/call-links/{link_id}/participants/{kai['id']}",
            headers={"Authorization": f"Bearer {ben_tok}"},
        )
        assert rm_res.status_code == 200
        kai_removed = _recv_until(ws_kai, {"lcall.removed"})
        assert kai_removed["data"]["link_id"] == link_id
        ben_left = _recv_until(ws_ben, {"lcall.peer_left"})
        assert ben_left["data"]["user_id"] == kai["id"]
        assert ben_left["data"]["reason"] == "removed"

        # Removed Kai can no longer send signaling events
        ws_kai.send_json(
            {"type": "lcall.ice", "data": {"link_id": link_id, "to_user_id": mia["id"], "candidate": {}}}
        )
        kai_err = _recv_until(ws_kai, {"lcall.error"})
        assert kai_err["data"]["code"] == "not_in_call"

        # Creator deletes link -> remaining participants receive lcall.ended
        del_res = client.delete(
            f"/call-links/{link_id}",
            headers={"Authorization": f"Bearer {ben_tok}"},
        )
        assert del_res.status_code == 200
        mia_ended = _recv_until(ws_mia, {"lcall.ended"})
        assert mia_ended["data"]["reason"] == "link_deleted"
        ben_ended = _recv_until(ws_ben, {"lcall.ended"})
        assert ben_ended["data"]["reason"] == "link_deleted"
    finally:
        for ctx, _ws in sockets:
            try:
                ctx.__exit__(None, None, None)
            except Exception:
                pass
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()


def test_call_link_create_rate_limit_and_midcall_expiry(tmp_path: Path) -> None:
    client, SessionLocal, engine = _make_client(tmp_path)
    sockets: list[tuple[Any, Any]] = []
    try:
        pav_tok, _ = _login(client, "pavitar")
        mia_tok, mia = _login(client, "mia")
        headers = {"Authorization": f"Bearer {pav_tok}"}

        # 10 create calls succeed, 11th hits 429 rate limit
        last_link_id = 0
        last_token = ""
        for _ in range(10):
            r = client.post("/call-links", headers=headers, json={"call_type": "video"})
            assert r.status_code == 201
            last_link_id = r.json()["id"]
            last_token = r.json()["token"]

        r11 = client.post("/call-links", headers=headers, json={"call_type": "video"})
        assert r11.status_code == 429

        # Join call, expire link in DB mid-call -> next signaling event ends call
        c_pav, ws_pav = _auth_ws(client, pav_tok)
        c_mia, ws_mia = _auth_ws(client, mia_tok)
        sockets.extend([(c_pav, ws_pav), (c_mia, ws_mia)])
        ws_pav.send_json({"type": "lcall.join", "data": {"token": last_token}})
        _recv_until(ws_pav, {"lcall.joined"})
        ws_mia.send_json({"type": "lcall.join", "data": {"token": last_token}})
        _recv_until(ws_mia, {"lcall.joined"})

        with SessionLocal() as db:
            row = db.get(CallLink, last_link_id)
            assert row is not None
            row.expires_at = utcnow() - timedelta(seconds=5)
            db.commit()

        ws_pav.send_json(
            {"type": "lcall.offer", "data": {"link_id": last_link_id, "to_user_id": mia["id"], "sdp": {}}}
        )
        ended_pav = _recv_until(ws_pav, {"lcall.ended"})
        ended_mia = _recv_until(ws_mia, {"lcall.ended"})
        assert ended_pav["data"]["reason"] == "link_expired"
        assert ended_mia["data"]["reason"] == "link_expired"
    finally:
        for ctx, _ws in sockets:
            try:
                ctx.__exit__(None, None, None)
            except Exception:
                pass
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()


def test_call_link_blocks_second_call_and_cleans_up_on_disconnect(tmp_path: Path) -> None:
    client, SessionLocal, engine = _make_client(tmp_path)
    sockets: list[tuple[Any, Any]] = []
    try:
        pav_tok, pav = _login(client, "pavitar")
        maya_tok, _maya = _login(client, "maya")

        link_res = client.post(
            "/call-links",
            headers={"Authorization": f"Bearer {pav_tok}"},
            json={"call_type": "video"},
        )
        assert link_res.status_code == 201
        raw_token = link_res.json()["token"]
        link_id = link_res.json()["id"]

        # Pavitar + Maya direct conversation id
        dm_res = client.post(
            "/conversations/direct",
            headers={"Authorization": f"Bearer {maya_tok}"},
            json={"user_id": pav["id"]},
        )
        assert dm_res.status_code == 200
        dm_id = dm_res.json()["id"]

        c_pav, ws_pav = _auth_ws(client, pav_tok)
        c_maya, ws_maya = _auth_ws(client, maya_tok)
        sockets.extend([(c_pav, ws_pav), (c_maya, ws_maya)])

        # Pavitar joins link call
        ws_pav.send_json({"type": "lcall.join", "data": {"token": raw_token}})
        _recv_until(ws_pav, {"lcall.joined"})

        # Maya trying 1:1 call to Pavitar gets call.busy
        ws_maya.send_json(
            {"type": "call.invite", "data": {"conversation_id": dm_id, "call_type": "audio"}}
        )
        busy = _recv_until(ws_maya, {"call.busy"})
        assert busy["data"]["reason"] == "busy"

        # Also join rate limit triggers after 15 attempts from Maya
        for _ in range(15):
            ws_maya.send_json({"type": "lcall.join", "data": {"token": "short"}})
            _recv_until(ws_maya, {"lcall.error"})
        ws_maya.send_json({"type": "lcall.join", "data": {"token": raw_token}})
        rl_err = _recv_until(ws_maya, {"lcall.error"})
        assert rl_err["data"]["code"] == "rate_limited"

        # Pavitar disconnects WS -> creator's GET /call-links shows 0 active participants
        c_pav.__exit__(None, None, None)
        sockets.remove((c_pav, ws_pav))

        list_res = client.get("/call-links", headers={"Authorization": f"Bearer {pav_tok}"})
        assert list_res.status_code == 200
        found = next(item for item in list_res.json() if item["id"] == link_id)
        assert found["participant_count"] == 0
    finally:
        for ctx, _ws in sockets:
            try:
                ctx.__exit__(None, None, None)
            except Exception:
                pass
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()


def test_call_link_spotlight_not_shared_across_participants(tmp_path: Path) -> None:
    import asyncio
    from app.realtime.group_calls import group_call_coordinator
    from app.realtime.link_calls import link_call_coordinator
    from app.realtime.ws import GROUP_CALL_EVENT_TYPES
    from app.models.user import User

    client, SessionLocal, engine = _make_client(tmp_path)
    sockets = []
    try:
        ben_tok, ben = _login(client, "ben")
        mia_tok, mia = _login(client, "mia")

        create_res = client.post(
            "/call-links",
            headers={"Authorization": f"Bearer {ben_tok}"},
            json={"name": "Local UI Spotlight Test", "call_type": "video"},
        )
        assert create_res.status_code == 201, create_res.text
        raw_token = create_res.json()["token"]

        # Verify over real TestClient WS that lcall.joined carries no shared spotlight_user_id
        c_ben, ws_ben = _auth_ws(client, ben_tok)
        sockets.append((c_ben, ws_ben))
        ws_ben.send_json({"type": "lcall.join", "data": {"token": raw_token}})
        ben_joined = _recv_until(ws_ben, {"lcall.joined"})
        assert "spotlight_user_id" not in ben_joined["data"]
        c_ben.__exit__(None, None, None)
        sockets.clear()

        # Verify coordinator dispatch ignores spotlight events with bounded async timeout
        assert "gcall.spotlight" not in GROUP_CALL_EVENT_TYPES

        class _DummyWS:
            def __init__(self) -> None:
                self.events: list[dict[str, Any]] = []

            async def send_json(self, data: dict[str, Any]) -> None:
                self.events.append(data)

        from contextlib import contextmanager

        @contextmanager
        def _open_db(_ws):
            db = SessionLocal()
            try:
                yield db
            finally:
                db.close()

        async def _verify_local_spotlight() -> None:
            with SessionLocal() as db:
                ben_user = db.get(User, ben["id"])
                mia_user = db.get(User, mia["id"])
                assert ben_user is not None and mia_user is not None

            ws_b, ws_m = _DummyWS(), _DummyWS()
            await link_call_coordinator.handle_event(
                ws_b, ben_user, "lcall.join", {"token": raw_token}, _open_db
            )
            await link_call_coordinator.handle_event(
                ws_m, mia_user, "lcall.join", {"token": raw_token}, _open_db
            )
            link_id = ws_b.events[0]["data"]["link_id"]

            await link_call_coordinator.handle_event(
                ws_b, ben_user, "lcall.spotlight", {"link_id": link_id, "target_user_id": mia["id"]}, _open_db
            )
            await group_call_coordinator.handle_event(
                ws_b, ben_user, "gcall.spotlight", {"call_id": "x", "target_user_id": mia["id"]}, _open_db
            )
            await link_call_coordinator.handle_event(
                ws_b, ben_user, "lcall.media", {"link_id": link_id, "muted": True}, _open_db
            )

            assert not any("spotlight" in e.get("type", "") for e in ws_m.events)
            assert any(
                e["type"] == "lcall.media" and e["data"]["user_id"] == ben["id"] and e["data"]["muted"] is True
                for e in ws_m.events
            )

            await link_call_coordinator.handle_event(
                ws_b, ben_user, "lcall.leave", {"link_id": link_id}, _open_db
            )
            await link_call_coordinator.handle_event(
                ws_m, mia_user, "lcall.leave", {"link_id": link_id}, _open_db
            )

        asyncio.run(asyncio.wait_for(_verify_local_spotlight(), timeout=5.0))
    finally:
        for ctx, _ws in sockets:
            try:
                ctx.__exit__(None, None, None)
            except Exception:
                pass
        app.dependency_overrides.clear()
        call_coordinator.clear_all()
        engine.dispose()
