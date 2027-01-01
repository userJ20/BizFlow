from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
from threading import Barrier

import pytest
from sqlalchemy import create_engine, text
from sqlalchemy.exc import SQLAlchemyError
from cryptography.fernet import Fernet
from pydantic import SecretStr

from app.core.config import settings
from app.platform.secrets import encrypt_tenant_credential

from app.platform.resolution import TenantContext
from app.platform.tenant_db import EnvironmentSecretResolver, TenantDatabaseError, TenantEngineManager


class MappingResolver:
    def __init__(self, values):
        self.values = values

    def resolve(self, reference):
        value = self.values.get(reference)
        if not value:
            raise TenantDatabaseError("missing secret")
        return value


def context(tenant_id, reference):
    return TenantContext(tenant_id=tenant_id, owner_id=f"owner-{tenant_id}", database_key=tenant_id, secret_ref=reference, provider="test")


def test_r_and_a_receive_independent_sessions_and_data(tmp_path: Path):
    resolver = MappingResolver({"r": f"sqlite:///{tmp_path / 'r.db'}", "a": f"sqlite:///{tmp_path / 'a.db'}"})
    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=lambda url, **_: create_engine(url), max_engines=2)

    with manager.session(context("r", "r")) as r_db:
        r_db.execute(text("create table records (value text)"))
        r_db.execute(text("insert into records values ('R')"))
        r_db.commit()
    with manager.session(context("a", "a")) as a_db:
        a_db.execute(text("create table records (value text)"))
        a_db.execute(text("insert into records values ('A')"))
        a_db.commit()

    with manager.session(context("r", "r")) as r_db, manager.session(context("a", "a")) as a_db:
        assert r_db.execute(text("select value from records")).scalar_one() == "R"
        assert a_db.execute(text("select value from records")).scalar_one() == "A"
        assert r_db is not a_db


def test_secret_reference_never_becomes_a_platform_record_or_response_value():
    tenant = context("r", "env:BIZFLOW_R_URL")
    assert tenant.secret_ref.startswith("env:")
    assert "postgresql" not in tenant.secret_ref


def test_unknown_secret_reference_is_rejected():
    manager = TenantEngineManager(secret_resolver=MappingResolver({}), engine_factory=lambda url, **_: create_engine(url))
    with pytest.raises(TenantDatabaseError, match="Tenant database is unavailable"):
        with manager.session(context("r", "missing")):
            pass


def test_unavailable_database_is_converted_to_safe_error():
    manager = TenantEngineManager(
        secret_resolver=MappingResolver({"broken": "postgresql+pg8000://invalid:invalid@127.0.0.1:1/unavailable"}),
        engine_factory=create_engine,
    )
    with pytest.raises(TenantDatabaseError, match="Tenant database is unavailable"):
        with manager.session(context("broken", "broken")):
            pass


def test_malformed_engine_configuration_is_converted_to_safe_error():
    def malformed_factory(url, **kwargs):
        raise ValueError("malformed URL details must not escape")

    manager = TenantEngineManager(secret_resolver=MappingResolver({"broken": "not-a-url"}), engine_factory=malformed_factory)
    with pytest.raises(TenantDatabaseError, match="Tenant database is unavailable"):
        with manager.session(context("broken", "broken")):
            pass


def test_bounded_cache_disposes_evicted_tenant_without_affecting_new_tenant(tmp_path: Path):
    resolver = MappingResolver({"r": f"sqlite:///{tmp_path / 'r.db'}", "a": f"sqlite:///{tmp_path / 'a.db'}"})
    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=lambda url, **_: create_engine(url), max_engines=1)
    with manager.session(context("r", "r")) as r_db:
        r_db.execute(text("select 1"))
    with manager.session(context("a", "a")) as a_db:
        assert a_db.execute(text("select 1")).scalar_one() == 1
    assert "a" in manager._engines
    assert "r" not in manager._engines
    manager.dispose_all()
    assert not manager._engines


def test_environment_resolver_does_not_accept_plaintext_or_unknown_formats(monkeypatch):
    resolver = EnvironmentSecretResolver()
    monkeypatch.setenv("BIZFLOW_R_URL", "sqlite:///:memory:")
    assert resolver.resolve("env:BIZFLOW_R_URL") == "sqlite:///:memory:"
    with pytest.raises(TenantDatabaseError):
        resolver.resolve("postgresql://user:password@host/db")
    with pytest.raises(TenantDatabaseError):
        resolver.resolve("env:UNKNOWN_URL")


