
import time
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.owner import Owner
from app.modules.settings.models import OwnerSettings
from app.core.config import settings
from app.platform.dependencies import tenant_engine_manager
from app.platform.models import PlatformOwnerIdentity
from app.platform.owner_mapping import resolve_tenant_local_owner
from app.platform.resolution import resolve_tenant_for_google_sub
from app.platform.resolution import TenantContext
from app.platform.session import get_platform_session_factory
from app.platform.compat import get_compatible_db, get_compatible_owner


def get_current_tenant_context(request: Request) -> TenantContext | None:
    """Return the server-resolved tenant context for future tenant-aware routers."""
    if settings.tenancy_mode != "database_per_tenant":
        return None
    platform_owner_id = request.session.get("platform_owner_id")
    if not platform_owner_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
    with get_platform_session_factory()() as platform_db:
        platform_owner = platform_db.get(PlatformOwnerIdentity, str(platform_owner_id))
        if platform_owner is None or not platform_owner.is_active:
            request.session.clear()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Owner session is invalid or inactive.")
        return resolve_tenant_for_google_sub(platform_db, platform_owner.google_sub)


def get_google_authenticated_owner(
    request: Request,
    db: Session = Depends(get_db),
) -> Owner:
    """Validate the Google-authenticated owner session."""

    if settings.tenancy_mode == "database_per_tenant":
        platform_owner_id = request.session.get("platform_owner_id")
        if not platform_owner_id:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required.")
        try:
            platform_factory = get_platform_session_factory()
            with platform_factory() as platform_db:
                platform_owner = platform_db.get(PlatformOwnerIdentity, str(platform_owner_id))
                if platform_owner is None or not platform_owner.is_active:
                    raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Owner session is invalid or inactive.")
                tenant_context = resolve_tenant_for_google_sub(platform_db, platform_owner.google_sub)
                with tenant_engine_manager.session(tenant_context) as tenant_db:
                    owner = resolve_tenant_local_owner(tenant_db, platform_owner, tenant_context)
                    tenant_db.expunge(owner)
                    return owner
        except HTTPException as exc:
            if exc.status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN):
                request.session.clear()
            raise

    owner_id = request.session.get("owner_id")

    if not owner_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        parsed_owner_id = UUID(str(owner_id))
    except (ValueError, TypeError, AttributeError):
        request.session.clear()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session. Please log in again.",
        )

    owner = db.scalar(
        select(Owner).where(
            Owner.id == parsed_owner_id,
            Owner.is_active.is_(True),
        )
    )

    if owner is None:
        request.session.clear()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Owner session is invalid or inactive.",
        )

    return owner


def get_current_owner(
    request: Request,
    owner: Owner = Depends(get_compatible_owner),
    db: Session = Depends(get_compatible_db),
) -> Owner:
    """
    Require app-password verification when enabled.
    Refresh the inactivity timer on successful business API requests.
    """

    owner_settings = db.scalar(
        select(OwnerSettings).where(
            OwnerSettings.owner_id == owner.id
        )
    )

    if owner_settings is None or not owner_settings.app_password_enabled:
        request.session.pop("app_password_last_activity_at", None)
        return owner

    last_activity = request.session.get(
        "app_password_last_activity_at"
    )

    if not isinstance(last_activity, (int, float)):
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="App password verification required.",
        )

    now = time.time()
    elapsed_seconds = now - last_activity
    allowed_seconds = owner_settings.auto_lock_minutes * 60

    if elapsed_seconds < 0 or elapsed_seconds >= allowed_seconds:
        request.session.pop("app_password_last_activity_at", None)

        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail="BizFlow is locked. Verify your app password again.",
        )

    # Successful authenticated activity refreshes the inactivity timer.
    request.session["app_password_last_activity_at"] = now

    return owner
