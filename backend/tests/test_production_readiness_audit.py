import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, func, select
from sqlalchemy.orm import sessionmaker

from app.core.config import settings
from app.main import app
from app.platform.email import EmailDeliveryError, SmtpEmailService
from app.platform.models import PlatformBase, PlatformOwnerIdentity, PlatformTenant, TenantOwnerAssignment
from app.platform.provisioning import ProvisioningError, ProvisioningRequest, TenantProvisioner
from app.platform.session import get_platform_db


@pytest.fixture()
def platform_db():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    PlatformBase.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
        engine.dispose()


class _FailingSchemaProvider:
    def ensure_database(self, database_key: str) -> None:
        return None

    def apply_business_schema(self, database_key: str) -> str:
        raise RuntimeError("Simulated network/schema failure")

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        return None

    def verify_schema(self, database_key: str) -> bool:
        return False


class _WorkingProvider:
    def ensure_database(self, database_key: str) -> None:
        return None

    def apply_business_schema(self, database_key: str) -> str:
        return "f2a7b9c1d4e6"

    def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
        return None

    def verify_schema(self, database_key: str) -> bool:
        return True


def test_provisioning_idempotency_and_failure_recovery(platform_db):
    req = ProvisioningRequest(
        google_sub="sub-tenant-a",
        email="owner-a@example.com",
        tenant_slug="tenant-a",
        tenant_name="Tenant A",
        secret_ref="env:TENANT_A_DB",
    )

    failing_provisioner = TenantProvisioner(_FailingSchemaProvider())
    with pytest.raises(ProvisioningError):
        failing_provisioner.provision(platform_db, req)

    # Retry with working provider must recover without duplicate tenants or owners
    working_provisioner = TenantProvisioner(_WorkingProvider())
    ctx1 = working_provisioner.provision(platform_db, req)
    platform_db.commit()

    ctx2 = working_provisioner.provision(platform_db, req)
    assert ctx1.tenant_id == ctx2.tenant_id
    assert ctx1.owner_id == ctx2.owner_id
    assert platform_db.scalar(select(func.count(PlatformTenant.id))) == 1
    assert platform_db.scalar(select(func.count(PlatformOwnerIdentity.id))) == 1
    assert platform_db.scalar(select(func.count(TenantOwnerAssignment.tenant_id))) == 1


def test_two_tenants_isolation_and_non_admin_forbidden(platform_db, monkeypatch):
    provisioner = TenantProvisioner(_WorkingProvider())
    ctx_a = provisioner.provision(
        platform_db,
        ProvisioningRequest(
            google_sub="sub-a",
            email="a@example.com",
            tenant_slug="tenant-a",
            tenant_name="Tenant A",
            secret_ref="env:A",
        ),
    )
    ctx_b = provisioner.provision(
        platform_db,
        ProvisioningRequest(
            google_sub="sub-b",
            email="b@example.com",
            tenant_slug="tenant-b",
            tenant_name="Tenant B",
            secret_ref="env:B",
        ),
    )
    platform_db.commit()

    assert ctx_a.tenant_id != ctx_b.tenant_id
    assert ctx_a.database_key != ctx_b.database_key

    # Non-admin cannot access platform endpoints
    monkeypatch.setattr(settings, "platform_admin_emails", "real-admin@bizflow.app")

    def _override_db():
        yield platform_db

    app.dependency_overrides[get_platform_db] = _override_db
    try:
        client = TestClient(app)
        # Spoofed header has no effect
        res = client.get(
            "/api/platform/overview",
            headers={"X-Platform-Admin": "real-admin@bizflow.app"},
        )
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_smtp_email_delivery_failure_raises_error(monkeypatch):
    monkeypatch.setattr(settings, "smtp_host", None)
    service = SmtpEmailService()
    with pytest.raises(EmailDeliveryError):
        service.send_invitation_email(
            to_email="owner@example.com",
            owner_name="Owner",
            business_name="Biz",
            invite_url="https://bizflow.app/invite/abc",
        )
