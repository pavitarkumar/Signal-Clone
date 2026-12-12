from typing import Literal
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.core.deps import get_current_user
from app.db.session import get_db
from app.models.user import User
from app.schemas.common import (
    AttachmentUploadOut,
    AvatarUploadOut,
    ErrorOut,
    RESP_401,
    RESP_403,
    RESP_404,
    RESP_422,
)
from app.services.auth_service import AuthServiceError
from app.services.upload_service import (
    resolve_attachment_for_download,
    save_uploaded_attachment,
    save_uploaded_image,
)

router = APIRouter(tags=["uploads"])


@router.post(
    "/uploads",
    response_model=AvatarUploadOut | AttachmentUploadOut,
    summary="Upload a validated avatar image or private chat attachment",
    responses={
        **RESP_401,
        **RESP_422,
        400: {"model": ErrorOut, "description": "Unsupported or invalid file content"},
        413: {"model": ErrorOut, "description": "File exceeds 5 MB image or 10 MB document limit"},
    },
)
async def upload_file(
    file: UploadFile = File(...),
    kind: Literal["avatar", "attachment"] = Query(default="avatar"),
    current_user: User = Depends(get_current_user),
) -> dict[str, str | int]:
    """Upload a validated avatar image or private chat attachment."""
    try:
        if kind == "attachment":
            return await save_uploaded_attachment(file, uploader_id=current_user.id)
        return await save_uploaded_image(file)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc


@router.get(
    "/attachments/{attachment_id}",
    response_class=FileResponse,
    summary="Download a private attachment (conversation members only)",
    responses={
        200: {"description": "Attachment file stream"},
        **RESP_401,
        **RESP_403,
        **RESP_404,
    },
)
def download_attachment(
    attachment_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> FileResponse:
    """Download a chat attachment only if caller is an authorized conversation member."""
    try:
        att, disk_path, is_image = resolve_attachment_for_download(
            db, attachment_id=attachment_id, viewer_id=current_user.id
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return FileResponse(
        path=disk_path,
        media_type=att.mime_type,
        filename=att.file_name,
        content_disposition_type="inline" if is_image else "attachment",
        headers={
            "X-Content-Type-Options": "nosniff",
            "Cache-Control": "private, no-store",
        },
    )
