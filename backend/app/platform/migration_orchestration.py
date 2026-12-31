"""Per-tenant business schema migration orchestration."""

from dataclasses import dataclass
from typing import Protocol

from sqlalchemy import select
from sqlalchemy.orm import Session

from .models import PlatformTenant, TenantDatabaseConfig


class TenantMigrationProvider(Protocol):
    def upgrade(self, database_key: str) -> str:
        """Run normal Alembic upgrades and return the resulting revision."""

    def verify(self, database_key: str, revision: str) -> bool:
        ...


@dataclass(frozen=True)
class TenantMigrationResult:
    tenant_id: str
    success: bool
    revision: str | None = None
    error: str | None = None


class TenantMigrationOrchestrator:
    def __init__(self, provider: TenantMigrationProvider):
        self.provider = provider

    def migrate_one(self, db: Session, tenant_id: str) -> TenantMigrationResult:
        tenant = db.get(PlatformTenant, tenant_id)
        config = db.get(TenantDatabaseConfig, tenant_id)
        if tenant is None or config is None:
            return TenantMigrationResult(tenant_id, False, error="Tenant configuration is missing")
        try:
            revision = self.provider.upgrade(config.database_key)
            if not self.provider.verify(config.database_key, revision):
                raise RuntimeError("Schema verification failed")
            tenant.schema_revision = revision
            tenant.provisioning_error = None
            db.commit()
            return TenantMigrationResult(tenant_id, True, revision=revision)
        except Exception as exc:
            db.rollback()
            tenant = db.get(PlatformTenant, tenant_id)
            if tenant is not None:
                tenant.provisioning_error = "Tenant migration failed"
                db.commit()
            return TenantMigrationResult(tenant_id, False, error="Tenant migration failed")

    def discover(self, db: Session) -> list[str]:
        return list(db.scalars(select(PlatformTenant.id).join(TenantDatabaseConfig, TenantDatabaseConfig.tenant_id == PlatformTenant.id).where(PlatformTenant.status.in_(("active", "failed")))))
