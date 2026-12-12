import uuid
from pathlib import Path

from fastapi import UploadFile

from app.core.config import settings
from app.services.auth_service import AuthServiceError

ALLOWED_IMAGE_TYPES = {
    "image/jpeg": ".jpg",
    "image/png": ".png",
    "image/webp": ".webp",
    "image/gif": ".gif",
}


async def save_uploaded_image(file: UploadFile) -> dict[str, str | int]:
    """Validate image mime type and size, store on disk, and return metadata."""
    content_type = (file.content_type or "").lower()
    if content_type not in ALLOWED_IMAGE_TYPES:
        raise AuthServiceError("Only image files (JPEG, PNG, WebP, GIF) are allowed", 400)

    data = await file.read()
    size = len(data)
    max_bytes = settings.max_upload_mb * 1024 * 1024
    if size == 0:
        raise AuthServiceError("Uploaded file is empty", 400)
    if size > max_bytes:
        raise AuthServiceError(
            f"Image exceeds the {settings.max_upload_mb} MB size limit", 413
        )

    settings.upload_path.mkdir(parents=True, exist_ok=True)
    ext = ALLOWED_IMAGE_TYPES[content_type]
    stored_name = f"{uuid.uuid4().hex}{ext}"
    dest: Path = settings.upload_path / stored_name
    dest.write_bytes(data)

    return {
        "file_name": file.filename or stored_name,
        "mime_type": content_type,
        "size": size,
        "url": f"/uploads/{stored_name}",
    }
