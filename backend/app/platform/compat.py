from __future__ import annotations

from collections.abc import Generator
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.models.owner import Owner

from .models import PlatformOwnerIdentity
from .owner_mapping import resolve_tenant_local_owner
from .resolution import TenantContext
from .session import get_platform_session_factory
from .tenant_db import TenantDatabaseError, tenant_engine_manager


def resolve_request_tenant_context(request: Request, platform_db: Session) -> tuple[PlatformOwnerIdentity, TenantContext]:
    """Resolve platform identity and tenant from the signed session only."""
    from .resolution import resolve_tenant_for_google_sub

    platform_owner_id = request.session.get("platform_owner_id")
    if not platform_owner_id:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
    platform_owner = platform_db.get(PlatformOwnerIdentity, str(platform_owner_id))
    if platform_owner is None or not platform_owner.is_active:
        request.session.clear()
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Owner session is invalid or inactive")
    return platform_owner, resolve_tenant_for_google_sub(platform_db, platform_owner.google_sub)


def get_compatible_db(request: Request) -> Generator[Session, None, None]:
    """Business-session adapter for both single and database-per-tenant modes."""
    if settings.tenancy_mode != "database_per_tenant":
        # Respect FastAPI's existing get_db override mechanism in tests while
        # retaining the production single-database dependency unchanged.
        legacy_factory = getattr(getattr(request, "app", None), "dependency_overrides", {}).get(get_db, get_db)
        legacy_session = legacy_factory()
        if isinstance(legacy_session, Session):
            # Existing tests and integrations sometimes provide an already
            # managed Session instead of a generator dependency. Do not
            # iterate the Session (which would yield tracked ORM objects).
            yield legacy_session
        else:
            yield from legacy_session
        return

    try:
        with get_platform_session_factory()() as platform_db:
            _, tenant_context = resolve_request_tenant_context(request, platform_db)
        with tenant_engine_manager.session(tenant_context) as tenant_db:
            yield tenant_db
    except TenantDatabaseError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Tenant database is unavailable") from exc


# Explicit alias for router migration readability.
get_business_db = get_compatible_db


def get_compatible_owner(
    request: Request,
    db: Session = Depends(get_compatible_db),
) -> Owner:
    """Resolve the local business Owner without accepting tenant input from the client."""
    if settings.tenancy_mode != "database_per_tenant":
        owner_id = request.session.get("owner_id")
        if not owner_id:
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Authentication required")
        try:
            parsed_owner_id = UUID(str(owner_id))
        except (ValueError, TypeError, AttributeError) as exc:
            request.session.clear()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Invalid session. Please log in again") from exc
        owner = db.scalar(select(Owner).where(Owner.id == parsed_owner_id, Owner.is_active.is_(True)))
        if owner is None:
            request.session.clear()
            raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Owner session is invalid or inactive")
        return owner

    with get_platform_session_factory()() as platform_db:
        platform_owner, tenant_context = resolve_request_tenant_context(request, platform_db)
        return resolve_tenant_local_owner(db, platform_owner, tenant_context)
