import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr

from app.core.config import settings
from app.platform.secrets import (
    TenantCredentialError,
    encrypt_tenant_credential,
    decrypt_tenant_credential,
)


def test_tenant_credential_encrypts_and_decrypts(monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(
        settings, "tenant_credential_encryption_key", SecretStr(key)
    )

    original = "postgresql+psycopg://tenant:private-password@localhost/tenant_db"
    encrypted = encrypt_tenant_credential(original)

    assert encrypted != original
    assert "private-password" not in encrypted
    assert decrypt_tenant_credential(encrypted) == original


def test_missing_encryption_key_fails_closed(monkeypatch):
    monkeypatch.setattr(
        settings, "tenant_credential_encryption_key", None
    )

    with pytest.raises(TenantCredentialError):
        encrypt_tenant_credential("test-credential")


def test_invalid_encryption_key_is_rejected(monkeypatch):
    monkeypatch.setattr(
        settings,
        "tenant_credential_encryption_key",
        SecretStr("invalid-key"),
    )

    with pytest.raises(TenantCredentialError):
        encrypt_tenant_credential("test-credential")


def test_wrong_key_cannot_decrypt_credential(monkeypatch):
    first_key = Fernet.generate_key().decode()
    second_key = Fernet.generate_key().decode()

    monkeypatch.setattr(
        settings, "tenant_credential_encryption_key", SecretStr(first_key)
    )
    encrypted = encrypt_tenant_credential("private-credential")

    monkeypatch.setattr(
        settings, "tenant_credential_encryption_key", SecretStr(second_key)
    )

    with pytest.raises(TenantCredentialError):
        decrypt_tenant_credential(encrypted)


def test_empty_credentials_are_rejected(monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(
        settings, "tenant_credential_encryption_key", SecretStr(key)
    )

    with pytest.raises(TenantCredentialError):
        encrypt_tenant_credential("")


def test_invalid_ciphertext_fails_closed(monkeypatch):
    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    with pytest.raises(TenantCredentialError):
        decrypt_tenant_credential("not-a-valid-fernet-token")


def test_tenant_role_name_is_deterministic_and_within_pg_limit():
    from app.platform.provisioning import PostgresTenantProvisioningProvider

    long_key = "tenant-" + ("very-long-slug-" * 6) + "abcdef123456"
    role_a = PostgresTenantProvisioningProvider.tenant_role_name(long_key)
    role_b = PostgresTenantProvisioningProvider.tenant_role_name(long_key)

    assert role_a == role_b
    assert len(role_a) <= 63
    assert role_a.startswith("bf_t_")


def test_engine_manager_fails_closed_in_production_without_encrypted_url(monkeypatch):
    from app.platform.resolution import TenantContext
    from app.platform.tenant_db import TenantDatabaseError, TenantEngineManager

    monkeypatch.setattr(settings, "environment", "production")
    monkeypatch.setattr(settings, "tenancy_mode", "database_per_tenant")

    manager = TenantEngineManager()
    ctx = TenantContext(
        tenant_id="t-1",
        owner_id="o-1",
        database_key="tenant-test-1",
        secret_ref="env:SOME_FALLBACK",
        provider="postgres",
        encrypted_connection_url=None,
    )

    with pytest.raises(TenantDatabaseError, match="unavailable"):
        with manager.session(ctx):
            pass


def test_engine_manager_fails_closed_on_decryption_failure_without_leaking_url(monkeypatch):
    from app.platform.resolution import TenantContext
    from app.platform.tenant_db import TenantDatabaseError, TenantEngineManager

    key1 = Fernet.generate_key().decode()
    key2 = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key1))
    secret_url = "postgresql+psycopg://bf_t_secret:super-secret-pw@localhost:5433/tenant_db"
    encrypted = encrypt_tenant_credential(secret_url)

    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key2))
    manager = TenantEngineManager()
    ctx = TenantContext(
        tenant_id="t-2",
        owner_id="o-2",
        database_key="tenant-test-2",
        secret_ref="env:UNUSED",
        provider="postgres",
        encrypted_connection_url=encrypted,
    )

    with pytest.raises(TenantDatabaseError) as exc_info:
        with manager.session(ctx):
            pass

    assert "super-secret-pw" not in str(exc_info.value)
    assert "bf_t_secret" not in str(exc_info.value)


