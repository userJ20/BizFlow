from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db
from app.platform.dependencies import get_storage_tenant_id

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.settings.audit import append_audit_event
from app.modules.settings.backup_models import BackupRecord
from app.modules.settings.backup_service import create_backup
from app.modules.settings.models import OwnerSettings
from app.modules.settings.security import (
    is_temporarily_locked,
    record_failed_attempt,
    reset_failed_attempts,
    verify_app_password,
)


router = APIRouter(prefix="/settings/backup", tags=["Backup"])


class BackupCreateRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


@router.post("/create")
def create_backup_endpoint(
    payload: BackupCreateRequest,
    owner: Owner = Depends(get_current_owner),
    db: Session = Depends(get_db),
    tenant_id: str = Depends(get_storage_tenant_id),
):
    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner.id
        )
    )

    if (
        owner_settings is None
        or not owner_settings.app_password_enabled
        or not owner_settings.app_password_hash
    ):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Enable BizFlow App Password protection before creating backups.",
        )

    if is_temporarily_locked(owner_settings):
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Too many attempts. Try again after the lockout period.",
        )

    if not verify_app_password(
        payload.password,
        owner_settings.app_password_hash,
    ):
        record_failed_attempt(owner_settings)

        append_audit_event(
            db=db,
            owner_id=owner.id,
            action="backup_password_failed",
            category="backup",
            outcome="failure",
            details={
                "temporarily_locked": is_temporarily_locked(
                    owner_settings
                ),
            },
        )
        db.commit()

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect BizFlow App Password.",
        )

    reset_failed_attempts(owner_settings)

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="backup_started",
        category="backup",
        outcome="started",
    )
    db.commit()

    try:
        result = create_backup(payload.password, tenant_id=tenant_id)

        record = BackupRecord(
            owner_id=owner.id,
            filename=result["filename"],
            destination_label="Local laptop",
            size_bytes=result["size_bytes"],
            checksum_sha256=result["checksum_sha256"],
            status="verified",
            verified_at=datetime.now(timezone.utc),
        )

        db.add(record)

        append_audit_event(
            db=db,
            owner_id=owner.id,
            action="backup_completed",
            category="backup",
            outcome="success",
            resource_id=result["filename"],
            details={
                "size_bytes": result["size_bytes"],
                "document_count": result["document_count"],
                "verified": result["verified"],
            },
        )

        db.commit()
        db.refresh(record)

        return {
            "message": "Encrypted backup created and verified.",
            "backup": {
                "id": str(record.id),
                "filename": record.filename,
                "size_bytes": record.size_bytes,
                "checksum_sha256": record.checksum_sha256,
                "status": record.status,
                "created_at": record.created_at,
                "verified_at": record.verified_at,
                "document_count": result["document_count"],
            },
        }

    except Exception:
        db.rollback()

        append_audit_event(
            db=db,
            owner_id=owner.id,
            action="backup_failed",
            category="backup",
            outcome="failure",
            details={"reason": "backup_creation_or_verification_failed"},
        )
        db.commit()

        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail="Backup creation failed. Check the backend logs.",
        )


@router.get("/history")
def backup_history(
    owner: Owner = Depends(get_current_owner),
    db: Session = Depends(get_db),
):
    records = db.scalars(
        select(BackupRecord)
        .where(BackupRecord.owner_id == owner.id)
        .order_by(BackupRecord.created_at.desc())
        .limit(100)
    ).all()

    return {
        "backups": [
            {
                "id": str(record.id),
                "filename": record.filename,
                "destination_label": record.destination_label,
                "size_bytes": record.size_bytes,
                "checksum_sha256": record.checksum_sha256,
                "status": record.status,
                "created_at": record.created_at,
                "verified_at": record.verified_at,
            }
            for record in records
        ]
    }
