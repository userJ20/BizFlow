import uuid
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from sqlalchemy import create_engine, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.base import Base
from app.models.owner import Owner
from app.platform.compat import get_compatible_db, get_compatible_owner
from app.platform.models import PlatformBase
from app.platform.owner_mapping import resolve_tenant_local_owner
from app.platform.resolution import provision_owner_tenant
from app.platform.session import create_platform_engine
from app.platform.tenant_db import tenant_engine_manager


class RequestStub:
    def __init__(self, **session):
        self.session = session


def make_tenant(tmp_path: Path, monkeypatch, *, sub: str, email: str, slug: str):
    platform_url = f"sqlite:///{tmp_path / f'{slug}-platform.db'}"
    platform_engine = create_platform_engine(platform_url)
    PlatformBase.metadata.create_all(platform_engine)
    with Session(platform_engine) as platform_db:
        context = provision_owner_tenant(
            platform_db,
            google_sub=sub,
            email=email,
            tenant_slug=slug,
            tenant_name=slug,
            database_key=f"bizflow_{slug}",
            secret_ref=f"env:BIZFLOW_{slug.upper()}_URL",
        )
        platform_owner_id = context.owner_id
    tenant_url = f"sqlite:///{tmp_path / f'{slug}.db'}"
    tenant_engine = create_engine(tenant_url)
    Base.metadata.create_all(tenant_engine)
    with Session(tenant_engine) as tenant_db:
        tenant_db.add(Owner(id=uuid.uuid4(), google_sub=sub, email=email, email_verified=True, is_active=True))
        tenant_db.commit()
    monkeypatch.setenv(f"BIZFLOW_{slug.upper()}_URL", tenant_url)
    monkeypatch.setattr(settings, "platform_database_url", platform_url)
    monkeypatch.setattr(settings, "tenancy_mode", "database_per_tenant")
    return platform_owner_id, context, tenant_engine, platform_engine


def test_single_mode_uses_existing_get_db_without_platform_configuration(monkeypatch):
    engine = create_engine("sqlite://")
    Base.metadata.create_all(engine)
    db = Session(engine)
    called = []

    def legacy_db():
        called.append(True)
        yield db

    monkeypatch.setattr("app.platform.compat.get_db", legacy_db)
    monkeypatch.setattr(settings, "tenancy_mode", "single")
    monkeypatch.setattr(settings, "platform_database_url", None)
    request = RequestStub(owner_id=str(uuid.uuid4()))

    dependency = get_compatible_db(request)
    assert next(dependency) is db
    dependency.close()
    assert called == [True]
    db.close()


def test_multi_mode_selects_tenant_session_and_ignores_frontend_tenant_value(tmp_path, monkeypatch):
    owner_id, context, tenant_engine, platform_engine = make_tenant(tmp_path, monkeypatch, sub="r-sub", email="r@example.com", slug="r")
    request = RequestStub(platform_owner_id=owner_id, tenant_id="attacker-selected-tenant")
    dependency = get_compatible_db(request)
    db = next(dependency)
    assert db.bind.url.database.endswith("r.db")
    assert db.execute(text("select 1")).scalar_one() == 1
    dependency.close()
    tenant_engine.dispose()
    platform_engine.dispose()
    tenant_engine_manager.dispose_all()


def test_compatible_owner_requires_exact_tenant_local_google_mapping(tmp_path, monkeypatch):
    owner_id, _, tenant_engine, platform_engine = make_tenant(tmp_path, monkeypatch, sub="r-sub", email="r@example.com", slug="r")
    request = RequestStub(platform_owner_id=owner_id)
    dependency = get_compatible_db(request)
    db = next(dependency)
    owner = get_compatible_owner(request, db)
    assert owner.google_sub == "r-sub"
    assert owner.email == "r@example.com"
    dependency.close()
    tenant_engine.dispose()
    platform_engine.dispose()
    tenant_engine_manager.dispose_all()


def test_missing_tenant_local_owner_is_rejected(tmp_path, monkeypatch):
    platform_url = f"sqlite:///{tmp_path / 'platform.db'}"
    platform_engine = create_platform_engine(platform_url)
    PlatformBase.metadata.create_all(platform_engine)
    with Session(platform_engine) as db:
        context = provision_owner_tenant(db, google_sub="missing", email="missing@example.com", tenant_slug="missing", tenant_name="Missing", database_key="missing", secret_ref="env:MISSING_URL")
    tenant_url = f"sqlite:///{tmp_path / 'missing.db'}"
    tenant_engine = create_engine(tenant_url)
    Base.metadata.create_all(tenant_engine)
    monkeypatch.setenv("MISSING_URL", tenant_url)
    monkeypatch.setattr(settings, "platform_database_url", platform_url)
    monkeypatch.setattr(settings, "tenancy_mode", "database_per_tenant")
    request = RequestStub(platform_owner_id=context.owner_id)
    dependency = get_compatible_db(request)
    db = next(dependency)
    with pytest.raises(HTTPException) as error:
        get_compatible_owner(request, db)
    assert error.value.status_code == 503
    dependency.close()
    tenant_engine.dispose()
    platform_engine.dispose()
    tenant_engine_manager.dispose_all()


def test_duplicate_local_owner_mapping_is_rejected():
    first = Owner(id=uuid.uuid4(), google_sub="same", email="same@example.com", is_active=True)
    second = Owner(id=uuid.uuid4(), google_sub="same", email="same@example.com", is_active=True)
    fake_db = SimpleNamespace(scalars=lambda statement: SimpleNamespace(all=lambda: [first, second]))
    platform_owner = SimpleNamespace(google_sub="same", email="same@example.com")
    tenant_context = SimpleNamespace(tenant_id="tenant")
    with pytest.raises(HTTPException) as error:
        resolve_tenant_local_owner(fake_db, platform_owner, tenant_context)
    assert error.value.status_code == 503