def test_concurrent_same_tenant_requests_create_one_engine(tmp_path: Path):
    resolver = MappingResolver({"r": f"sqlite:///{tmp_path / 'r.db'}"})
    created = []

    def factory(url, **kwargs):
        engine = create_engine(url)
        created.append(engine)
        return engine

    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=factory, max_engines=2)
    barrier = Barrier(8)

    def request():
        barrier.wait()
        with manager.session(context("r", "r")) as db:
            return db.execute(text("select 1")).scalar_one()

    with ThreadPoolExecutor(max_workers=8) as pool:
        assert list(pool.map(lambda _: request(), range(8))) == [1] * 8
    assert len(created) == 1
    assert manager._active_sessions["r"] == 0


def test_active_session_prevents_lru_disposal_and_is_cleaned_after_exception(tmp_path: Path):
    resolver = MappingResolver({"r": f"sqlite:///{tmp_path / 'r.db'}", "a": f"sqlite:///{tmp_path / 'a.db'}"})
    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=lambda url, **_: create_engine(url), max_engines=1)
    with manager.session(context("r", "r")) as r_db:
        with manager.session(context("a", "a")) as a_db:
            assert a_db.execute(text("select 1")).scalar_one() == 1
            assert "r" in manager._engines
            assert "a" in manager._engines
        assert "r" in manager._engines
        assert "a" not in manager._engines
    assert manager._active_sessions["r"] == 0

    with pytest.raises(RuntimeError):
        with manager.session(context("r", "r")):
            raise RuntimeError("request failed")
    assert manager._active_sessions["r"] == 0


def test_dispose_active_tenant_retires_after_release_and_cannot_be_reused(tmp_path: Path):
    resolver = MappingResolver({"r": f"sqlite:///{tmp_path / 'r.db'}"})
    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=lambda url, **_: create_engine(url), max_engines=2)
    with manager.session(context("r", "r")):
        manager.dispose_tenant("r")
        with pytest.raises(TenantDatabaseError, match="being retired"):
            with manager.session(context("r", "r")):
                pass
        assert "r" in manager._engines
    assert "r" not in manager._engines


def test_distinct_tenants_with_same_secret_reference_still_have_distinct_engines(tmp_path: Path):
    shared_url = f"sqlite:///{tmp_path / 'shared.db'}"
    resolver = MappingResolver({"shared": shared_url})
    manager = TenantEngineManager(secret_resolver=resolver, engine_factory=lambda url, **_: create_engine(url), max_engines=2)
    with manager.session(context("r", "shared")) as r_db, manager.session(context("a", "shared")) as a_db:
        assert r_db is not a_db
        assert manager._engines["r"] is not manager._engines["a"]


def test_encrypted_tenant_credential_is_used(tmp_path: Path, monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    url = f"sqlite:///{tmp_path / 'encrypted.db'}"
    encrypted = encrypt_tenant_credential(url)

    class RejectLegacyResolver:
        def resolve(self, reference):
            raise AssertionError("Legacy resolver must not be called")

    manager = TenantEngineManager(
        secret_resolver=RejectLegacyResolver(),
        engine_factory=lambda database_url, **kwargs: create_engine(database_url),
    )
    tenant = TenantContext(
        tenant_id="encrypted-tenant",
        owner_id="owner-encrypted",
        database_key="encrypted-tenant",
        secret_ref="env:SHOULD_NOT_BE_USED",
        provider="encrypted",
        encrypted_connection_url=encrypted,
    )

    with manager.session(tenant) as db:
        assert db.execute(text("SELECT 1")).scalar_one() == 1


def test_invalid_encrypted_credential_fails_without_legacy_fallback(tmp_path: Path, monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    class RejectLegacyResolver:
        def resolve(self, reference):
            raise AssertionError("Legacy fallback must not be called")

    manager = TenantEngineManager(
        secret_resolver=RejectLegacyResolver(),
        engine_factory=lambda database_url, **kwargs: create_engine(database_url),
    )
    tenant = TenantContext(
        tenant_id="invalid-encrypted-tenant",
        owner_id="owner-invalid",
        database_key="invalid-encrypted-tenant",
        secret_ref="env:SHOULD_NOT_BE_USED",
        provider="encrypted",
        encrypted_connection_url="invalid-encrypted-token",
    )

    with pytest.raises(TenantDatabaseError, match="Tenant database is unavailable"):
        with manager.session(tenant):
            pass
