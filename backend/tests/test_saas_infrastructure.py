import uuid

from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.platform.migration_orchestration import TenantMigrationOrchestrator
from app.platform.models import PlatformBase, PlatformTenant
from app.platform.provisioning import ProvisioningError, ProvisioningRequest, TenantProvisioner


class FakeProvisioner:
    def __init__(self, fail=False):
        self.fail = fail
        self.calls = []

    def ensure_database(self, database_key):
        self.calls.append(("ensure", database_key))
        if self.fail:
            raise RuntimeError("provider unavailable")

    def apply_business_schema(self, database_key):
        self.calls.append(("schema", database_key))
        return "business-head"

    def create_local_owner(self, database_key, *, platform_owner_id, email):
        self.calls.append(("owner", database_key, platform_owner_id, email))

    def verify_schema(self, database_key):
        self.calls.append(("verify", database_key))
        return True


class FakeMigrator:
    def __init__(self, fail=False):
        self.fail = fail

    def upgrade(self, database_key):
        if self.fail:
            raise RuntimeError("migration failed")
        return "business-head"

    def verify(self, database_key, revision):
        return True


def platform_db():
    engine = create_engine("sqlite://", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    PlatformBase.metadata.create_all(engine)
    return engine, Session(engine)


def request():
    return ProvisioningRequest(
        google_sub="infra-owner",
        email="infra@example.com",
        tenant_slug="infra-tenant",
        tenant_name="Infrastructure Tenant",
        secret_ref="env:BIZFLOW_TENANT_DB_URL_INFRA",
    )


def test_provisioning_is_provider_injected_and_retry_safe():
    engine, db = platform_db()
    try:
        provider = FakeProvisioner()
        provisioner = TenantProvisioner(provider)
        first = provisioner.provision(db, request())
        assert first.database_key.startswith("tenant-infra-tenant-")
        assert db.get(PlatformTenant, first.tenant_id).status == "active"
        second = provisioner.provision(db, request())
        assert second.tenant_id == first.tenant_id
        assert len([call for call in provider.calls if call[0] == "ensure"]) == 1
    finally:
        db.close()
        engine.dispose()


def test_failed_provisioning_is_inactive_and_can_retry():
    engine, db = platform_db()
    try:
        provisioner = TenantProvisioner(FakeProvisioner(fail=True))
        try:
            provisioner.provision(db, request())
        except ProvisioningError:
            pass
        else:
            raise AssertionError("provisioning should fail")
        tenant = db.query(PlatformTenant).one()
        assert tenant.status == "failed"
        assert tenant.provisioning_error == "Tenant provisioning failed"
        tenant_provisioner = TenantProvisioner(FakeProvisioner())
        context = tenant_provisioner.provision(db, request())
        assert context.tenant_id == tenant.id
        assert db.get(PlatformTenant, tenant.id).status == "active"
    finally:
        db.close()
        engine.dispose()


def test_migration_failure_is_recorded_without_marking_revision():
    engine, db = platform_db()
    try:
        context = TenantProvisioner(FakeProvisioner()).provision(db, request())
        result = TenantMigrationOrchestrator(FakeMigrator(fail=True)).migrate_one(db, context.tenant_id)
        assert not result.success
        tenant = db.get(PlatformTenant, context.tenant_id)
        assert tenant.schema_revision == "business-head"
        assert tenant.provisioning_error == "Tenant migration failed"
    finally:
        db.close()
        engine.dispose()
