from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from sqlalchemy.orm import Session

from app import models  # noqa: F401 - register ORM metadata
from app.api.routes import (
    auth,
    call_links,
    calls,
    contacts,
    conversations,
    messages,
    uploads,
    users,
)
from app.core.config import settings
from app.core.openapi_docs import API_DESCRIPTION, API_TITLE, API_VERSION, OPENAPI_TAGS
from app.db.base import Base
from app.db.seed import seed_database
from app.db.session import SessionLocal, engine, get_db
from app.realtime import ws
from app.schemas.common import HealthOut
from app.services.disappearing_service import purge_expired_messages


@asynccontextmanager
async def lifespan(_app: FastAPI):
    """Initialize database schema and seed demo data on empty database."""
    settings.upload_path.mkdir(parents=True, exist_ok=True)
    settings.attachment_path.mkdir(parents=True, exist_ok=True)
    Base.metadata.create_all(bind=engine)
    if settings.seed_on_startup:
        with SessionLocal() as db:
            seed_database(db)
            purge_expired_messages(db)
    else:
        with SessionLocal() as db:
            purge_expired_messages(db)
    yield


settings.upload_path.mkdir(parents=True, exist_ok=True)
app = FastAPI(
    title=API_TITLE,
    version=API_VERSION,
    description=API_DESCRIPTION,
    openapi_tags=OPENAPI_TAGS,
    swagger_ui_parameters={"persistAuthorization": True},
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(users.router)
app.include_router(contacts.router)
app.include_router(conversations.router)
app.include_router(messages.router)
app.include_router(uploads.router)
app.include_router(calls.router)
app.include_router(call_links.router)
app.include_router(ws.router)
app.mount("/uploads", StaticFiles(directory=str(settings.upload_path)), name="uploads")


@app.get(
    "/health",
    tags=["health"],
    summary="Check API and SQLite health",
    response_model=HealthOut,
)
def health_check(db: Session = Depends(get_db)) -> HealthOut:
    """Verify API and database availability."""
    db.execute(text("SELECT 1"))
    return HealthOut(status="ok", db="connected", service=settings.app_name)
