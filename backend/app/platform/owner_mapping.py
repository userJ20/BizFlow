from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models.owner import Owner
from .models import PlatformOwnerIdentity
from .resolution import TenantContext


def resolve_tenant_local_owner(
    db: Session,
    platform_owner: PlatformOwnerIdentity,
    tenant_context: TenantContext,
) -> Owner:
    """Map a platform identity to exactly one pre-provisioned tenant-local Owner."""
    rows = db.scalars(
        select(Owner).where(Owner.google_sub == platform_owner.google_sub)
    ).all()
    if len(rows) == 0:
        legacy_rows = db.scalars(
            select(Owner).where(
                Owner.google_sub == platform_owner.id,
                Owner.email == platform_owner.email,
            )
        ).all()
        if len(legacy_rows) == 1:
            legacy_rows[0].google_sub = platform_owner.google_sub
            db.commit()
            rows = legacy_rows
    if len(rows) != 1:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Tenant owner mapping is missing or ambiguous",
        )
    owner = rows[0]
    if owner.email != platform_owner.email or not owner.is_active:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Tenant owner mapping is inactive or does not match the authenticated identity",
        )
    if not tenant_context.tenant_id:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Tenant context is invalid",
        )
    return owner
