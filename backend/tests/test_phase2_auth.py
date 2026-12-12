from datetime import datetime, timedelta, timezone
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, select
from sqlalchemy.orm import sessionmaker

import pytest
from app.core.config import settings
from app.core.security import hash_token
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models.user import Session as UserSession


@pytest.fixture(autouse=True)
def _force_mock_otp_mode(monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "mock")


def _make_client(tmp_path):
    db_file = tmp_path / "auth_test.db"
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


def test_correct_otp_new_user_and_profile(tmp_path):
    client, _ = _make_client(tmp_path)
    try:
        req = client.post("/auth/request-otp", json={"identifier": "+15550009999"})
        assert req.status_code == 200
        assert req.json()["identifier_type"] == "phone"

        ver = client.post(
            "/auth/verify-otp",
            json={"identifier": "+15550009999", "code": "123456"},
        )
        assert ver.status_code == 200
        body = ver.json()
        assert body["is_new_user"] is True
        token = body["access_token"]

        me = client.get("/me", headers={"Authorization": f"Bearer {token}"})
        assert me.status_code == 200
        assert me.json()["phone"] == "+15550009999"

        patched = client.patch(
            "/me",
            headers={"Authorization": f"Bearer {token}"},
            json={"display_name": "Alex Rivera", "about": "Hello Signal"},
        )
        assert patched.status_code == 200
        assert patched.json()["display_name"] == "Alex Rivera"
    finally:
        app.dependency_overrides.clear()


def test_wrong_otp_rejected(tmp_path):
    client, _ = _make_client(tmp_path)
    try:
        res = client.post(
            "/auth/verify-otp",
            json={"identifier": "pavitar", "code": "000000"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_existing_user_by_phone_or_username_skips_profile(tmp_path):
    client, _ = _make_client(tmp_path)
    try:
        by_phone = client.post(
            "/auth/verify-otp",
            json={"identifier": "+919306604268", "code": "123456"},
        )
        assert by_phone.status_code == 200
        assert by_phone.json()["is_new_user"] is False
        assert by_phone.json()["user"]["username"] == "pavitar"

        by_username = client.post(
            "/auth/verify-otp",
            json={"identifier": "maya", "code": "123456"},
        )
        assert by_username.status_code == 200
        assert by_username.json()["is_new_user"] is False
        assert by_username.json()["user"]["display_name"] == "Maya Johnson"
    finally:
        app.dependency_overrides.clear()


def test_missing_or_expired_token(tmp_path):
    client, TestSession = _make_client(tmp_path)
    try:
        assert client.get("/me").status_code == 401
        assert client.get("/me", headers={"Authorization": "Bearer bogus"}).status_code == 401

        ver = client.post(
            "/auth/verify-otp",
            json={"identifier": "pavitar", "code": "123456"},
        )
        token = ver.json()["access_token"]

        with TestSession() as db:
            row = db.scalar(select(UserSession).where(UserSession.token_hash == hash_token(token)))
            row.expires_at = datetime.now(timezone.utc) - timedelta(minutes=5)
            db.commit()

        expired_res = client.get("/me", headers={"Authorization": f"Bearer {token}"})
        assert expired_res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_logout_invalidates_token(tmp_path):
    client, _ = _make_client(tmp_path)
    try:
        ver = client.post(
            "/auth/verify-otp",
            json={"identifier": "pavitar", "code": "123456"},
        )
        token = ver.json()["access_token"]
        headers = {"Authorization": f"Bearer {token}"}

        assert client.get("/me", headers=headers).status_code == 200
        out = client.post("/auth/logout", headers=headers)
        assert out.status_code == 200
        assert out.json() == {"ok": True}
        assert client.get("/me", headers=headers).status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_avatar_upload_validation(tmp_path):
    client, _ = _make_client(tmp_path)
    try:
        ver = client.post(
            "/auth/verify-otp",
            json={"identifier": "pavitar", "code": "123456"},
        )
        headers = {"Authorization": f"Bearer {ver.json()['access_token']}"}

        bad = client.post(
            "/uploads",
            headers=headers,
            files={"file": ("note.txt", b"hello", "text/plain")},
        )
        assert bad.status_code == 400

        ok = client.post(
            "/uploads",
            headers=headers,
            files={"file": ("avatar.png", b"\x89PNG\r\n\x1a\nfake", "image/png")},
        )
        assert ok.status_code == 200
        assert ok.json()["url"].startswith("/uploads/")
    finally:
        app.dependency_overrides.clear()
