from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import Conversation, User


def _setup(tmp_path):
    db_file = tmp_path / "phase3_test.db"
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

    app.dependency_overrides[get_db] = override_get_db
    return TestClient(app), TestSession


def _auth_headers(client: TestClient, identifier: str) -> dict[str, str]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_conversations_ordering_membership_and_unread(tmp_path):
    client, _ = _setup(tmp_path)
    try:
        headers = _auth_headers(client, "pavitar")
        res = client.get("/conversations", headers=headers)
        assert res.status_code == 200
        convs = res.json()

        # Pavitar has 6 direct + 3 groups = 9 conversations (excludes Maya<->Kai)
        assert len(convs) == 9
        timestamps = [c["updated_at"] for c in convs]
        assert timestamps == sorted(timestamps, reverse=True)

        by_title = {c["title"]: c for c in convs}
        assert by_title["Maya Johnson"]["unread_count"] == 1
        assert by_title["Roommates"]["unread_count"] > 0
        assert by_title["Maya Johnson"]["last_message"] is not None
    finally:
        app.dependency_overrides.clear()


def test_messages_cursor_pagination(tmp_path):
    client, _ = _setup(tmp_path)
    try:
        headers = _auth_headers(client, "pavitar")
        convs = client.get("/conversations", headers=headers).json()
        roommates = next(c for c in convs if c["title"] == "Roommates")

        page1 = client.get(
            f"/conversations/{roommates['id']}/messages?limit=5",
            headers=headers,
        )
        assert page1.status_code == 200
        d1 = page1.json()
        assert len(d1["items"]) == 5
        assert d1["has_more"] is True
        assert d1["next_before"] == d1["items"][0]["id"]
        assert [m["id"] for m in d1["items"]] == sorted(m["id"] for m in d1["items"])

        page2 = client.get(
            f"/conversations/{roommates['id']}/messages?before={d1['next_before']}&limit=5",
            headers=headers,
        )
        assert page2.status_code == 200
        d2 = page2.json()
        assert len(d2["items"]) == 5
        assert d2["items"][-1]["id"] < d1["items"][0]["id"]

        page3 = client.get(
            f"/conversations/{roommates['id']}/messages?before={d2['next_before']}&limit=10",
            headers=headers,
        )
        assert page3.status_code == 200
        d3 = page3.json()
        assert len(d3["items"]) == 6
        assert d3["has_more"] is False
        assert d3["next_before"] is None
    finally:
        app.dependency_overrides.clear()


def test_duplicate_direct_chat_prevented(tmp_path):
    client, TestSession = _setup(tmp_path)
    try:
        headers = _auth_headers(client, "pavitar")
        with TestSession() as db:
            maya = db.scalar(select(User).where(User.username == "maya"))
            ben = db.scalar(select(User).where(User.username == "ben"))

        # Existing direct chat with Maya should return the same ID twice
        r1 = client.post("/conversations/direct", headers=headers, json={"user_id": maya.id})
        r2 = client.post("/conversations/direct", headers=headers, json={"user_id": maya.id})
        assert r1.status_code == 200
        assert r2.status_code == 200
        assert r1.json()["id"] == r2.json()["id"]

        # New direct chat with Ben created once, then returned identically
        b1 = client.post("/conversations/direct", headers=headers, json={"user_id": ben.id})
        b2 = client.post("/conversations/direct", headers=headers, json={"user_id": ben.id})
        assert b1.status_code == 200
        assert b1.json()["id"] == b2.json()["id"]
    finally:
        app.dependency_overrides.clear()


def test_non_member_receives_403_and_missing_gets_404(tmp_path):
    client, TestSession = _setup(tmp_path)
    try:
        ben_headers = _auth_headers(client, "ben")
        with TestSession() as db:
            roommates = db.scalar(select(Conversation).where(Conversation.name == "Roommates"))

        forbidden = client.get(
            f"/conversations/{roommates.id}/messages",
            headers=ben_headers,
        )
        assert forbidden.status_code == 403

        missing = client.get("/conversations/999999/messages", headers=ben_headers)
        assert missing.status_code == 404
    finally:
        app.dependency_overrides.clear()
