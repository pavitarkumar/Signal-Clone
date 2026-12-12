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
    db_file = tmp_path / "phase6_test.db"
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


def _auth_headers(client: TestClient, identifier: str) -> dict[str, str]:
    res = client.post("/auth/verify-otp", json={"identifier": identifier, "code": "123456"})
    assert res.status_code == 200
    return {"Authorization": f"Bearer {res.json()['access_token']}"}


def test_contacts_list_add_and_user_search(tmp_path):
    with _setup(tmp_path) as (client, TestSession):
        maya_h = _auth_headers(client, "maya")
        # Maya starts with only Pavitar as a seeded contact
        initial = client.get("/contacts", headers=maya_h)
        assert initial.status_code == 200
        assert len(initial.json()) == 1

        # Search users by query (excludes self)
        found = client.get("/users/search?q=kai", headers=maya_h)
        assert found.status_code == 200
        assert any(u["username"] == "kai" for u in found.json())
        assert all(u["username"] != "maya" for u in found.json())

        # Add Kai by identifier with nickname
        added = client.post(
            "/contacts",
            headers=maya_h,
            json={"identifier": "kai", "nickname": "Kai (Work)"},
        )
        assert added.status_code == 200
        assert added.json()["nickname"] == "Kai (Work)"

        # Re-adding updates without duplicating
        updated = client.post(
            "/contacts",
            headers=maya_h,
            json={"user_id": added.json()["user_id"], "nickname": "Kai Updated"},
        )
        assert updated.status_code == 200
        assert updated.json()["nickname"] == "Kai Updated"
        assert len(client.get("/contacts", headers=maya_h).json()) == 2

        # Cannot add self
        with TestSession() as db:
            maya_id = db.scalar(select(User.id).where(User.username == "maya"))
        self_add = client.post("/contacts", headers=maya_h, json={"user_id": maya_id})
        assert self_add.status_code == 400


def test_timestamps_include_utc_offset(tmp_path):
    with _setup(tmp_path) as (client, _TestSession):
        maya_h = _auth_headers(client, "maya")
        convs = client.get("/conversations", headers=maya_h).json()
        assert len(convs) > 0
        conv_id = convs[0]["id"]
        assert convs[0]["updated_at"].endswith(("Z", "+00:00"))

        sent = client.post(
            f"/conversations/{conv_id}/messages",
            headers=maya_h,
            json={"client_id": "utc-check-1", "type": "text", "body": "Checking UTC offset"},
        )
        assert sent.status_code == 200
        assert sent.json()["created_at"].endswith(("Z", "+00:00"))

