"""Run non-destructive multi-tenant acceptance checks against disposable PostgreSQL.

Required environment variables: STAGING_PLATFORM_URL, STAGING_R_URL,
STAGING_A_URL. This script never creates or drops databases.
"""

from __future__ import annotations

import os
import json
import subprocess
import tempfile
from base64 import b64encode
from concurrent.futures import ThreadPoolExecutor
from collections.abc import Mapping

from sqlalchemy import create_engine, select, text
from sqlalchemy.orm import Session
from pathlib import Path
from fastapi.testclient import TestClient
from itsdangerous import TimestampSigner

from app.models import Owner
from app.models.customer import Customer
from app.platform.migration_orchestration import TenantMigrationOrchestrator
from app.platform.models import PlatformBase, PlatformTenant
from app.platform.provisioning import ProvisioningRequest, TenantProvisioner
from app.platform.resolution import resolve_tenant_for_google_sub
from app.platform.tenant_db import TenantDatabaseError
from app.platform.tenant_db import tenant_engine_manager
from app.modules.settings import backup_service
from app.core.config import settings
from app.main import app
from app.platform.models import PlatformOwnerIdentity


PLATFORM_URL = os.environ["STAGING_PLATFORM_URL"]
TENANT_URLS = {"r": os.environ["STAGING_R_URL"], "a": os.environ["STAGING_A_URL"]}


class PostgreSQLStagingProvider:
    def __init__(self, urls: Mapping[str, str]):
        self.urls = urls

    def url_for(self, database_key: str) -> str:
        for slug, url in self.urls.items():
            if database_key.startswith(f"tenant-{slug}-"):
                return url
        raise TenantDatabaseError("Unknown disposable staging database key")

    def ensure_database(self, database_key: str) -> None:
        engine = create_engine(self.url_for(database_key), pool_pre_ping=True)
        try:
            with engine.connect() as connection:
                connection.execute(text("SELECT 1"))
        finally:
            engine.dispose()

    def apply_business_schema(self, database_key: str) -> str:
        engine = create_engine(self.url_for(database_key), pool_pre_ping=True)
        try:
            with engine.connect() as connection:
                revision = connection.scalar(text("SELECT version_num FROM alembic_version"))
                if revision != "f2a7b9c1d4e6":
                    raise RuntimeError("Disposable tenant is not at the expected business head")
                return str(revision)
        finally:
            engine.dispose()

    def upgrade(self, database_key: str) -> str:
        return self.apply_business_schema(database_key)

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        slug = "r" if database_key.startswith("tenant-r-") else "a"
        google_sub = f"staging-{slug}-sub"
        engine = create_engine(self.url_for(database_key), pool_pre_ping=True)
        try:
            with Session(engine) as db:
                owner = db.scalar(select(Owner).where(Owner.google_sub == google_sub))
                if owner is None:
                    db.add(Owner(google_sub=google_sub, email=email, email_verified=True, display_name=f"Tenant {slug.upper()} Owner"))
                    db.commit()
        finally:
            engine.dispose()

    def verify_schema(self, database_key: str) -> bool:
        engine = create_engine(self.url_for(database_key), pool_pre_ping=True)
        try:
            with engine.connect() as connection:
                return connection.scalar(text("SELECT to_regclass('public.owners') IS NOT NULL")) is True
        finally:
            engine.dispose()

    def verify(self, database_key: str, revision: str) -> bool:
        return revision == "f2a7b9c1d4e6" and self.verify_schema(database_key)

    def dump(self, tenant_id: str, destination: Path, backup_id: str) -> None:
        password = os.environ["STAGING_DB_PASSWORD"]
        database = f"tenant_{tenant_id}"
        remote = f"/tmp/bizflow_staging_{backup_id}.dump"
        subprocess.run(["docker", "exec", "-e", f"PGPASSWORD={password}", "bizflow-staging-pg-20261229", "pg_dump", "-U", "staging_admin", "-d", database, "-Fc", "-f", remote], check=True, capture_output=True)
        try:
            subprocess.run(["docker", "cp", f"bizflow-staging-pg-20261229:{remote}", str(destination)], check=True, capture_output=True)
        finally:
            subprocess.run(["docker", "exec", "bizflow-staging-pg-20261229", "rm", "-f", remote], check=False, capture_output=True)

    def restore(self, tenant_id: str, dump_path: Path) -> None:
        if tenant_id != "r":
            raise RuntimeError("This disposable restore test only targets tenant_r_restore")
        password = os.environ["STAGING_DB_PASSWORD"]
        remote = "/tmp/bizflow_staging_restore.dump"
        subprocess.run(["docker", "cp", str(dump_path), f"bizflow-staging-pg-20261229:{remote}"], check=True, capture_output=True)
        try:
            subprocess.run(["docker", "exec", "-e", f"PGPASSWORD={password}", "bizflow-staging-pg-20261229", "pg_restore", "-U", "staging_admin", "-d", "tenant_r_restore", "--no-owner", remote], check=True, capture_output=True)
        finally:
            subprocess.run(["docker", "exec", "bizflow-staging-pg-20261229", "rm", "-f", remote], check=False, capture_output=True)


