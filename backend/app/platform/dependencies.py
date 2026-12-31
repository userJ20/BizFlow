from collections.abc import Generator

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.orm import Session

from app.core.config import settings

from .models import PlatformOwnerIdentity
from .resolution import TenantContext, resolve_tenant_for_google_sub
from .session import get_platform_db
from .tenant_db import TenantDatabaseError, tenant_engine_manager
from .compat import get_business_db, get_compatible_db, get_compatible_owner


def get_tenant_context(
    request: Request,
    platform_db: Session = Depends(get_platform_db),
) -> TenantContext:
    """Resolve tenant context exclusively from the authenticated platform session."""
    if settings.tenancy_mode != "database_per_tenant":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Tenant database routing is disabled in single mode")
    owner_id = request.session.get("platform_owner_id")
    if not owner_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    owner = platform_db.get(PlatformOwnerIdentity, str(owner_id))
    if owner is None or not owner.is_active:
        request.session.clear()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Owner session is invalid or inactive")
    try:
        return resolve_tenant_for_google_sub(platform_db, owner.google_sub)
    except HTTPException as exc:
        if exc.status_code in (status.HTTP_401_UNAUTHORIZED, status.HTTP_403_FORBIDDEN):
            request.session.clear()
        raise


def get_tenant_db(context: TenantContext = Depends(get_tenant_context)) -> Generator[Session, None, None]:
    """Yield an isolated tenant session; never accept a tenant ID from a request body/query."""
    try:
        with tenant_engine_manager.session(context) as db:
            yield db
    except TenantDatabaseError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Tenant database is unavailable") from exc


def get_storage_tenant_id(
    request: Request,
) -> str:
    """Return a server-derived storage namespace for document/backup paths."""
    if settings.tenancy_mode != "database_per_tenant":
        return "single"
    try:
        with get_platform_session_factory()() as platform_db:
            return get_tenant_context(request, platform_db).tenant_id
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform database is not configured") from exc
