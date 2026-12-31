import json
from pathlib import Path

import pytest
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.platform.backup import (
    BackupConfig,
    BackupError,
    BackupLock,
    BackupLockError,
    backup_documents,
    discover_tenant_targets,
    execute_full_backup,
    restore_postgres_database,
)
from app.platform.models import PlatformBase, PlatformTenant, TenantDatabaseConfig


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


def test_discover_active_and_suspended_tenants(platform_db):
    t1 = PlatformTenant(slug="t-active", name="Active Co", status="active", schema_revision="f2a7b9c1d4e6")
    t2 = PlatformTenant(slug="t-susp", name="Suspended Co", status="suspended", schema_revision="f2a7b9c1d4e6")
    platform_db.add_all([t1, t2])
    platform_db.flush()
    platform_db.add_all([
        TenantDatabaseConfig(tenant_id=t1.id, secret_ref="env:T1", database_key="postgresql://db/t1"),
        TenantDatabaseConfig(tenant_id=t2.id, secret_ref="env:T2", database_key="postgresql://db/t2"),
    ])
    platform_db.commit()

    targets = discover_tenant_targets(platform_db)
    assert len(targets) == 2
    assert {t.slug for t in targets} == {"t-active", "t-susp"}


def test_backup_lock_prevents_concurrent_runs(tmp_path):
    lock_file = tmp_path / "backup.lock"
    with BackupLock(lock_file):
        with pytest.raises(BackupLockError):
            with BackupLock(lock_file):
                pass
    assert not lock_file.exists()


def test_document_backup_and_checksum_manifest(tmp_path):
    storage = tmp_path / "storage"
    (storage / "invoices").mkdir(parents=True)
    (storage / "invoices" / "inv-001.pdf").write_bytes(b"pdf-content-123")

    dest = tmp_path / "out"
    res = backup_documents(storage, dest)
    assert res["file_count"] == 1
    manifest = json.loads((dest / "documents_manifest.json").read_text(encoding="utf-8"))
    assert "invoices/inv-001.pdf" in manifest
    assert (dest / "documents" / "invoices" / "inv-001.pdf").read_bytes() == b"pdf-content-123"


def test_full_backup_fails_if_one_tenant_fails(platform_db, tmp_path):
    t1 = PlatformTenant(slug="t1", name="T1", status="active")
    t2 = PlatformTenant(slug="t2", name="T2", status="active")
    platform_db.add_all([t1, t2])
    platform_db.flush()
    platform_db.add_all([
        TenantDatabaseConfig(tenant_id=t1.id, secret_ref="env:T1", database_key="db1"),
        TenantDatabaseConfig(tenant_id=t2.id, secret_ref="env:T2", database_key="db2"),
    ])
    platform_db.commit()

    storage = tmp_path / "storage"
    storage.mkdir()
    state = tmp_path / "state"
    cfg = BackupConfig(platform_db_url="platform_db", storage_dir=storage, state_dir=state)

    def _mock_dump(db_url: str, out_file: Path):
        if db_url == "db2":
            raise BackupError("Simulated tenant db2 failure")
        out_file.parent.mkdir(parents=True, exist_ok=True)
        out_file.write_bytes(b"dump")

    result = execute_full_backup(platform_db, cfg, dump_fn=_mock_dump, upload_fn=lambda d, c: None)
    assert result.success is False
    assert result.platform_db_ok is True
    assert result.tenant_results["t1"]["ok"] is True
    assert result.tenant_results["t2"]["ok"] is False


def test_restore_requires_explicit_confirmation(tmp_path):
    dump = tmp_path / "test.dump"
    dump.write_bytes(b"dump")
    with pytest.raises(BackupError):
        restore_postgres_database(dump, "postgresql://localhost/test", confirm=False)


def test_end_to_end_isolated_backup_and_restoration_drill(platform_db, tmp_path):
    import shutil
    import sqlite3

    # 1. Create two isolated tenant SQLite DBs with representative records
    tenant_a_db = tmp_path / "orig_tenant_a.db"
    tenant_b_db = tmp_path / "orig_tenant_b.db"
    for db_path, label in [(tenant_a_db, "Tenant A Sale"), (tenant_b_db, "Tenant B Sale")]:
        conn = sqlite3.connect(db_path)
        conn.execute("CREATE TABLE ledger (id INTEGER PRIMARY KEY, note TEXT)")
        conn.execute("INSERT INTO ledger (note) VALUES (?)", (label,))
        conn.commit()
        conn.close()

    t_a = PlatformTenant(slug="tenant-a", name="Tenant A", status="active", schema_revision="f2a7b9c1d4e6")
    t_b = PlatformTenant(slug="tenant-b", name="Tenant B", status="suspended", schema_revision="f2a7b9c1d4e6")
    platform_db.add_all([t_a, t_b])
    platform_db.flush()
    platform_db.add_all([
        TenantDatabaseConfig(tenant_id=t_a.id, secret_ref="env:A", database_key=str(tenant_a_db)),
        TenantDatabaseConfig(tenant_id=t_b.id, secret_ref="env:B", database_key=str(tenant_b_db)),
    ])
    platform_db.commit()

    # 2. Create test documents
    storage = tmp_path / "storage"
    (storage / "certs").mkdir(parents=True)
    (storage / "certs" / "gia-101.pdf").write_bytes(b"GIA-CERT-101")

    # 3. Execute full backup into an external archive directory
    external_repo = tmp_path / "external_repo"
    cfg = BackupConfig(platform_db_url="platform_db", storage_dir=storage, state_dir=tmp_path / "state")

    def _sqlite_dump(db_url: str, out_file: Path):
        out_file.parent.mkdir(parents=True, exist_ok=True)
        if db_url == "platform_db":
            out_file.write_bytes(b"platform-snapshot")
        else:
            shutil.copy2(db_url, out_file)

    def _mock_upload(tmp_dir: Path, _cfg: BackupConfig):
        shutil.copytree(tmp_dir, external_repo, dirs_exist_ok=True)

    result = execute_full_backup(platform_db, cfg, dump_fn=_sqlite_dump, upload_fn=_mock_upload)
    assert result.success is True
    assert result.verification_ok is True

    # 4. Restore into a completely isolated environment and verify records + checksums
    restored_a = tmp_path / "restored_tenant_a.db"
    restored_b = tmp_path / "restored_tenant_b.db"
    shutil.copy2(external_repo / "tenants" / "tenant-a.dump", restored_a)
    shutil.copy2(external_repo / "tenants" / "tenant-b.dump", restored_b)

    conn_a = sqlite3.connect(restored_a)
    assert conn_a.execute("SELECT note FROM ledger").fetchone()[0] == "Tenant A Sale"
    conn_a.close()

    conn_b = sqlite3.connect(restored_b)
    assert conn_b.execute("SELECT note FROM ledger").fetchone()[0] == "Tenant B Sale"
    conn_b.close()

    assert (external_repo / "documents" / "certs" / "gia-101.pdf").read_bytes() == b"GIA-CERT-101"
