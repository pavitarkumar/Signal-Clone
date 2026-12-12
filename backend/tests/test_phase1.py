from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.seed import seed_database
from app.main import app
from app.models import Conversation, Message, User


def test_health_check():
    with TestClient(app) as client:
        res = client.get("/health")
    assert res.status_code == 200
    body = res.json()
    assert body["status"] == "ok"
    assert body["db"] == "connected"


def test_seed_is_idempotent(tmp_path):
    db_file = tmp_path / "seed_test.db"
    engine = create_engine(f"sqlite:///{db_file}", connect_args={"check_same_thread": False})
    Base.metadata.create_all(bind=engine)
    Session = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with Session() as db:
        first_run = seed_database(db)
        second_run = seed_database(db)

        user_count = db.scalar(select(func.count(User.id)))
        direct_count = db.scalar(select(func.count(Conversation.id)).where(Conversation.type == "direct"))
        group_count = db.scalar(select(func.count(Conversation.id)).where(Conversation.type == "group"))
        msg_count = db.scalar(select(func.count(Message.id)))

    assert first_run is True
    assert second_run is False
    assert user_count >= 8
    assert direct_count >= 6
    assert group_count >= 3
    assert msg_count >= 100
