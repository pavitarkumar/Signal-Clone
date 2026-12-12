from datetime import datetime, timezone
import json
from pathlib import Path
import re
import uuid

from fastapi import UploadFile
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.base import utcnow
from app.models import Attachment, Message
from app.services.auth_service import AuthServiceError
from app.services.conversation_service import ensure_member_history_access

MAX_IMAGE_BYTES = 5 * 1024 * 1024
MAX_FILE_BYTES = 10 * 1024 * 1024

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}

ALLOWED_DOCUMENT_TYPES = {
    "application/pdf": ".pdf",
    "text/plain": ".txt",
    "text/csv": ".csv",
    "application/json": ".json",
    "application/zip": ".zip",
    "application/x-zip-compressed": ".zip",
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document": ".docx",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": ".xlsx",
}

EXT_TO_MIME = {
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".png": "image/png",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".pdf": "application/pdf",
    ".txt": "text/plain",
    ".csv": "text/csv",
    ".json": "application/json",
    ".zip": "application/zip",
    ".docx": "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
    ".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
}

EXT_FROM_STORED = {ext: mime for mime, ext in {**ALLOWED_IMAGE_TYPES, **ALLOWED_DOCUMENT_TYPES}.items()}
UPLOAD_KEY_PATTERN = re.compile(r"^[0-9]+_[0-9a-f]{32}\.[a-z0-9]+$")
_HTML_SNIFF = ("<!doctype", "<html", "<script", "<svg", "<iframe")


def _as_utc(dt: datetime) -> datetime:
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def sanitize_filename(raw_name: str | None, fallback_ext: str) -> str:
    clean = Path(raw_name or f"file{fallback_ext}").name.strip()
    clean = re.sub(r"[\r\n\x00-\x1f/\\]+", "_", clean)
    return (clean or f"file{fallback_ext}")[:200]


def resolve_allowed_mime(raw_content_type: str | None, filename: str | None) -> str:
    ct = (raw_content_type or "").split(";", 1)[0].strip().lower()
    if ct in ALLOWED_IMAGE_TYPES:
        return ct
    if ct in ALLOWED_DOCUMENT_TYPES:
        return "application/zip" if ct == "application/x-zip-compressed" else ct
    if ct in ("", "application/octet-stream") and filename:
        ext = Path(filename).suffix.lower()
        if ext in EXT_TO_MIME:
            return EXT_TO_MIME[ext]
    raise AuthServiceError(
        "Unsupported file type. Allowed: images (JPG/PNG/WebP/GIF) or PDF/TXT/CSV/JSON/ZIP/DOCX/XLSX.",
        400,
    )


def verify_file_signature(mime_type: str, data: bytes) -> None:
    """Validate file magic bytes or safe structured text against claimed MIME type."""
    if mime_type == "image/jpeg" and data.startswith(b"\xff\xd8\xff"):
        return
    if mime_type == "image/png" and data.startswith(b"\x89PNG\r\n\x1a\n"):
        return
    if mime_type == "image/webp" and len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return
    if mime_type == "image/gif" and data.startswith((b"GIF87a", b"GIF89a")):
        return
    if mime_type == "application/pdf" and data.startswith(b"%PDF-"):
        return
    if mime_type in (
        "application/zip",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    ) and data.startswith((b"PK\x03\x04", b"PK\x05\x06")):
        return
    if mime_type == "application/json":
        try:
            json.loads(data.decode("utf-8"))
            return
        except (UnicodeDecodeError, json.JSONDecodeError) as exc:
            raise AuthServiceError("Invalid JSON file content", 400) from exc
    if mime_type in ("text/plain", "text/csv"):
        if b"\x00" in data:
            raise AuthServiceError("Binary content is not allowed in text files", 400)
        try:
            decoded = data.decode("utf-8")
        except UnicodeDecodeError as exc:
            raise AuthServiceError("Text file must be valid UTF-8", 400) from exc
        head = decoded[:2048].lower()
        if any(marker in head for marker in _HTML_SNIFF):
            raise AuthServiceError("HTML or script content is not permitted", 400)
        return

    raise AuthServiceError("File content does not match its declared file type", 400)


