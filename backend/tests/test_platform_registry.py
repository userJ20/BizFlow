import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine
from sqlalchemy.orm import Session

from app.platform.models import PlatformBase, PlatformOwnerIdentity, PlatformTenant
from app.modules.auth.service import resolve_platform_authentication
from app.platform.resolution import provision_owner_tenant, resolve_tenant_for_google_sub


@pytest.fixture
def platform_db():
    engine = create_engine("sqlite://")
    PlatformBase.metadata.create_all(engine)
    with Session(engine) as db:
        yield db


def test_owner_mapping_resolves_only_to_its_assigned_tenant(platform_db):
    context = provision_owner_tenant(
        platform_db,
        google_sub="google-r",
        email="Owner@R.example",
        tenant_slug="customer-r",
        tenant_name="Customer R",
        database_key="bizflow_r",
        secret_ref="secret/bizflow_r",
    )

    resolved = resolve_tenant_for_google_sub(platform_db, "google-r")

    assert resolved == context
    assert resolved.database_key == "bizflow_r"
    assert resolved.secret_ref == "secret/bizflow_r"


def test_one_owner_cannot_be_assigned_to_two_tenants(platform_db):
    provision_owner_tenant(
        platform_db,
        google_sub="google-r",
        email="r@example.com",
        tenant_slug="customer-r",
        tenant_name="Customer R",
        database_key="bizflow_r",
        secret_ref="secret/bizflow_r",
    )

    with pytest.raises(ValueError, match="already registered"):
        provision_owner_tenant(
            platform_db,
            google_sub="google-r",
            email="r@example.com",
            tenant_slug="customer-r-2",
            tenant_name="Customer R 2",
            database_key="bizflow_r_2",
            secret_ref="secret/bizflow_r_2",
        )


def test_one_tenant_cannot_be_assigned_to_another_owner(platform_db):
    provision_owner_tenant(
        platform_db,
        google_sub="google-r",
        email="r@example.com",
        tenant_slug="customer-r",
        tenant_name="Customer R",
        database_key="bizflow_r",
        secret_ref="secret/bizflow_r",
    )

    with pytest.raises(ValueError, match="already registered"):
        provision_owner_tenant(
            platform_db,
            google_sub="google-a",
            email="a@example.com",
            tenant_slug="customer-r",
            tenant_name="Customer R duplicate",
            database_key="bizflow_r_2",
            secret_ref="secret/bizflow_r_2",
        )


def test_suspended_owner_cannot_resolve(platform_db):
    provision_owner_tenant(
        platform_db,
        google_sub="google-r",
        email="r@example.com",
        tenant_slug="customer-r",
        tenant_name="Customer R",
        database_key="bizflow_r",
        secret_ref="secret/bizflow_r",
    )
    owner = platform_db.query(PlatformOwnerIdentity).filter_by(google_sub="google-r").one()
    owner.is_active = False
    platform_db.commit()

    with pytest.raises(HTTPException) as error:
        resolve_tenant_for_google_sub(platform_db, "google-r")
    assert error.value.status_code == 403


def test_unassigned_identity_is_rejected(platform_db):
    platform_db.add(PlatformOwnerIdentity(google_sub="unassigned", email="u@example.com"))
    platform_db.commit()

    with pytest.raises(HTTPException) as error:
        resolve_tenant_for_google_sub(platform_db, "unassigned")
    assert error.value.status_code == 403


def test_two_preprovisioned_owners_resolve_to_their_own_tenants(platform_db):
    provision_owner_tenant(platform_db, google_sub="google-r", email="r@example.com", tenant_slug="r", tenant_name="R", database_key="bizflow_r", secret_ref="secret/r")
    provision_owner_tenant(platform_db, google_sub="google-a", email="a@example.com", tenant_slug="a", tenant_name="A", database_key="bizflow_a", secret_ref="secret/a")

    owner_r, tenant_r = resolve_platform_authentication(platform_db, {"sub": "google-r", "email": "R@example.com", "email_verified": True})
    owner_a, tenant_a = resolve_platform_authentication(platform_db, {"sub": "google-a", "email": "A@example.com", "email_verified": True})

    assert owner_r.email == "r@example.com"
    assert owner_a.email == "a@example.com"
    assert tenant_r.database_key == "bizflow_r"
    assert tenant_a.database_key == "bizflow_a"
    assert tenant_r.tenant_id != tenant_a.tenant_id


def test_email_substitution_cannot_cross_tenant_identity(platform_db):
    provision_owner_tenant(platform_db, google_sub="google-r", email="r@example.com", tenant_slug="r", tenant_name="R", database_key="bizflow_r", secret_ref="secret/r")
    provision_owner_tenant(platform_db, google_sub="google-a", email="a@example.com", tenant_slug="a", tenant_name="A", database_key="bizflow_a", secret_ref="secret/a")

    with pytest.raises(HTTPException) as error:
        resolve_platform_authentication(platform_db, {"sub": "google-r", "email": "a@example.com", "email_verified": True})
    assert error.value.status_code == 403


def test_inactive_tenant_revokes_existing_identity_resolution(platform_db):
    provision_owner_tenant(platform_db, google_sub="google-r", email="r@example.com", tenant_slug="r", tenant_name="R", database_key="bizflow_r", secret_ref="secret/r")
    tenant = platform_db.query(PlatformTenant).filter_by(slug="r").one()
    tenant.status = "suspended"
    platform_db.commit()

    with pytest.raises(HTTPException) as error:
        resolve_platform_authentication(platform_db, {"sub": "google-r", "email": "r@example.com", "email_verified": True})
    assert error.value.status_code == 403
