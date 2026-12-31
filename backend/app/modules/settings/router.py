
import time
import uuid

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_google_authenticated_owner
from app.modules.settings.audit import append_audit_event
from app.modules.settings.models import OwnerSettings
from app.modules.settings.security import (
    hash_app_password,
    is_temporarily_locked,
    record_failed_attempt,
    reset_failed_attempts,
    verify_app_password,
)


router = APIRouter(prefix="/settings", tags=["Settings"])


class PasswordSetupRequest(BaseModel):
    password: str = Field(min_length=8, max_length=128)


class PasswordVerifyRequest(BaseModel):
    password: str = Field(min_length=1, max_length=128)


class PasswordChangeRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=8, max_length=128)


class PasswordDisableRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)


class AutoLockRequest(BaseModel):
    minutes: int = Field(ge=1, le=120)


def get_or_create_owner_settings(
    db: Session,
    owner_id: uuid.UUID,
) -> OwnerSettings:
    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner_id
        )
    )

    if owner_settings is None:
        owner_settings = OwnerSettings(owner_id=owner_id)
        db.add(owner_settings)
        db.flush()

    return owner_settings


def require_correct_password(
    db: Session,
    owner: Owner,
    owner_settings: OwnerSettings,
    password: str,
    action: str,
) -> None:
    if not owner_settings.app_password_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="App password has not been configured.",
        )

    if is_temporarily_locked(owner_settings):
        append_audit_event(
            db=db,
            owner_id=owner.id,
            action=f"{action}_blocked",
            category="security",
            outcome="blocked",
            details={"reason": "temporary_lockout"},
        )
        db.commit()

        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="Too many attempts. Try again after the lockout period.",
        )

    if not verify_app_password(
        password,
        owner_settings.app_password_hash,
    ):
        record_failed_attempt(owner_settings)

        append_audit_event(
            db=db,
            owner_id=owner.id,
            action=f"{action}_failed",
            category="security",
            outcome="failure",
            details={
                "failed_attempts": owner_settings.failed_attempts,
                "temporarily_locked": is_temporarily_locked(
                    owner_settings
                ),
            },
        )

        db.commit()

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Incorrect app password.",
        )


@router.get("/security/status")
def security_status(
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
):
    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner.id
        )
    )

    if owner_settings is None:
        return {
            "app_password_enabled": False,
            "auto_lock_minutes": 5,
            "temporarily_locked": False,
        }

    return {
        "app_password_enabled": owner_settings.app_password_enabled,
        "auto_lock_minutes": owner_settings.auto_lock_minutes,
        "temporarily_locked": is_temporarily_locked(owner_settings),
    }


@router.post("/security/password/setup")
def setup_password(
    payload: PasswordSetupRequest,
    request: Request,
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
):
    owner_settings = get_or_create_owner_settings(db, owner.id)

    if owner_settings.app_password_hash:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="An app password already exists. Use the change-password option.",
        )

    owner_settings.app_password_hash = hash_app_password(payload.password)
    owner_settings.app_password_enabled = True
    reset_failed_attempts(owner_settings)

    request.session["app_password_last_activity_at"] = time.time()

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="app_password_created",
        category="security",
        outcome="success",
    )

    db.commit()

    return {"message": "App password created and enabled."}


@router.post("/security/password/verify")
def verify_password(
    payload: PasswordVerifyRequest,
    request: Request,
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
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
        request.session.pop("app_password_last_activity_at", None)
        return {"verified": True, "message": "Password protection is not enabled."}

    require_correct_password(
        db,
        owner,
        owner_settings,
        payload.password,
        "app_password_verification",
    )

    reset_failed_attempts(owner_settings)

    request.session["app_password_last_activity_at"] = time.time()

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="app_password_verified",
        category="security",
        outcome="success",
    )

    db.commit()

    return {"verified": True, "message": "BizFlow unlocked successfully."}


@router.post("/security/password/change")
def change_password(
    payload: PasswordChangeRequest,
    request: Request,
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
):
    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner.id
        )
    )

    if owner_settings is None or not owner_settings.app_password_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No app password has been configured.",
        )

    require_correct_password(
        db,
        owner,
        owner_settings,
        payload.current_password,
        "app_password_change",
    )

    owner_settings.app_password_hash = hash_app_password(
        payload.new_password
    )
    owner_settings.app_password_enabled = True
    reset_failed_attempts(owner_settings)

    request.session["app_password_last_activity_at"] = time.time()

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="app_password_changed",
        category="security",
        outcome="success",
    )

    db.commit()

    return {"message": "App password changed successfully."}


@router.post("/security/password/disable")
def disable_password(
    payload: PasswordDisableRequest,
    request: Request,
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
):
    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner.id
        )
    )

    if owner_settings is None or not owner_settings.app_password_hash:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="No app password has been configured.",
        )

    require_correct_password(
        db,
        owner,
        owner_settings,
        payload.current_password,
        "app_password_disable",
    )

    owner_settings.app_password_enabled = False
    owner_settings.app_password_hash = None
    reset_failed_attempts(owner_settings)

    request.session.pop("app_password_last_activity_at", None)

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="app_password_disabled",
        category="security",
        outcome="success",
    )

    db.commit()

    return {"message": "App password protection disabled."}


@router.put("/security/auto-lock")
def update_auto_lock(
    payload: AutoLockRequest,
    owner: Owner = Depends(get_google_authenticated_owner),
    db: Session = Depends(get_db),
):
    owner_settings = get_or_create_owner_settings(db, owner.id)

    previous_minutes = owner_settings.auto_lock_minutes
    owner_settings.auto_lock_minutes = payload.minutes

    append_audit_event(
        db=db,
        owner_id=owner.id,
        action="auto_lock_updated",
        category="security",
        outcome="success",
        details={
            "previous_minutes": previous_minutes,
            "new_minutes": payload.minutes,
        },
    )

    db.commit()

    return {
        "message": "Auto-lock duration updated.",
        "auto_lock_minutes": owner_settings.auto_lock_minutes,
    }
