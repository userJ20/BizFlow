from datetime import datetime, timedelta, timezone

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.main import app
from app.platform.invitation_requests import (
    approve_replacement_request,
    create_replacement_request,
)
from app.platform.invitations import (
    InvitationError,
    accept_invitation_atomically,
    create_invitation,
    hash_invitation_token,
    revoke_invitation,
)
from app.platform.models import PlatformBase, PlatformTenant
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


def test_invitation_lifecycle_and_security(platform_db):
    now = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    inv, raw_token = create_invitation(
        platform_db,
        email="Owner@Example.com",
        business_name="Acme Gems",
        owner_name="Alice",
        created_by="admin@bizflow.app",
        now=now,
    )
    platform_db.commit()

    assert inv.email == "owner@example.com"
    assert inv.token_hash == hash_invitation_token(raw_token)
    assert inv.token_hash != raw_token
    assert inv.expires_at.replace(tzinfo=timezone.utc) == now + timedelta(hours=48)

    # Wrong email rejected
    with pytest.raises(InvitationError) as exc_info:
        accept_invitation_atomically(
            platform_db,
            raw_token=raw_token,
            verified_email="other@example.com",
            google_sub="sub-123",
            now=now + timedelta(hours=1),
        )
    assert exc_info.value.status_code == 403

    # Valid acceptance succeeds (with active tenant in database_per_tenant mode)
    tenant = PlatformTenant(slug="acme-gems", name="Acme Gems", status="active")
    platform_db.add(tenant)
    platform_db.commit()

    accepted = accept_invitation_atomically(
        platform_db,
        raw_token=raw_token,
        verified_email="owner@example.com",
        google_sub="sub-123",
        tenant_id=tenant.id,
        now=now + timedelta(hours=1),
    )
    platform_db.commit()
    assert accepted.status == "accepted"
    assert accepted.accepted_by == "sub-123"

    # Second acceptance (replay / concurrent) rejected
    with pytest.raises(InvitationError) as exc_info2:
        accept_invitation_atomically(
            platform_db,
            raw_token=raw_token,
            verified_email="owner@example.com",
            google_sub="sub-123",
            now=now + timedelta(hours=2),
        )
    assert exc_info2.value.status_code == 409


def test_expired_and_revoked_invitations(platform_db):
    now = datetime(2026, 1, 1, 12, 0, tzinfo=timezone.utc)
    inv, raw_token = create_invitation(
        platform_db,
        email="expired@example.com",
        business_name="Expired Co",
        owner_name="Bob",
        created_by="admin@bizflow.app",
        now=now,
    )
    platform_db.commit()

    # Expired after 48h
    with pytest.raises(InvitationError):
        accept_invitation_atomically(
            platform_db,
            raw_token=raw_token,
            verified_email="expired@example.com",
            google_sub="sub-bob",
            now=now + timedelta(hours=49),
        )

    # Replacement request + duplicate protection + approval
    req = create_replacement_request(
        platform_db,
        invitation=inv,
        requester_email="expired@example.com",
        requester_google_sub="sub-bob",
    )
    platform_db.commit()

    with pytest.raises(InvitationError) as dup_exc:
        create_replacement_request(
            platform_db,
            invitation=inv,
            requester_email="expired@example.com",
            requester_google_sub="sub-bob",
        )
    assert dup_exc.value.status_code == 409

    approved_req, new_inv, new_token = approve_replacement_request(
        platform_db,
        req=req,
        reviewer_email="admin@bizflow.app",
        now=now + timedelta(hours=50),
    )
    platform_db.commit()
    assert approved_req.status == "approved"
    assert new_inv.id != inv.id
    assert new_token != raw_token

    # Revoked invitation rejected
    revoke_invitation(platform_db, new_inv, actor_email="admin@bizflow.app")
    platform_db.commit()
    with pytest.raises(InvitationError):
        accept_invitation_atomically(
            platform_db,
            raw_token=new_token,
            verified_email="expired@example.com",
            google_sub="sub-bob",
            now=now + timedelta(hours=51),
        )


def test_admin_endpoints_require_authorization(platform_db):
    tenant = PlatformTenant(slug="acme", name="Acme", status="active")
    platform_db.add(tenant)
    platform_db.commit()

    def _override_db():
        yield platform_db

    app.dependency_overrides[get_platform_db] = _override_db
    try:
        client = TestClient(app)
        assert client.get("/api/platform/overview").status_code == 401
        assert client.post(
            "/api/platform/invitations",
            json={"business_name": "X", "owner_name": "Y", "email": "x@y.com"},
        ).status_code == 401
        assert client.post(f"/api/platform/tenants/{tenant.id}/suspend").status_code == 401
    finally:
        app.dependency_overrides.clear()
