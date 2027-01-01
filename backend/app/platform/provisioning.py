"""Safe tenant provisioning orchestration.

The application supplies lifecycle coordination; creation of PostgreSQL
databases and privileged schema operations are injected through a provider.
There is deliberately no default provider that can touch the existing business
database.
"""

import hashlib
import logging
import re
import secrets
import threading
from dataclasses import dataclass
from typing import Protocol

from alembic import command as alembic_command
from alembic.config import Config as AlembicConfig
from psycopg import sql
from sqlalchemy import create_engine, select, text
from sqlalchemy.engine import URL, make_url
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .models import PlatformOwnerIdentity, PlatformTenant, TenantDatabaseConfig, TenantOwnerAssignment
from .resolution import TenantContext
from .secrets import decrypt_tenant_credential, encrypt_tenant_credential

logger = logging.getLogger(__name__)


class ProvisioningError(RuntimeError):
    pass


class TenantProvisioningProvider(Protocol):
    def ensure_database(
        self,
        database_key: str,
        *,
        connection_url: str | None = None,
    ) -> str | None:
        """Create or verify a tenant database; never overwrite an existing one."""

    def apply_business_schema(self, database_key: str) -> str:
        """Apply migrations and return the resulting schema revision."""

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        ...

    def verify_schema(self, database_key: str) -> bool:
        ...

    def verify_tenant_connection(self, connection_url: str) -> bool:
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
    _slug_locks_guard = threading.Lock()
    _slug_locks: dict[str, threading.Lock] = {}

    def __init__(self, provider: TenantProvisioningProvider):
        self.provider = provider

    @classmethod
    def _lock_for_slug(cls, slug: str) -> threading.Lock:
        with cls._slug_locks_guard:
            lock = cls._slug_locks.get(slug)
            if lock is None:
                lock = threading.Lock()
                cls._slug_locks[slug] = lock
            return lock

    def provision(self, db: Session, request: ProvisioningRequest) -> TenantContext:
        email = request.email.strip().lower()
        if not request.google_sub.strip() or not email or not request.tenant_slug.strip() or not request.secret_ref.strip():
            raise ProvisioningError("Owner, tenant and secret reference are required")

        with self._lock_for_slug(request.tenant_slug.strip()):
            is_pg = db.bind is not None and db.bind.dialect.name == "postgresql"
            if is_pg:
                lock_key = f"tenant_provision:{request.tenant_slug.strip()}"
                with db.bind.connect().execution_options(isolation_level="AUTOCOMMIT") as lock_conn:
                    lock_acquired = False
                    try:
                        lock_conn.execute(text("SELECT pg_advisory_lock(hashtext(:k))"), {"k": lock_key})
                        lock_acquired = True
                        return self._provision_locked(db, request, email)
                    finally:
                        if lock_acquired:
                            try:
                                unlocked = lock_conn.execute(
                                    text("SELECT pg_advisory_unlock(hashtext(:k))"),
                                    {"k": lock_key},
                                ).scalar()
                                if unlocked is not True:
                                    logger.warning("Failed to release PostgreSQL advisory lock cleanly; invalidating connection")
                                    try:
                                        lock_conn.invalidate()
                                    except Exception:
                                        pass
                            except Exception:
                                logger.warning("Error releasing PostgreSQL advisory lock; invalidating connection")
                                try:
                                    lock_conn.invalidate()
                                except Exception:
                                    pass
            return self._provision_locked(db, request, email)

    def _provision_locked(self, db: Session, request: ProvisioningRequest, email: str) -> TenantContext:
        existing = db.scalar(
            select(PlatformTenant).where(PlatformTenant.slug == request.tenant_slug).with_for_update()
        )
        if existing is not None and existing.status == "active":
            owner = db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == request.google_sub))
            if owner is None:
                raise ProvisioningError("Tenant already has a different owner assignment")
            if owner.email != email:
                raise ProvisioningError("Google identity is already assigned to a different email")
            config = db.get(TenantDatabaseConfig, existing.id)
            assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.tenant_id == existing.id))
            if config is None or assignment is None:
                raise ProvisioningError("Active tenant has incomplete provisioning records")
            if assignment.owner_id != owner.id:
                raise ProvisioningError("Tenant already has a different owner assignment")
            return TenantContext(
                existing.id,
                assignment.owner_id,
                config.database_key,
                config.secret_ref,
                config.provider,
                encrypted_connection_url=config.encrypted_connection_url,
            )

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
            try:
                db.flush()
            except IntegrityError:
                db.rollback()
                owner = db.scalar(
                    select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == request.google_sub)
                )
                if owner is None or owner.email != email:
                    raise ProvisioningError("Concurrent tenant creation failed")
                tenant = db.scalar(
                    select(PlatformTenant).where(PlatformTenant.slug == request.tenant_slug.strip()).with_for_update()
                )
                if tenant is None:
                    raise ProvisioningError("Concurrent tenant creation failed")
                if tenant.status == "active":
                    config = db.get(TenantDatabaseConfig, tenant.id)
                    assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.tenant_id == tenant.id))
                    if config is None or assignment is None:
                        raise ProvisioningError("Active tenant has incomplete provisioning records")
                    if assignment.owner_id != owner.id:
                        raise ProvisioningError("Tenant already has a different owner assignment")
                    return TenantContext(
                        tenant.id,
                        assignment.owner_id,
                        config.database_key,
                        config.secret_ref,
                        config.provider,
                        encrypted_connection_url=config.encrypted_connection_url,
                    )
        tenant.status = "provisioning"
        tenant.provisioning_attempts += 1
        tenant.provisioning_error = None
        database_key = f"tenant-{tenant.slug}-{tenant.id.replace('-', '')[:12]}"
        assignment = db.get(TenantOwnerAssignment, tenant.id)
        if assignment is None:
            db.add(TenantOwnerAssignment(owner_id=owner.id, tenant_id=tenant.id))
        elif assignment.owner_id != owner.id:
            raise ProvisioningError("Tenant already has a different owner assignment")
        provider_name = "postgres" if isinstance(self.provider, PostgresTenantProvisioningProvider) else "injected"
        config = db.get(TenantDatabaseConfig, tenant.id)
        if config is None:
            config = TenantDatabaseConfig(
                tenant_id=tenant.id,
                database_key=database_key,
                secret_ref=request.secret_ref.strip(),
                provider=provider_name,
            )
            db.add(config)
        else:
            database_key = config.database_key
            config.provider = provider_name
        # Durable credential reservation before PostgreSQL role creation
        reserved_url: str | None = None
        if config.encrypted_connection_url:
            reserved_url = decrypt_tenant_credential(config.encrypted_connection_url)
        elif isinstance(self.provider, PostgresTenantProvisioningProvider):
            reserved_url = self.provider.build_tenant_connection_url(database_key)
            config.encrypted_connection_url = encrypt_tenant_credential(reserved_url)
        db.commit()

        try:
            if isinstance(self.provider, PostgresTenantProvisioningProvider):
                connection_url = self.provider.ensure_database(
                    database_key,
                    connection_url=reserved_url,
                )
            else:
                connection_url = self.provider.ensure_database(database_key)

            encrypted_url: str | None = config.encrypted_connection_url
            if isinstance(self.provider, PostgresTenantProvisioningProvider):
                if not connection_url or not encrypted_url:
                    raise ProvisioningError("PostgreSQL provider did not reserve a tenant connection URL")
            elif connection_url and not encrypted_url:
                encrypted_url = encrypt_tenant_credential(connection_url)

            revision = self.provider.apply_business_schema(database_key)
            self.provider.create_local_owner(
                database_key,
                platform_owner_id=owner.google_sub if isinstance(self.provider, PostgresTenantProvisioningProvider) else owner.id,
                email=email,
            )
            if not self.provider.verify_schema(database_key):
                raise ProvisioningError("Tenant schema verification failed")
            if connection_url and hasattr(self.provider, "verify_tenant_connection"):
                if not self.provider.verify_tenant_connection(connection_url):
                    raise ProvisioningError("Tenant connection verification failed")

            config.encrypted_connection_url = encrypted_url
            tenant.status = "active"
            tenant.schema_revision = revision
            tenant.provisioning_error = None
            db.commit()
            return TenantContext(
                tenant.id,
                owner.id,
                database_key,
                config.secret_ref,
                provider_name,
                encrypted_connection_url=encrypted_url,
            )
        except Exception as exc:
            db.rollback()
            tenant_row = db.get(PlatformTenant, tenant.id)
            if tenant_row is not None:
                tenant_row.status = "failed"
                tenant_row.provisioning_error = "Tenant provisioning failed"
                db.commit()
            raise ProvisioningError("Tenant provisioning failed") from exc