async def save_uploaded_image(file: UploadFile) -> dict[str, str | int]:
    """Validate avatar image mime, magic bytes, and 5 MB limit, store on disk."""
    content_type = (file.content_type or "").split(";", 1)[0].strip().lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise AuthServiceError("Only image files (JPEG, PNG, WebP, GIF) are allowed", 400)

    data = await file.read()
    size = len(data)
    if size == 0:
        raise AuthServiceError("Uploaded file is empty", 400)
    if size > MAX_IMAGE_BYTES:
        raise AuthServiceError("Image exceeds the 5 MB size limit", 413)

    verify_file_signature(content_type, data)

    settings.upload_path.mkdir(parents=True, exist_ok=True)
    ext = ALLOWED_IMAGE_TYPES[content_type]
    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest: Path = settings.upload_path / stored_name
    dest.write_bytes(data)

    return {
        "file_name": sanitize_filename(file.filename, ext),
        "mime_type": content_type,
        "size": size,
        "url": f"/uploads/{stored_name}",
    }


async def save_uploaded_attachment(file: UploadFile, uploader_id: int) -> dict[str, str | int]:
    """Validate chat attachment (5 MB image / 10 MB file + magic bytes) in private dir."""
    mime_type = resolve_allowed_mime(file.content_type, file.filename)
    is_image = mime_type in ALLOWED_IMAGE_TYPES
    limit_bytes = MAX_IMAGE_BYTES if is_image else MAX_FILE_BYTES
    limit_mb = 5 if is_image else 10

    data = await file.read()
    size = len(data)
    if size == 0:
        raise AuthServiceError("Uploaded file is empty", 400)
    if size > limit_bytes:
        kind_label = "Image" if is_image else "File"
        raise AuthServiceError(f"{kind_label} exceeds the {limit_mb} MB size limit", 413)

    verify_file_signature(mime_type, data)

    ext = ALLOWED_IMAGE_TYPES.get(mime_type) or ALLOWED_DOCUMENT_TYPES[mime_type]
    settings.attachment_path.mkdir(parents=True, exist_ok=True)
    stored_name = f"{uploader_id}_{uuid.uuid4().hex}{ext}"
    (settings.attachment_path / stored_name).write_bytes(data)

    return {
        "upload_key": stored_name,
        "file_name": sanitize_filename(file.filename, ext),
        "mime_type": mime_type,
        "size": size,
        "kind": "image" if is_image else "file",
        "url": "",
    }


def validate_pending_upload(upload_key: str, sender_id: int) -> tuple[Path, str, int, bool]:
    """Ensure upload_key belongs to sender_id and exists safely inside private attachment dir."""
    if not UPLOAD_KEY_PATTERN.fullmatch(upload_key) or not upload_key.startswith(f"{sender_id}_"):
        raise AuthServiceError("Invalid attachment reference", 400)

    base = settings.attachment_path.resolve()
    target = (base / upload_key).resolve()
    if target.parent != base or not target.is_file():
        raise AuthServiceError("Uploaded attachment file was not found", 404)

    ext = target.suffix.lower()
    mime_type = EXT_TO_MIME.get(ext) or EXT_FROM_STORED.get(ext, "application/octet-stream")
    is_image = mime_type in ALLOWED_IMAGE_TYPES
    size = target.stat().st_size
    if size <= 0 or size > (MAX_IMAGE_BYTES if is_image else MAX_FILE_BYTES):
        raise AuthServiceError("Attachment size out of bounds", 400)
    return target, mime_type, size, is_image


def resolve_attachment_for_download(
    db: Session, attachment_id: int, viewer_id: int
) -> tuple[Attachment, Path, bool]:
    """Enforce membership, history window, and expiration before returning local attachment path."""
    att = db.get(Attachment, attachment_id)
    if att is None:
        raise AuthServiceError("Attachment not found", 404)
    msg = db.scalar(select(Message).where(Message.id == att.message_id))
    if msg is None:
        raise AuthServiceError("Attachment not found", 404)

    _conv, my_member = ensure_member_history_access(db, msg.conversation_id, viewer_id)
    now_check = utcnow()
    if (
        _as_utc(msg.created_at) < _as_utc(my_member.joined_at)
        or (my_member.left_at is not None and _as_utc(msg.created_at) > _as_utc(my_member.left_at))
        or (msg.expires_at is not None and _as_utc(msg.expires_at) <= now_check)
    ):
        raise AuthServiceError("Attachment not found", 404)

    stored_key = Path(att.url).name
    if not UPLOAD_KEY_PATTERN.fullmatch(stored_key):
        raise AuthServiceError("Attachment storage reference is invalid", 404)

    base = settings.attachment_path.resolve()
    target = (base / stored_key).resolve()
    if target.parent != base or not target.is_file():
        raise AuthServiceError("Attachment file missing on server", 404)

    is_image = att.mime_type in ALLOWED_IMAGE_TYPES
    return att, target, is_image
