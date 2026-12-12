from contextlib import contextmanager
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app.core import firebase as firebase_core
from app.core.config import settings
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app
from app.models import User
from app.services import auth_service


@contextmanager
def _setup(tmp_path):
    db_file = tmp_path / "firebase_auth_test.db"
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
        app.dependency_overrides.clear()


def test_firebase_valid_token_creates_user_and_ignores_client_phone(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "firebase")
    monkeypatch.setattr(settings, "firebase_project_id", "signal-clone-e0251")
    monkeypatch.setattr(
        auth_service,
        "verify_firebase_id_token",
        lambda token, project_id: {
            "aud": project_id,
            "sub": "fb-uid-1",
            "phone_number": "+919876543210",
        },
    )

    with _setup(tmp_path) as (client, _):
        # Even if client sends an attacker phone field in body, only token claim is trusted
        res = client.post(
            "/auth/firebase",
            json={"id_token": "mock-firebase-jwt-token", "phone": "+911111111111"},
        )
        assert res.status_code == 200
        body = res.json()
        assert body["is_new_user"] is True
        assert body["user"]["phone"] == "+919876543210"

        me = client.get("/me", headers={"Authorization": f"Bearer {body['access_token']}"})
        assert me.status_code == 200
        assert me.json()["phone"] == "+919876543210"


def test_firebase_existing_phone_reuses_user_no_duplicate(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "firebase")
    monkeypatch.setattr(settings, "firebase_project_id", "signal-clone-e0251")
    monkeypatch.setattr(
        auth_service,
        "verify_firebase_id_token",
        lambda token, project_id: {
            "aud": project_id,
            "sub": "fb-pavitar",
            "phone_number": "+919306604268",
        },
    )

    with _setup(tmp_path) as (client, TestSession):
        with TestSession() as db:
            count_before = db.scalar(select(func.count(User.id)))

        res = client.post("/auth/firebase", json={"id_token": "mock-pavitar-token"})
        assert res.status_code == 200
        data = res.json()
        assert data["is_new_user"] is False
        assert data["user"]["username"] == "pavitar"

        with TestSession() as db:
            count_after = db.scalar(select(func.count(User.id)))
        assert count_after == count_before


def test_firebase_mode_blocks_fixed_123456_for_phones_but_allows_usernames(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "firebase")
    monkeypatch.setattr(settings, "firebase_project_id", "signal-clone-e0251")

    with _setup(tmp_path) as (client, _):
        # Fixed 123456 must fail for phone numbers in firebase mode
        phone_123 = client.post(
            "/auth/verify-otp",
            json={"identifier": "+919876543210", "code": "123456"},
        )
        assert phone_123.status_code == 401

        seeded_phone_123 = client.post(
            "/auth/verify-otp",
            json={"identifier": "+919306604268", "code": "123456"},
        )
        assert seeded_phone_123.status_code == 401

        # Username login & demo accounts continue working with 123456
        req_u = client.post("/auth/request-otp", json={"identifier": "maya"})
        assert req_u.status_code == 200
        assert req_u.json()["otp_provider"] == "mock"

        ver_u = client.post("/auth/verify-otp", json={"identifier": "maya", "code": "123456"})
        assert ver_u.status_code == 200
        assert ver_u.json()["user"]["username"] == "maya"


def test_firebase_mode_indian_numbers_only(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "firebase")
    monkeypatch.setattr(settings, "firebase_project_id", "signal-clone-e0251")

    with _setup(tmp_path) as (client, _):
        us_req = client.post("/auth/request-otp", json={"identifier": "+14155550101"})
        assert us_req.status_code == 422

        in_req = client.post("/auth/request-otp", json={"identifier": "9876543210"})
        assert in_req.status_code == 200
        assert in_req.json()["identifier"] == "+919876543210"
        assert in_req.json()["otp_provider"] == "firebase"

        # Non-Indian phone claim inside Firebase token is also rejected
        monkeypatch.setattr(
            auth_service,
            "verify_firebase_id_token",
            lambda token, project_id: {"aud": project_id, "sub": "u", "phone_number": "+14155550101"},
        )
        us_tok = client.post("/auth/firebase", json={"id_token": "mock-us-token"})
        assert us_tok.status_code == 422


def test_firebase_invalid_or_expired_token_rejected(tmp_path, monkeypatch):
    monkeypatch.setattr(settings, "otp_provider", "firebase")
    monkeypatch.setattr(settings, "firebase_project_id", "signal-clone-e0251")

    def _fail(_token, _project_id):
        raise ValueError("Token expired")

    monkeypatch.setattr(auth_service, "verify_firebase_id_token", _fail)

    with _setup(tmp_path) as (client, _):
        res = client.post("/auth/firebase", json={"id_token": "expired-firebase-token"})
        assert res.status_code == 401


def test_firebase_verifier_enforces_audience_and_phone_claim(monkeypatch):
    captured = {}

    def _fake_google_verify(tok, req, audience=None, clock_skew_in_seconds=0):
        captured["audience"] = audience
        return {"aud": audience, "sub": "abc"}  # missing phone_number

    monkeypatch.setattr(firebase_core.google_id_token, "verify_firebase_token", _fake_google_verify)
    try:
        firebase_core.verify_firebase_id_token("fake-jwt", "signal-clone-e0251")
        assert False, "Expected ValueError when phone_number missing"
    except ValueError as exc:
        assert "phone_number" in str(exc)
    assert captured["audience"] == "signal-clone-e0251"
