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
