from dataclasses import dataclass

from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import PlatformOwnerIdentity, PlatformTenant, TenantDatabaseConfig, TenantOwnerAssignment


@dataclass(frozen=True)
class TenantContext:
    tenant_id: str
    owner_id: str
    database_key: str
    secret_ref: str
    provider: str
    encrypted_connection_url: str | None = None


def provision_owner_tenant(
    db: Session,
    *,
    google_sub: str,
    email: str,
    tenant_slug: str,
    tenant_name: str,
    database_key: str,
    secret_ref: str,
    display_name: str | None = None,
) -> TenantContext:
    """Create a one-owner tenant assignment for a trusted platform onboarding flow."""
    normalized_email = email.strip().lower()
    if not google_sub.strip() or not normalized_email:
        raise ValueError("google_sub and email are required")
    if db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == google_sub)):
        raise ValueError("Google identity is already registered")
    if db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.email == normalized_email)):
        raise ValueError("Owner email is already registered")
    if db.scalar(select(PlatformTenant).where(PlatformTenant.slug == tenant_slug)):
        raise ValueError("Tenant slug is already registered")
    if db.scalar(select(TenantDatabaseConfig).where(TenantDatabaseConfig.database_key == database_key)):
        raise ValueError("Tenant database key is already registered")

    owner = PlatformOwnerIdentity(google_sub=google_sub, email=normalized_email, display_name=display_name)
    tenant = PlatformTenant(slug=tenant_slug, name=tenant_name)
    db.add_all([owner, tenant])
    db.flush()
    db.add(TenantOwnerAssignment(owner_id=owner.id, tenant_id=tenant.id))
    db.add(TenantDatabaseConfig(tenant_id=tenant.id, database_key=database_key, secret_ref=secret_ref))
    db.commit()
    return TenantContext(tenant_id=tenant.id, owner_id=owner.id, database_key=database_key, secret_ref=secret_ref, provider="environment")


def resolve_tenant_for_google_sub(db: Session, google_sub: str) -> TenantContext:
    """Resolve tenant only from the verified server-side Google subject."""
    row = db.execute(
        select(PlatformOwnerIdentity, PlatformTenant)
        .join(TenantOwnerAssignment, TenantOwnerAssignment.owner_id == PlatformOwnerIdentity.id)
        .join(PlatformTenant, PlatformTenant.id == TenantOwnerAssignment.tenant_id)
        .where(PlatformOwnerIdentity.google_sub == google_sub)
    ).one_or_none()
    if row is None:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Google account is not assigned to a BizFlow tenant")
    owner, tenant = row
    if not owner.is_active or tenant.status != "active":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="BizFlow tenant or owner account is inactive")
    database = db.scalar(select(TenantDatabaseConfig).where(TenantDatabaseConfig.tenant_id == tenant.id))
    if database is None or not database.secret_ref or not database.database_key:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Tenant database configuration is unavailable")
    return TenantContext(
        tenant_id=tenant.id,
        owner_id=owner.id,
        database_key=database.database_key,
        secret_ref=database.secret_ref,
        provider=database.provider,
        encrypted_connection_url=database.encrypted_connection_url,
    )
