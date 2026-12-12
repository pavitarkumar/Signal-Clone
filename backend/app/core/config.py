from pathlib import Path
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Application settings loaded from environment variables."""

    app_name: str = "Signal Clone API"
    env: str = "development"
    database_url: str = "sqlite:///./signal_clone.db"
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    session_ttl_hours: int = 168
    upload_dir: str = "uploads"
    max_upload_mb: int = 10
    seed_on_startup: bool = True
    otp_provider: str = "mock"
    firebase_project_id: str = ""
    stun_urls: str = "stun:stun.l.google.com:19302,stun:stun1.l.google.com:19302"
    turn_urls: str = ""
    turn_username: str = ""
    turn_credential: str = ""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def stun_url_list(self) -> list[str]:
        return [u.strip() for u in self.stun_urls.split(",") if u.strip()]

    @property
    def turn_url_list(self) -> list[str]:
        return [u.strip() for u in self.turn_urls.split(",") if u.strip()]

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip().rstrip("/") for o in self.cors_origins.split(",") if o.strip()]

    @property
    def upload_path(self) -> Path:
        return Path(self.upload_dir)

    @property
    def attachment_path(self) -> Path:
        return self.upload_path.parent / f"{self.upload_path.name}_attachments"


settings = Settings()
