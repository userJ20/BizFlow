import hashlib
import json
import logging
import os
import shutil
import subprocess
import tempfile
import time
from dataclasses import dataclass, field
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.models import PlatformTenant, TenantDatabaseConfig

logger = logging.getLogger(__name__)


class BackupError(RuntimeError):
    pass


class BackupLockError(BackupError):
    pass


@dataclass
class BackupConfig:
    platform_db_url: str
    storage_dir: Path
    state_dir: Path
    restic_repository: str | None = None
    restic_password: str | None = None
    retention_daily: int = 7
    retention_weekly: int = 4
    retention_monthly: int = 12
    alert_email: str | None = None
    max_retries: int = 2


@dataclass
class TenantBackupTarget:
    tenant_id: str
    slug: str
    status: str
    schema_revision: str | None
    database_key: str


@dataclass
class BackupResult:
    started_at: str
    completed_at: str | None = None
    success: bool = False
    platform_db_ok: bool = False
    documents_ok: bool = False
    external_upload_ok: bool = False
    verification_ok: bool = False
    tenant_results: dict[str, dict[str, Any]] = field(default_factory=dict)
    errors: list[str] = field(default_factory=list)


class BackupLock:
    """File-based lock to prevent overlapping backup runs."""

    def __init__(self, lock_path: Path):
        self.lock_path = lock_path

    def __enter__(self):
        self.lock_path.parent.mkdir(parents=True, exist_ok=True)
        try:
            fd = os.open(str(self.lock_path), os.O_CREAT | os.O_EXCL | os.O_WRONLY)
            os.write(fd, f"{os.getpid()}\n".encode("utf-8"))
            os.close(fd)
        except FileExistsError as exc:
            raise BackupLockError("Another backup process is already running.") from exc
        return self

    def __exit__(self, exc_type, exc_val, exc_tb):
        try:
            self.lock_path.unlink(missing_ok=True)
        except OSError:
            pass


def discover_tenant_targets(db: Session) -> list[TenantBackupTarget]:
    """Dynamically discover all registered tenants (active, suspended, etc.)."""
    tenants = db.scalars(select(PlatformTenant).order_by(PlatformTenant.created_at.asc())).all()
    targets: list[TenantBackupTarget] = []
    for t in tenants:
        cfg = db.get(TenantDatabaseConfig, t.id)
        if cfg is None:
            targets.append(
                TenantBackupTarget(
                    tenant_id=t.id,
                    slug=t.slug,
                    status=t.status,
                    schema_revision=t.schema_revision,
                    database_key="",
                )
            )
        else:
            targets.append(
                TenantBackupTarget(
                    tenant_id=t.id,
                    slug=t.slug,
                    status=t.status,
                    schema_revision=t.schema_revision,
                    database_key=cfg.database_key,
                )
            )
    return targets


def _sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def backup_documents(storage_dir: Path, dest_dir: Path) -> dict[str, Any]:
    """Copy persistent documents and generate a SHA-256 manifest, detecting mid-copy changes."""
    dest_docs = dest_dir / "documents"
    dest_docs.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict[str, Any]] = {}

    if not storage_dir.exists():
        return {"file_count": 0, "manifest": manifest}

    for src_file in sorted(storage_dir.rglob("*")):
        if not src_file.is_file():
            continue
        rel = src_file.relative_to(storage_dir).as_posix()
        stat_before = src_file.stat()
        hash_before = _sha256_file(src_file)

        target_file = dest_docs / rel
        target_file.parent.mkdir(parents=True, exist_ok=True)
        shutil.copy2(src_file, target_file)

        stat_after = src_file.stat()
        if stat_before.st_mtime_ns != stat_after.st_mtime_ns or stat_before.st_size != stat_after.st_size:
            raise BackupError(f"Document modified during backup: {rel}")

        hash_copied = _sha256_file(target_file)
        if hash_copied != hash_before:
            raise BackupError(f"Document checksum mismatch after copy: {rel}")

        manifest[rel] = {
            "sha256": hash_copied,
            "size": stat_after.st_size,
            "mtime_ns": stat_after.st_mtime_ns,
        }

    (dest_dir / "documents_manifest.json").write_text(
        json.dumps(manifest, indent=2), encoding="utf-8"
    )
    return {"file_count": len(manifest), "manifest": manifest}


def dump_postgres_database(db_url: str, output_file: Path) -> None:
    """Run pg_dump -Fc and verify archive readability with pg_restore --list."""
    output_file.parent.mkdir(parents=True, exist_ok=True)
    cmd_dump = ["pg_dump", "-Fc", "--no-owner", "--no-acl", "-f", str(output_file), db_url]
    res = subprocess.run(cmd_dump, capture_output=True, text=True, check=False)
    if res.returncode != 0:
        raise BackupError(f"pg_dump failed: {res.stderr.strip()}")

    cmd_verify = ["pg_restore", "--list", str(output_file)]
    ver = subprocess.run(cmd_verify, capture_output=True, text=True, check=False)
    if ver.returncode != 0:
        raise BackupError(f"pg_restore --list verification failed: {ver.stderr.strip()}")