def main() -> None:
    platform_engine = create_engine(PLATFORM_URL, pool_pre_ping=True)
    try:
        with Session(platform_engine) as platform_db:
            provider = PostgreSQLStagingProvider(TENANT_URLS)
            provisioner = TenantProvisioner(provider)
            contexts = {}
            for slug in ("r", "a"):
                contexts[slug] = provisioner.provision(
                    platform_db,
                    ProvisioningRequest(
                        google_sub=f"staging-{slug}-sub",
                        email=f"staging-{slug}@example.test",
                        tenant_slug=slug,
                        tenant_name=f"Staging Tenant {slug.upper()}",
                        secret_ref=f"env:STAGING_{slug.upper()}_URL",
                    ),
                )

            assert resolve_tenant_for_google_sub(platform_db, "staging-r-sub").tenant_id == contexts["r"].tenant_id
            assert resolve_tenant_for_google_sub(platform_db, "staging-a-sub").tenant_id == contexts["a"].tenant_id
            migration = TenantMigrationOrchestrator(provider)
            r_migration = migration.migrate_one(platform_db, contexts["r"].tenant_id)
            a_migration = migration.migrate_one(platform_db, contexts["a"].tenant_id)
            assert r_migration.success, r_migration.error
            assert a_migration.success, a_migration.error

            tenant_engines = {}
            for slug, url in TENANT_URLS.items():
                tenant_engines[slug] = create_engine(url, pool_pre_ping=True)
            try:
                with Session(tenant_engines["r"]) as r_db, Session(tenant_engines["a"]) as a_db:
                    r_owner = r_db.scalar(select(Owner).where(Owner.google_sub == "staging-r-sub"))
                    a_owner = a_db.scalar(select(Owner).where(Owner.google_sub == "staging-a-sub"))
                    assert r_owner is not None and a_owner is not None
                    r_db.add(Customer(owner_id=r_owner.id, name="R-only customer"))
                    r_db.commit()
                    assert a_db.scalar(select(Customer).where(Customer.name == "R-only customer")) is None
            finally:
                for engine in tenant_engines.values():
                    engine.dispose()

            # Exercise the real signed-session -> platform registry -> tenant
            # engine dependency chain through HTTP requests.
            settings.tenancy_mode = "database_per_tenant"
            settings.platform_database_url = PLATFORM_URL
            platform_owners = {
                slug: platform_db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == f"staging-{slug}-sub"))
                for slug in ("r", "a")
            }

            def authenticated_client(platform_owner_id: str) -> TestClient:
                payload = b64encode(json.dumps({"platform_owner_id": platform_owner_id}).encode("utf-8"))
                cookie = TimestampSigner(settings.session_secret.get_secret_value()).sign(payload).decode("utf-8")
                client = TestClient(app)
                client.cookies.set(settings.session_cookie_name, cookie)
                return client

            client_r = authenticated_client(platform_owners["r"].id)
            client_a = authenticated_client(platform_owners["a"].id)
            assert client_r.get("/api/finance/accounts").status_code == 200
            assert client_a.get("/api/finance/accounts").status_code == 200
            created = client_r.post("/api/finance/accounts", json={"name": "R staging cash", "kind": "cash"})
            assert created.status_code in (201, 409)
            assert any(row["name"] == "R staging cash" for row in client_r.get("/api/finance/accounts").json())
            assert client_a.get("/api/finance/accounts").json() == []
            customer = client_r.post("/api/customers", json={"name": "R staging customer", "email": "r-customer@example.test"})
            assert customer.status_code == 201
            assert any(row["name"] == "R staging customer" for row in client_r.get("/api/customers?tenant_id=forged").json())
            assert client_a.get("/api/customers").json() == []

            unknown = authenticated_client(str(__import__("uuid").uuid4()))
            assert unknown.get("/api/finance/accounts").status_code == 401
            platform_owners["r"].is_active = False
            platform_db.commit()
            assert client_r.get("/api/finance/accounts").status_code == 401
            platform_owners["r"].is_active = True
            platform_db.commit()
            tenant_r = platform_db.get(PlatformTenant, contexts["r"].tenant_id)
            tenant_r.status = "suspended"
            platform_db.commit()
            assert client_r.get("/api/finance/accounts").status_code == 403
            tenant_r.status = "active"
            platform_db.commit()

            def current_database(context):
                with tenant_engine_manager.session(context) as tenant_db:
                    return tenant_db.scalar(text("SELECT current_database()"))

            with ThreadPoolExecutor(max_workers=4) as pool:
                names = list(pool.map(current_database, [contexts["r"], contexts["a"], contexts["r"], contexts["a"]]))
            assert names.count("tenant_r") == 2
            assert names.count("tenant_a") == 2
            tenant_engine_manager.dispose_all()

            with tempfile.TemporaryDirectory(prefix="bizflow_staging_backup_") as temporary_directory:
                backup_root = Path(temporary_directory) / "backups"
                documents_root = Path(temporary_directory) / "tenants"
                document_dir = documents_root / "r" / "documents" / "staging-owner"
                document_dir.mkdir(parents=True)
                (document_dir / "acceptance.txt").write_text("disposable staging document", encoding="utf-8")
                backup_service.BACKUP_ROOT = backup_root
                backup_service.TENANT_STORAGE_ROOT = documents_root
                backup = backup_service.create_backup(
                    "staging-backup-password",
                    tenant_id="r",
                    schema_revision="f2a7b9c1d4e6",
                    dump_provider=provider,
                )
                backup_path = Path(backup["path"])
                assert backup_service.verify_backup_file(backup_path, "staging-backup-password", expected_tenant_id="r")["verified"]
                try:
                    backup_service.verify_backup_file(backup_path, "staging-backup-password", expected_tenant_id="a")
                except RuntimeError:
                    pass
                else:
                    raise AssertionError("wrong-tenant backup verification should fail")
                restored = backup_service.restore_verified_backup(
                    backup_path,
                    "staging-backup-password",
                    expected_tenant_id="r",
                    confirm_tenant_id="r",
                    restore_provider=provider,
                )
                assert restored["verified"] is True
    finally:
        platform_engine.dispose()


if __name__ == "__main__":
    main()
