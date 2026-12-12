from pathlib import Path
import re
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import get_db
from app.main import app


def test_openapi_schema_docs_metadata_tags_security_and_examples() -> None:
    with TestClient(app) as client:
        docs_res = client.get("/docs")
        assert docs_res.status_code == 200
        assert "SwaggerUIBundle" in docs_res.text

        openapi_res = client.get("/openapi.json")
        assert openapi_res.status_code == 200
        spec = openapi_res.json()

    info = spec["info"]
    assert "Relay" in info["title"]
    assert info["version"] == "1.0.0"
    desc = info["description"].lower()
    assert "simulated" in desc
    assert "/ws" in desc
    assert "typing.start" in desc
    assert "message.new" in desc
    assert "call.invite" in desc
    assert "gcall.start" in desc

    tag_names = {t["name"] for t in spec.get("tags", [])}
    expected_tags = {"auth", "users", "contacts", "conversations", "messages", "uploads", "calls"}
    assert expected_tags.issubset(tag_names)

    sec_schemes = spec.get("components", {}).get("securitySchemes", {})
    assert "BearerAuth" in sec_schemes
    assert sec_schemes["BearerAuth"]["type"] == "http"
    assert sec_schemes["BearerAuth"]["scheme"] == "bearer"

    # Every route must have a tag, short summary, and protected routes must attach BearerAuth
    all_codes: set[str] = set()
    public_paths = {"/health", "/auth/request-otp", "/auth/verify-otp", "/auth/firebase"}
    for path, methods in spec["paths"].items():
        for method, op in methods.items():
            assert op.get("tags"), f"{method.upper()} {path} missing tags"
            assert op.get("summary"), f"{method.upper()} {path} missing summary"
            responses = op.get("responses", {})
            assert responses, f"{method.upper()} {path} missing responses"
            all_codes.update(responses.keys())
            if path not in public_paths:
                assert {"BearerAuth": []} in op.get("security", []), (
                    f"{method.upper()} {path} missing BearerAuth requirement"
                )

    for code in ("401", "403", "404", "422"):
        assert code in all_codes

    # Safe examples only — verify no real phone numbers or sensitive keys appear in schema
    raw_spec = openapi_res.text
    assert not re.search(r"\+91(?!9999900001)\d{10}", raw_spec)
    assert "AIzaSy" not in raw_spec


def test_swagger_authorize_bearer_token_flow_works(tmp_path: Path) -> None:
    db_file = tmp_path / "docs_auth.db"
    engine = create_engine(
        f"sqlite:///{db_file}",
        connect_args={"check_same_thread": False},
        future=True,
    )
    Base.metadata.create_all(bind=engine)
    TestingSession = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)

    with TestingSession() as db:
        seed_database(db)

    def override_db():
        db = TestingSession()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app) as client:
            # 1. Protected route without token returns 401
            unauth = client.get("/me")
            assert unauth.status_code == 401

            # 2. Authenticate with demo example payload -> Bearer token
            login = client.post(
                "/auth/verify-otp",
                json={"identifier": "pavitar", "code": "123456"},
            )
            assert login.status_code == 200
            token = login.json()["access_token"]

            # 3. Pass Authorization: Bearer <token> just like Swagger UI Authorize button
            headers = {"Authorization": f"Bearer {token}"}
            me = client.get("/me", headers=headers)
            assert me.status_code == 200
            assert me.json()["username"] == "pavitar"

            ice = client.get("/calls/ice-servers", headers=headers)
            assert ice.status_code == 200
            ice_json = ice.json()
            assert "ice_servers" in ice_json and "has_turn" in ice_json

            group_active = client.get("/calls/group-active", headers=headers)
            assert group_active.status_code == 200
            assert group_active.json() == {"active_calls": []}

            out = client.post("/auth/logout", headers=headers)
            assert out.status_code == 200
            assert out.json() == {"ok": True}
    finally:
        app.dependency_overrides.clear()
        engine.dispose()