class PostgresTenantProvisioningProvider:
    """Real PostgreSQL database-per-tenant provisioning provider."""

    @staticmethod
    def _safe_db_name(database_key: str) -> str:
        cleaned = database_key.strip().replace('"', "").replace("\x00", "")
        if not cleaned:
            raise ProvisioningError("Tenant database key cannot be empty")
        if len(cleaned) <= 63:
            return cleaned
        digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:12]
        return f"{cleaned[:50]}_{digest}"

    @staticmethod
    def tenant_role_name(database_key: str) -> str:
        cleaned = database_key.strip().lower()
        if not cleaned:
            raise ProvisioningError("Tenant database key cannot be empty")
        sanitized = re.sub(r"[^a-z0-9_]+", "_", cleaned).strip("_") or "tenant"
        digest = hashlib.sha256(cleaned.encode("utf-8")).hexdigest()[:12]
        prefix = "bf_t_"
        max_body = 63 - len(prefix) - 1 - len(digest)
        return f"{prefix}{sanitized[:max_body]}_{digest}"

    @staticmethod
    def _generate_password() -> str:
        return secrets.token_urlsafe(32)

    def _admin_url(self, database: str = "postgres") -> URL:
        from app.core.config import settings
        return URL.create(
            "postgresql+psycopg",
            username=settings.postgres_user,
            password=settings.postgres_password.get_secret_value(),
            host=settings.postgres_host,
            port=settings.postgres_port,
            database=database,
        )

    def build_tenant_connection_url(self, database_key: str) -> str:
        from app.core.config import settings

        db_name = self._safe_db_name(database_key)
        role_name = self.tenant_role_name(database_key)
        password = self._generate_password()
        return URL.create(
            "postgresql+psycopg",
            username=role_name,
            password=password,
            host=settings.postgres_host,
            port=settings.postgres_port,
            database=db_name,
        ).render_as_string(hide_password=False)

    def validate_tenant_connection_url(self, database_key: str, connection_url: str) -> None:
        from app.core.config import settings

        try:
            parsed = make_url(connection_url)
        except Exception as exc:
            raise ProvisioningError("Reserved tenant connection URL failed validation") from exc

        expected_role = self.tenant_role_name(database_key)
        expected_db = self._safe_db_name(database_key)
        if (
            parsed.drivername != "postgresql+psycopg"
            or parsed.username != expected_role
            or parsed.database != expected_db
            or parsed.host != settings.postgres_host
            or parsed.port != settings.postgres_port
            or not parsed.password
        ):
            raise ProvisioningError("Reserved tenant connection URL failed validation")

    def ensure_database(
        self,
        database_key: str,
        *,
        connection_url: str | None = None,
    ) -> str:
        if not connection_url:
            raise ProvisioningError("Reserved tenant connection URL is required")

        from app.core.config import settings

        db_name = self._safe_db_name(database_key)
        role_name = self.tenant_role_name(database_key)
        self.validate_tenant_connection_url(database_key, connection_url)
        password = make_url(connection_url).password

        admin_engine = create_engine(self._admin_url("postgres"), isolation_level="AUTOCOMMIT")
        try:
            with admin_engine.connect() as conn:
                raw_conn = conn.connection.driver_connection
                lock_key = f"provision:{db_name}"
                lock_acquired = False
                try:
                    conn.execute(text("SELECT pg_advisory_lock(hashtext(:lock_key))"), {"lock_key": lock_key})
                    lock_acquired = True
                    exists = conn.execute(
                        text("SELECT 1 FROM pg_database WHERE datname = :name"),
                        {"name": db_name},
                    ).scalar()
                    if not exists:
                        stmt = sql.SQL("CREATE DATABASE {}").format(sql.Identifier(db_name)).as_string(raw_conn)
                        conn.execute(text(stmt))

                    role_exists = conn.execute(
                        text("SELECT 1 FROM pg_roles WHERE rolname = :rolname"),
                        {"rolname": role_name},
                    ).scalar()
                    if role_exists:
                        role_stmt = sql.SQL(
                            "ALTER ROLE {} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT"
                        ).format(sql.Identifier(role_name)).as_string(raw_conn)
                    else:
                        role_stmt = sql.SQL(
                            "CREATE ROLE {} WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT PASSWORD {}"
                        ).format(sql.Identifier(role_name), sql.Literal(password)).as_string(raw_conn)
                    conn.execute(text(role_stmt))

                    revoke_db = sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(sql.Identifier(db_name)).as_string(raw_conn)
                    grant_db = sql.SQL("GRANT CONNECT ON DATABASE {} TO {}").format(
                        sql.Identifier(db_name), sql.Identifier(role_name)
                    ).as_string(raw_conn)
                    conn.execute(text(revoke_db))
                    conn.execute(text(grant_db))
                finally:
                    if lock_acquired:
                        try:
                            unlocked = conn.execute(
                                text("SELECT pg_advisory_unlock(hashtext(:lock_key))"),
                                {"lock_key": lock_key},
                            ).scalar()
                            if unlocked is not True:
                                logger.warning("Failed to release inner PostgreSQL advisory lock cleanly; invalidating connection")
                                try:
                                    conn.invalidate()
                                except Exception:
                                    pass
                        except Exception:
                            logger.warning("Error releasing inner PostgreSQL advisory lock; invalidating connection")
                            try:
                                conn.invalidate()
                            except Exception:
                                pass
        finally:
            admin_engine.dispose()

        db_admin_engine = create_engine(self._admin_url(db_name), isolation_level="AUTOCOMMIT")
        try:
            with db_admin_engine.connect() as conn:
                raw_conn = conn.connection.driver_connection
                role_ident = sql.Identifier(role_name)
                admin_ident = sql.Identifier(settings.postgres_user)
                statements = [
                    sql.SQL("REVOKE CREATE ON SCHEMA public FROM PUBLIC"),
                    sql.SQL("GRANT USAGE ON SCHEMA public TO {}").format(role_ident),
                    sql.SQL("GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO {}").format(role_ident),
                    sql.SQL("GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO {}").format(role_ident),
                    sql.SQL("ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO {}").format(admin_ident, role_ident),
                    sql.SQL("ALTER DEFAULT PRIVILEGES FOR ROLE {} IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO {}").format(admin_ident, role_ident),
                ]
                for stmt in statements:
                    conn.execute(text(stmt.as_string(raw_conn)))
        finally:
            db_admin_engine.dispose()

        return connection_url

    def apply_business_schema(self, database_key: str) -> str:
        db_name = self._safe_db_name(database_key)
        admin_url = self._admin_url(db_name)
        cfg = AlembicConfig("alembic.ini")
        cfg.set_main_option("sqlalchemy.url", admin_url.render_as_string(hide_password=False).replace("%", "%%"))
        alembic_command.upgrade(cfg, "head")

        engine = create_engine(admin_url)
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
        db_name = self._safe_db_name(database_key)
        engine = create_engine(self._admin_url(db_name))
        try:
            with Session(engine) as session:
                existing = session.scalar(select(Owner).where(Owner.email == email))
                if existing is None:
                    session.add(Owner(google_sub=platform_owner_id, email=email, display_name=email.split("@")[0]))
                    session.commit()
        finally:
            engine.dispose()

    def verify_schema(self, database_key: str) -> bool:
        engine = create_engine(self._admin_url(self._safe_db_name(database_key)))
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True
        except Exception:
            return False
        finally:
            engine.dispose()

    def verify_tenant_connection(self, connection_url: str) -> bool:
        engine = create_engine(connection_url)
        try:
            with engine.connect() as conn:
                conn.execute(text("SELECT 1"))
            return True
        except Exception:
            return False
        finally:
            engine.dispose()