def run_restic_command(args: list[str], config: BackupConfig, retries: int = 2) -> subprocess.CompletedProcess:
    if not config.restic_repository or not config.restic_password:
        raise BackupError("RESTIC_REPOSITORY and RESTIC_PASSWORD must be configured.")

    env = os.environ.copy()
    env["RESTIC_REPOSITORY"] = config.restic_repository
    env["RESTIC_PASSWORD"] = config.restic_password

    last_err = ""
    for attempt in range(retries + 1):
        res = subprocess.run(["restic", *args], env=env, capture_output=True, text=True, check=False)
        if res.returncode == 0:
            return res
        last_err = res.stderr.strip()
        if attempt < retries:
            time.sleep(2 ** attempt)
    raise BackupError(f"Restic command failed ({' '.join(args)}): {last_err}")


def apply_retention_policy(config: BackupConfig) -> None:
    """Prune old snapshots only after a verified backup."""
    run_restic_command(
        [
            "forget",
            "--keep-daily",
            str(config.retention_daily),
            "--keep-weekly",
            str(config.retention_weekly),
            "--keep-monthly",
            str(config.retention_monthly),
            "--prune",
        ],
        config,
    )


def restore_postgres_database(
    dump_file: Path,
    target_db_url: str,
    *,
    confirm: bool = False,
) -> None:
    if not confirm:
        raise BackupError("Explicit confirmation (confirm=True) is required before restoring a database.")
    if not dump_file.exists():
        raise BackupError(f"Backup archive not found: {dump_file}")

    res = subprocess.run(
        ["pg_restore", "--clean", "--if-exists", "--no-owner", "--no-acl", "-d", target_db_url, str(dump_file)],
        capture_output=True,
        text=True,
        check=False,
    )
    if res.returncode != 0:
        raise BackupError(f"pg_restore failed: {res.stderr.strip()}")


def save_backup_status(state_dir: Path, result: BackupResult) -> None:
    state_dir.mkdir(parents=True, exist_ok=True)
    status_file = state_dir / "backup_status.json"
    payload = {
        "started_at": result.started_at,
        "completed_at": result.completed_at,
        "success": result.success,
        "platform_db_ok": result.platform_db_ok,
        "documents_ok": result.documents_ok,
        "external_upload_ok": result.external_upload_ok,
        "verification_ok": result.verification_ok,
        "tenant_results": result.tenant_results,
        "errors": result.errors,
    }
    status_file.write_text(json.dumps(payload, indent=2), encoding="utf-8")


def execute_full_backup(
    db: Session,
    config: BackupConfig,
    *,
    dump_fn=dump_postgres_database,
    upload_fn=None,
) -> BackupResult:
    result = BackupResult(started_at=datetime.now(timezone.utc).isoformat())
    lock_file = config.state_dir / "backup.lock"

    with BackupLock(lock_file):
        with tempfile.TemporaryDirectory(prefix="bizflow_backup_") as tmp:
            tmp_dir = Path(tmp)

            # 1. Platform DB
            try:
                dump_fn(config.platform_db_url, tmp_dir / "platform.dump")
                result.platform_db_ok = True
            except Exception as exc:
                result.errors.append(f"Platform DB backup failed: {exc}")

            # 2. Tenant DBs
            targets = discover_tenant_targets(db)
            all_tenants_ok = True
            for target in targets:
                if not target.database_key:
                    all_tenants_ok = False
                    result.tenant_results[target.slug] = {
                        "ok": False,
                        "status": target.status,
                        "schema_revision": target.schema_revision,
                        "error": "Missing database_key",
                    }
                    result.errors.append(f"Tenant {target.slug} missing database_key")
                    continue
                try:
                    dump_fn(target.database_key, tmp_dir / "tenants" / f"{target.slug}.dump")
                    result.tenant_results[target.slug] = {
                        "ok": True,
                        "status": target.status,
                        "schema_revision": target.schema_revision,
                    }
                except Exception as exc:
                    all_tenants_ok = False
                    result.tenant_results[target.slug] = {
                        "ok": False,
                        "status": target.status,
                        "schema_revision": target.schema_revision,
                        "error": str(exc),
                    }
                    result.errors.append(f"Tenant {target.slug} backup failed: {exc}")

            # 3. Document storage
            try:
                backup_documents(config.storage_dir, tmp_dir)
                result.documents_ok = True
            except Exception as exc:
                result.errors.append(f"Document backup failed: {exc}")

            # 4. Metadata
            (tmp_dir / "backup_metadata.json").write_text(
                json.dumps(
                    {
                        "started_at": result.started_at,
                        "tenants": result.tenant_results,
                    },
                    indent=2,
                ),
                encoding="utf-8",
            )

            # 5. External encrypted upload & verification
            if result.platform_db_ok and all_tenants_ok and result.documents_ok:
                try:
                    if upload_fn is not None:
                        upload_fn(tmp_dir, config)
                    elif config.restic_repository and config.restic_password:
                        run_restic_command(["backup", str(tmp_dir)], config, retries=config.max_retries)
                        run_restic_command(["check"], config, retries=1)
                        apply_retention_policy(config)
                    result.external_upload_ok = True
                    result.verification_ok = True
                    result.success = True
                except Exception as exc:
                    result.errors.append(f"External backup/verification failed: {exc}")

            result.completed_at = datetime.now(timezone.utc).isoformat()
            save_backup_status(config.state_dir, result)

    return result