def test_provisioner_encrypts_connection_url_and_preserves_idempotency(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.platform.models import PlatformBase, TenantDatabaseConfig
    from app.platform.provisioning import ProvisioningRequest, TenantProvisioner

    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    class UrlReturningProvider:
        def __init__(self):
            self.calls = 0

        def ensure_database(self, database_key: str) -> str:
            self.calls += 1
            return f"postgresql+psycopg://bf_t_role:pw_{self.calls}@localhost:5433/{database_key}"

        def apply_business_schema(self, database_key: str) -> str:
            return "0001_head"

        def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
            return None

        def verify_schema(self, database_key: str) -> bool:
            return True

    engine = create_engine("sqlite:///:memory:")
    PlatformBase.metadata.create_all(engine)

    with Session(engine) as db:
        provider = UrlReturningProvider()
        provisioner = TenantProvisioner(provider)
        req = ProvisioningRequest(
            google_sub="sub-enc-1",
            email="owner@example.com",
            tenant_slug="enc-shop",
            tenant_name="Enc Shop",
            secret_ref="managed:postgres",
        )
        ctx = provisioner.provision(db, req)
        assert ctx.encrypted_connection_url is not None
        assert "pw_1" not in ctx.encrypted_connection_url
        assert decrypt_tenant_credential(ctx.encrypted_connection_url).endswith("/" + ctx.database_key)

        row = db.get(TenantDatabaseConfig, ctx.tenant_id)
        assert row is not None
        assert row.encrypted_connection_url == ctx.encrypted_connection_url

        # Repeated provisioning is idempotent and returns stored encrypted URL
        ctx2 = provisioner.provision(db, req)
        assert ctx2.encrypted_connection_url == ctx.encrypted_connection_url
        assert provider.calls == 1


def test_provisioner_retry_after_failures_keeps_credentials_consistent(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.platform.models import PlatformBase, PlatformTenant, TenantDatabaseConfig
    from app.platform.provisioning import ProvisioningError, ProvisioningRequest, TenantProvisioner

    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    class FlakyProvider:
        def __init__(self):
            self.fail_stage = "schema"
            self.attempt = 0

        def ensure_database(self, database_key: str) -> str:
            self.attempt += 1
            return f"postgresql+psycopg://bf_t_role:pw_{self.attempt}@localhost:5433/{database_key}"

        def apply_business_schema(self, database_key: str) -> str:
            if self.fail_stage == "schema":
                raise RuntimeError("migration failed")
            return "0001_head"

        def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
            if self.fail_stage == "owner":
                raise RuntimeError("owner creation failed")

        def verify_schema(self, database_key: str) -> bool:
            return self.fail_stage != "verify"

    engine = create_engine("sqlite:///:memory:")
    PlatformBase.metadata.create_all(engine)

    with Session(engine) as db:
        provider = FlakyProvider()
        provisioner = TenantProvisioner(provider)
        req = ProvisioningRequest(
            google_sub="sub-retry-1",
            email="retry@example.com",
            tenant_slug="retry-shop",
            tenant_name="Retry Shop",
            secret_ref="managed:postgres",
        )

        # Attempt 1: fail during schema migration
        with pytest.raises(ProvisioningError):
            provisioner.provision(db, req)
        tenant = db.query(PlatformTenant).filter_by(slug="retry-shop").one()
        config = db.get(TenantDatabaseConfig, tenant.id)
        assert tenant.status == "failed"
        assert config.encrypted_connection_url is None

        # Attempt 2: fail during owner creation
        provider.fail_stage = "owner"
        with pytest.raises(ProvisioningError):
            provisioner.provision(db, req)
        db.refresh(tenant)
        db.refresh(config)
        assert tenant.status == "failed"
        assert config.encrypted_connection_url is None

        # Attempt 3: succeed
        provider.fail_stage = None
        ctx = provisioner.provision(db, req)
        db.refresh(tenant)
        db.refresh(config)
        assert tenant.status == "active"
        assert config.encrypted_connection_url == ctx.encrypted_connection_url
        assert decrypt_tenant_credential(ctx.encrypted_connection_url).startswith("postgresql+psycopg://bf_t_role:pw_3@")


def test_concurrent_provisioning_same_tenant_produces_single_consistent_credential(monkeypatch):
    import concurrent.futures
    from sqlalchemy import create_engine
    from sqlalchemy.orm import sessionmaker
    from sqlalchemy.pool import StaticPool
    from app.platform.models import PlatformBase
    from app.platform.provisioning import ProvisioningRequest, TenantProvisioner

    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    class SlowProvider:
        def __init__(self):
            self.calls = 0

        def ensure_database(self, database_key: str) -> str:
            import time
            self.calls += 1
            time.sleep(0.05)
            return f"postgresql+psycopg://bf_t_conc:pw_{self.calls}@localhost:5433/{database_key}"

        def apply_business_schema(self, database_key: str) -> str:
            return "0001_head"

        def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
            return None

        def verify_schema(self, database_key: str) -> bool:
            return True

    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    PlatformBase.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine)
    provider = SlowProvider()
    provisioner = TenantProvisioner(provider)
    req = ProvisioningRequest(
        google_sub="sub-conc-1",
        email="conc@example.com",
        tenant_slug="conc-shop",
        tenant_name="Conc Shop",
        secret_ref="managed:postgres",
    )

    def run_one():
        with SessionLocal() as db:
            return provisioner.provision(db, req)

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(run_one)
        f2 = pool.submit(run_one)
        ctx1 = f1.result()
        ctx2 = f2.result()

    assert ctx1.tenant_id == ctx2.tenant_id
    assert ctx1.encrypted_connection_url == ctx2.encrypted_connection_url
    assert provider.calls == 1


def test_validate_tenant_connection_url_rejects_mismatches_without_leaking_secret():
    from app.platform.provisioning import PostgresTenantProvisioningProvider, ProvisioningError

    provider = PostgresTenantProvisioningProvider()
    db_key = "tenant-alpha-123456"
    valid_url = provider.build_tenant_connection_url(db_key)
    provider.validate_tenant_connection_url(db_key, valid_url)

    bad_urls = [
        valid_url.replace("postgresql+psycopg://", "postgresql://"),
        f"postgresql+psycopg://wrong_user:secret_pw@{settings.postgres_host}:{settings.postgres_port}/{db_key}",
        f"postgresql+psycopg://{provider.tenant_role_name(db_key)}:secret_pw@{settings.postgres_host}:{settings.postgres_port}/other_db",
        f"postgresql+psycopg://{provider.tenant_role_name(db_key)}:secret_pw@evil-host:{settings.postgres_port}/{db_key}",
        f"postgresql+psycopg://{provider.tenant_role_name(db_key)}:secret_pw@{settings.postgres_host}:9999/{db_key}",
        "not-a-valid-url",
    ]
    for bad_url in bad_urls:
        with pytest.raises(ProvisioningError) as exc_info:
            provider.validate_tenant_connection_url(db_key, bad_url)
        assert "secret_pw" not in str(exc_info.value)


def test_active_tenant_ownership_validation_rejects_other_owners_and_mismatched_emails(monkeypatch):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from app.platform.models import PlatformBase
    from app.platform.provisioning import ProvisioningError, ProvisioningRequest, TenantProvisioner

    key = Fernet.generate_key().decode()
    monkeypatch.setattr(settings, "tenant_credential_encryption_key", SecretStr(key))

    class FakeProvider:
        def ensure_database(self, database_key: str, *, connection_url: str | None = None) -> str:
            return f"postgresql+psycopg://bf_t_own:pw@{settings.postgres_host}:{settings.postgres_port}/{database_key}"

        def apply_business_schema(self, database_key: str) -> str:
            return "0001_head"

        def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
            return None

        def verify_schema(self, database_key: str) -> bool:
            return True

        def verify_tenant_connection(self, connection_url: str) -> bool:
            return True

    engine = create_engine("sqlite:///:memory:")
    PlatformBase.metadata.create_all(engine)

    with Session(engine) as db:
        provisioner = TenantProvisioner(FakeProvider())
        legit_req = ProvisioningRequest(
            google_sub="sub-legit-1",
            email="legit@example.com",
            tenant_slug="owned-shop",
            tenant_name="Owned Shop",
            secret_ref="managed:postgres",
        )
        ctx = provisioner.provision(db, legit_req)

        # Legitimate owner can retrieve their active tenant context
        ctx_again = provisioner.provision(db, legit_req)
        assert ctx_again.tenant_id == ctx.tenant_id
        assert ctx_again.owner_id == ctx.owner_id

        # Different Google identity cannot retrieve another owner's active tenant context
        other_req = ProvisioningRequest(
            google_sub="sub-attacker-2",
            email="attacker@example.com",
            tenant_slug="owned-shop",
            tenant_name="Owned Shop",
            secret_ref="managed:postgres",
        )
        with pytest.raises(ProvisioningError, match="different owner"):
            provisioner.provision(db, other_req)

        # Same Google identity with mismatched email is rejected
        mismatched_email_req = ProvisioningRequest(
            google_sub="sub-legit-1",
            email="wrong@example.com",
            tenant_slug="owned-shop",
            tenant_name="Owned Shop",
            secret_ref="managed:postgres",
        )
        with pytest.raises(ProvisioningError, match="different email"):
            provisioner.provision(db, mismatched_email_req)


def test_advisory_lock_failure_and_unlock_failure_do_not_mask_errors():
    from unittest.mock import MagicMock
    from app.platform.provisioning import ProvisioningRequest, TenantProvisioner

    class DummyProvider:
        def ensure_database(self, database_key: str, *, connection_url: str | None = None) -> None:
            return None

        def apply_business_schema(self, database_key: str) -> str:
            return "0001"

        def create_local_owner(self, database_key: str, *, platform_owner_id: str, email: str) -> None:
            return None

        def verify_schema(self, database_key: str) -> bool:
            return True

        def verify_tenant_connection(self, connection_url: str) -> bool:
            return True

    provisioner = TenantProvisioner(DummyProvider())
    req = ProvisioningRequest(
        google_sub="sub-lock",
        email="lock@example.com",
        tenant_slug="lock-shop",
        tenant_name="Lock Shop",
        secret_ref="managed:postgres",
    )

    # 1. Lock acquisition failure should not attempt unlock
    lock_conn = MagicMock()
    lock_conn.execute.side_effect = RuntimeError("lock acquire failed")
    cm = MagicMock()
    cm.__enter__.return_value = lock_conn
    cm.__exit__.return_value = False
    raw_conn = MagicMock()
    raw_conn.execution_options.return_value = cm
    db = MagicMock()
    db.bind.dialect.name = "postgresql"
    db.bind.connect.return_value = raw_conn

    with pytest.raises(RuntimeError, match="lock acquire failed"):
        provisioner.provision(db, req)
    assert lock_conn.execute.call_count == 1

    # 2. Unlock failure should invalidate connection and not mask the original provisioning exception
    lock_conn2 = MagicMock()
    lock_conn2.execute.side_effect = [MagicMock(), RuntimeError("unlock failed")]
    cm2 = MagicMock()
    cm2.__enter__.return_value = lock_conn2
    cm2.__exit__.return_value = False
    raw_conn2 = MagicMock()
    raw_conn2.execution_options.return_value = cm2
    db2 = MagicMock()
    db2.bind.dialect.name = "postgresql"
    db2.bind.connect.return_value = raw_conn2

    provisioner._provision_locked = MagicMock(side_effect=ValueError("original provisioning error"))
    with pytest.raises(ValueError, match="original provisioning error"):
        provisioner.provision(db2, req)
    assert lock_conn2.execute.call_count == 2
    lock_conn2.invalidate.assert_called_once()

    # 3. Unlock returning False should invalidate connection
    lock_conn3 = MagicMock()
    unlock_res = MagicMock()
    unlock_res.scalar.return_value = False
    lock_conn3.execute.side_effect = [MagicMock(), unlock_res]
    cm3 = MagicMock()
    cm3.__enter__.return_value = lock_conn3
    cm3.__exit__.return_value = False
    raw_conn3 = MagicMock()
    raw_conn3.execution_options.return_value = cm3
    db3 = MagicMock()
    db3.bind.dialect.name = "postgresql"
    db3.bind.connect.return_value = raw_conn3

    provisioner._provision_locked = MagicMock(return_value="ok-ctx")
    assert provisioner.provision(db3, req) == "ok-ctx"
    lock_conn3.invalidate.assert_called_once()


    # 4. invalidate() raising an exception should not mask the original provisioning exception
    lock_conn4 = MagicMock()
    lock_conn4.execute.side_effect = [MagicMock(), RuntimeError("unlock failed")]
    lock_conn4.invalidate.side_effect = RuntimeError("invalidate failed")
    cm4 = MagicMock()
    cm4.__enter__.return_value = lock_conn4
    cm4.__exit__.return_value = False
    raw_conn4 = MagicMock()
    raw_conn4.execution_options.return_value = cm4
    db4 = MagicMock()
    db4.bind.dialect.name = "postgresql"
    db4.bind.connect.return_value = raw_conn4

    provisioner._provision_locked = MagicMock(side_effect=ValueError("original provisioning error"))
    with pytest.raises(ValueError, match="original provisioning error"):
        provisioner.provision(db4, req)
    lock_conn4.invalidate.assert_called_once()


def test_settings_production_database_per_tenant_requires_valid_fernet_key():
    from pydantic import ValidationError
    from app.core.config import Settings

    base_kwargs = {
        "_env_file": None,
        "postgres_db": "bizflow",
        "postgres_user": "bizflow_app",
        "postgres_password": "test-password",
    }

    # Production + database_per_tenant + missing key -> rejected
    with pytest.raises(ValidationError, match="TENANT_CREDENTIAL_ENCRYPTION_KEY"):
        Settings(
            **base_kwargs,
            environment="production",
            tenancy_mode="database_per_tenant",
            tenant_credential_encryption_key=None,
        )

    # Production + database_per_tenant + invalid key -> rejected without leaking key
    with pytest.raises(ValidationError) as exc_info:
        Settings(
            **base_kwargs,
            environment="production",
            tenancy_mode="database_per_tenant",
            tenant_credential_encryption_key="not-a-fernet-key-secret",
        )
    assert "not-a-fernet-key-secret" not in str(exc_info.value)

    # Production + database_per_tenant + valid key -> accepted
    valid_key = Fernet.generate_key().decode()
    prod_settings = Settings(
        **base_kwargs,
        environment="production",
        tenancy_mode="database_per_tenant",
        tenant_credential_encryption_key=valid_key,
    )
    assert prod_settings.tenant_credential_encryption_key is not None

    # Development without key -> accepted
    dev_settings = Settings(
        **base_kwargs,
        environment="development",
        tenancy_mode="database_per_tenant",
        tenant_credential_encryption_key=None,
    )
    assert dev_settings.tenant_credential_encryption_key is None

    # Production single-database mode without key -> accepted
    single_settings = Settings(
        **base_kwargs,
        environment="production",
        tenancy_mode="single",
        tenant_credential_encryption_key=None,
    )
    assert single_settings.tenant_credential_encryption_key is None


def test_postgres_provider_creates_isolated_least_privilege_roles():
    import uuid
    from psycopg import sql
    from sqlalchemy import create_engine, text
    from sqlalchemy.engine import make_url
    from app.platform.provisioning import PostgresTenantProvisioningProvider

    provider = PostgresTenantProvisioningProvider()
    admin_engine = create_engine(provider._admin_url("postgres"), isolation_level="AUTOCOMMIT")
    try:
        with admin_engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        admin_engine.dispose()
        pytest.skip("Local PostgreSQL is not reachable for integration test")

    suffix = uuid.uuid4().hex[:8]
    db_a = f"test_iso_a_{suffix}"
    db_b = f"test_iso_b_{suffix}"
    db_plat = f"test_iso_plat_{suffix}"
    role_a = provider.tenant_role_name(db_a)
    role_b = provider.tenant_role_name(db_b)

    try:
        with admin_engine.connect() as conn:
            raw_conn = conn.connection.driver_connection
            conn.execute(text(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(db_plat)).as_string(raw_conn)))
            conn.execute(text(sql.SQL("REVOKE ALL ON DATABASE {} FROM PUBLIC").format(sql.Identifier(db_plat)).as_string(raw_conn)))

        from app.platform.provisioning import ProvisioningError
        with pytest.raises(ProvisioningError, match="Reserved tenant connection URL is required"):
            provider.ensure_database(db_a)

        reserved_a = provider.build_tenant_connection_url(db_a)
        reserved_b = provider.build_tenant_connection_url(db_b)
        url_a = provider.ensure_database(db_a, connection_url=reserved_a)
        url_b = provider.ensure_database(db_b, connection_url=reserved_b)

        # Retry with reserved/existing connection_url must NOT rotate the password
        url_a_retry = provider.ensure_database(db_a, connection_url=url_a)
        assert url_a_retry == url_a

        assert role_a != role_b
        assert url_a != url_b

        with admin_engine.connect() as conn:
            for rname in (role_a, role_b):
                row = conn.execute(
                    text(
                        "SELECT rolsuper, rolcreatedb, rolcreaterole, rolinherit, rolcanlogin "
                        "FROM pg_roles WHERE rolname = :r"
                    ),
                    {"r": rname},
                ).one()
                assert row.rolsuper is False
                assert row.rolcreatedb is False
                assert row.rolcreaterole is False
                assert row.rolinherit is False
                assert row.rolcanlogin is True

        # Admin creates a table in db_a AFTER ensure_database (tests ALTER DEFAULT PRIVILEGES)
        db_a_admin = create_engine(provider._admin_url(db_a), isolation_level="AUTOCOMMIT")
        try:
            with db_a_admin.connect() as conn:
                conn.execute(text("CREATE TABLE items (id SERIAL PRIMARY KEY, name TEXT NOT NULL)"))
        finally:
            db_a_admin.dispose()

        # Tenant A can connect to db_a and perform CRUD, but cannot CREATE TABLE
        engine_a = create_engine(url_a)
        try:
            with engine_a.begin() as conn:
                conn.execute(text("INSERT INTO items (name) VALUES ('widget')"))
                val = conn.execute(text("SELECT name FROM items")).scalar()
                assert val == "widget"
                conn.execute(text("UPDATE items SET name = 'gadget'"))
                conn.execute(text("DELETE FROM items"))

            with pytest.raises(Exception):
                with engine_a.begin() as conn:
                    conn.execute(text("CREATE TABLE evil (id INT)"))

            with pytest.raises(Exception):
                with engine_a.begin() as conn:
                    conn.execute(text("ALTER TABLE items ADD COLUMN extra TEXT"))
        finally:
            engine_a.dispose()

        parsed_a = make_url(url_a)
        parsed_b = make_url(url_b)

        # Tenant A cannot connect to db_b or platform db
        for forbidden_db in (db_b, db_plat):
            cross_engine = create_engine(parsed_a.set(database=forbidden_db))
            try:
                with pytest.raises(Exception):
                    with cross_engine.connect() as conn:
                        conn.execute(text("SELECT 1"))
            finally:
                cross_engine.dispose()

        # Tenant B cannot connect to db_a
        cross_b = create_engine(parsed_b.set(database=db_a))
        try:
            with pytest.raises(Exception):
                with cross_b.connect() as conn:
                    conn.execute(text("SELECT 1"))
        finally:
            cross_b.dispose()
    finally:
        with admin_engine.connect() as conn:
            raw_conn = conn.connection.driver_connection
            for db_name in (db_a, db_b, db_plat):
                conn.execute(
                    text("SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = :d AND pid <> pg_backend_pid()"),
                    {"d": db_name},
                )
                conn.execute(text(sql.SQL("DROP DATABASE IF EXISTS {}").format(sql.Identifier(db_name)).as_string(raw_conn)))
            for rname in (role_a, role_b):
                conn.execute(text(sql.SQL("DROP ROLE IF EXISTS {}").format(sql.Identifier(rname)).as_string(raw_conn)))
        admin_engine.dispose()
