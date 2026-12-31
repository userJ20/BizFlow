"""Safe tenant provisioning orchestration.

The application supplies lifecycle coordination; creation of PostgreSQL
databases and privileged schema operations are injected through a provider.
There is deliberately no default provider that can touch the existing business
database.
"""

from dataclasses import dataclass
from typing import Protocol

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import URL
from sqlalchemy.orm import Session

from .models import PlatformOwnerIdentity, PlatformTenant, TenantDatabaseConfig, TenantOwnerAssignment
from .resolution import TenantContext


class ProvisioningError(RuntimeError):
    pass


class TenantProvisioningProvider(Protocol):
    def ensure_database(self, database_key: str) -> None:
        """Create or verify a tenant database; never overwrite an existing one."""

    def apply_business_schema(self, database_key: str) -> str:
        """Apply migrations and return the resulting schema revision."""

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        ...

    def verify_schema(self, database_key: str) -> bool:
        ...


@dataclass(frozen=True)
class ProvisioningRequest:
    google_sub: str
    email: str
    tenant_slug: str
    tenant_name: str
    secret_ref: str
    display_name: str | None = None


class TenantProvisioner:
    def __init__(self, provider: TenantProvisioningProvider):
        self.provider = provider

    def provision(self, db: Session, request: ProvisioningRequest) -> TenantContext:
        email = request.email.strip().lower()
        if not request.google_sub.strip() or not email or not request.tenant_slug.strip() or not request.secret_ref.strip():
            raise ProvisioningError("Owner, tenant and secret reference are required")

        existing = db.scalar(select(PlatformTenant).where(PlatformTenant.slug == request.tenant_slug))
        if existing is not None and existing.status == "active":
            config = db.get(TenantDatabaseConfig, existing.id)
            assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.tenant_id == existing.id))
            if config is None or assignment is None:
                raise ProvisioningError("Active tenant has incomplete provisioning records")
            return TenantContext(existing.id, assignment.owner_id, config.database_key, config.secret_ref, config.provider)

        owner = db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == request.google_sub))
        if owner is None:
            owner = PlatformOwnerIdentity(google_sub=request.google_sub.strip(), email=email, display_name=request.display_name)
            db.add(owner)
            db.flush()
        elif owner.email != email:
            raise ProvisioningError("Google identity is already assigned to a different email")

        owner_assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.owner_id == owner.id))
        if owner_assignment is not None and owner_assignment.tenant_id != (existing.id if existing else ""):
            raise ProvisioningError("Owner identity is already assigned to a tenant")

        tenant = existing or PlatformTenant(slug=request.tenant_slug.strip(), name=request.tenant_name.strip(), status="provisioning")
        if existing is None:
            db.add(tenant)
            db.flush()
        tenant.status = "provisioning"
        tenant.provisioning_attempts += 1
        tenant.provisioning_error = None
        database_key = f"tenant-{tenant.slug}-{tenant.id.replace('-', '')[:12]}"
        assignment = db.get(TenantOwnerAssignment, tenant.id)
        if assignment is None:
            db.add(TenantOwnerAssignment(owner_id=owner.id, tenant_id=tenant.id))
        elif assignment.owner_id != owner.id:
            raise ProvisioningError("Tenant already has a different owner assignment")
        config = db.get(TenantDatabaseConfig, tenant.id)
        if config is None:
            db.add(TenantDatabaseConfig(tenant_id=tenant.id, database_key=database_key, secret_ref=request.secret_ref.strip(), provider="injected"))
        else:
            database_key = config.database_key
        db.commit()

        try:
            self.provider.ensure_database(database_key)
            revision = self.provider.apply_business_schema(database_key)
            self.provider.create_local_owner(
                database_key,
                platform_owner_id=owner.google_sub if isinstance(self.provider, PostgresTenantProvisioningProvider) else owner.id,
                email=email,
            )
            if not self.provider.verify_schema(database_key):
                raise ProvisioningError("Tenant schema verification failed")
            tenant.status = "active"
            tenant.schema_revision = revision
            tenant.provisioning_error = None
            db.commit()
            return TenantContext(tenant.id, owner.id, database_key, request.secret_ref.strip(), "injected")
        except Exception as exc:
            db.rollback()
            tenant_row = db.get(PlatformTenant, tenant.id)
            if tenant_row is not None:
                tenant_row.status = "failed"
                tenant_row.provisioning_error = "Tenant provisioning failed"
                db.commit()
            raise ProvisioningError(str(exc)) from exc
            tenant = db.get(PlatformTenant, tenant.id)
            if tenant is not None:
                tenant.status = "failed"
                tenant.provisioning_error = "Tenant provisioning failed"
                db.commit()
            raise ProvisioningError("Tenant provisioning failed") from exc


class PostgresTenantProvisioningProvider:
    """Real PostgreSQL database-per-tenant provisioning provider."""

    def _admin_url(self) -> URL:
        from app.core.config import settings
        return URL.create(
            "postgresql+psycopg",
            username=settings.postgres_user,
            password=settings.postgres_password.get_secret_value(),
            host=settings.postgres_host,
            port=settings.postgres_port,
            database="postgres",
        )

    def _tenant_url(self, database_key: str) -> URL:
        from app.core.config import settings
        return URL.create(
            "postgresql+psycopg",
            username=settings.postgres_user,
            password=settings.postgres_password.get_secret_value(),
            host=settings.postgres_host,
            port=settings.postgres_port,
            database=database_key,
        )

    def ensure_database(self, database_key: str) -> None:
        safe_name = database_key.replace('"', "")
        engine = create_engine(self._admin_url(), isolation_level="AUTOCOMMIT")
        try:
            with engine.connect() as conn:
                exists = conn.execute(
                    text("SELECT 1 FROM pg_database WHERE datname = :name"),
                    {"name": safe_name},
                ).scalar()
                if not exists:
                    conn.execute(text(f'CREATE DATABASE "{safe_name}"'))
        finally:
            engine.dispose()

    def apply_business_schema(self, database_key: str) -> str:
        tenant_url = self._tenant_url(database_key)
        cfg = AlembicConfig("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", tenant_url.render_as_string(hide_password=False).replace("%", "%%"))
        alembic_command.upgrade(cfg, "head")

        engine = create_engine(tenant_url)
        try:
            with engine.connect() as conn:
                rows = conn.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
                if len(rows) != 1:
                    raise ProvisioningError(f"Expected 1 alembic_version row, found {len(rows)}")
                return str(rows[0])
        finally:
            engine.dispose()

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        from app.models.owner import Owner
        engine = create_engine(self._tenant_url(database_key))
        try:
            with Session(engine) as session:
                existing = session.scalar(select(Owner).where(Owner.email == email))
                if existing is None:
                    session.add(Owner(google_sub=platform_owner_id, email=email, display_name=email.split("@")[0]))
                    session.commit()
        finally:
            engine.dispose()

    def verify_schema(self, database_key: str) -> bool:
        engine = create_engine(self._tenant_url(database_key))
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True
        except Exception:
            return False
        finally:
            engine.dispose()
