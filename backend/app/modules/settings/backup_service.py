import hashlib
import json
import os
import shutil
import subprocess
import tempfile
import uuid
import zipfile

from datetime import datetime, timezone
from pathlib import Path
from typing import Protocol

from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.scrypt import Scrypt


BACKEND_ROOT = Path(__file__).resolve().parents[3]
DOCUMENTS_ROOT = BACKEND_ROOT / "storage" / "documents"
BACKUP_ROOT = BACKEND_ROOT / "storage" / "backups"
TENANT_STORAGE_ROOT = BACKEND_ROOT / "storage" / "tenants"

CONTAINER_NAME = "bizflow-db"
MAGIC = b"BIZFLOW1"


class DatabaseDumpProvider(Protocol):
    def dump(self, tenant_id: str, destination: Path, backup_id: str) -> None:
        ...

    def restore(self, tenant_id: str, dump_path: Path) -> None:
        ...


def derive_key(password: str, salt: bytes) -> bytes:
    kdf = Scrypt(
        salt=salt,
        length=32,
        n=2**14,
        r=8,
        p=1,
    )
    return kdf.derive(password.encode("utf-8"))


def sha256_file(path: Path) -> str:
    digest = hashlib.sha256()

    with path.open("rb") as file:
        for chunk in iter(lambda: file.read(1024 * 1024), b""):
            digest.update(chunk)

    return digest.hexdigest()


def run_command(command: list[str]) -> None:
    result = subprocess.run(
        command,
        capture_output=True,
        text=True,
        timeout=600,
        check=False,
    )

    if result.returncode != 0:
        raise RuntimeError(
            "Backup command failed. Check Docker and PostgreSQL availability."
        )


def create_database_dump(
    destination: Path,
    backup_id: str,
    tenant_id: str = "single",
    provider: DatabaseDumpProvider | None = None,
) -> None:
    if tenant_id != "single":
        if provider is None:
            raise RuntimeError("Tenant-specific database dump provider is not configured")
        provider.dump(tenant_id, destination, backup_id)
        return
    container_file = f"/tmp/bizflow_{backup_id}.dump"

    try:
        run_command([
            "docker",
            "exec",
            CONTAINER_NAME,
            "sh",
            "-c",
            (
                f'pg_dump -U "$POSTGRES_USER" '
                f'-d "$POSTGRES_DB" -Fc -f "{container_file}"'
            ),
        ])

        run_command([
            "docker",
            "exec",
            CONTAINER_NAME,
            "pg_restore",
            "--list",
            container_file,
        ])

        run_command([
            "docker",
            "cp",
            f"{CONTAINER_NAME}:{container_file}",
            str(destination),
        ])

    finally:
        subprocess.run(
            [
                "docker",
                "exec",
                CONTAINER_NAME,
                "rm",
                "-f",
                container_file,
            ],
            capture_output=True,
            check=False,
        )


def create_backup(
    password: str,
    tenant_id: str = "single",
    schema_revision: str = "unknown",
    dump_provider: DatabaseDumpProvider | None = None,
) -> dict:
    backup_root = BACKUP_ROOT if tenant_id == "single" else TENANT_STORAGE_ROOT / tenant_id / "backups"
    documents_root = DOCUMENTS_ROOT if tenant_id == "single" else TENANT_STORAGE_ROOT / tenant_id / "documents"
    backup_root.mkdir(parents=True, exist_ok=True)

    backup_id = str(uuid.uuid4())
    timestamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    filename = f"bizflow_backup_{timestamp}_{backup_id[:8]}.bfb"
    final_path = backup_root / filename

    try:
        with tempfile.TemporaryDirectory(
            prefix="bizflow_backup_"
        ) as temporary_directory:

            temp_root = Path(temporary_directory)
            dump_path = temp_root / "database.dump"
            archive_path = temp_root / "backup.zip"

            create_database_dump(dump_path, backup_id, tenant_id, dump_provider)

            document_count = 0

            with zipfile.ZipFile(
                archive_path,
                "w",
                compression=zipfile.ZIP_DEFLATED,
                compresslevel=6,
            ) as archive:

                archive.write(dump_path, "database/database.dump")

                if documents_root.exists():
                    for file_path in documents_root.rglob("*"):
                        if file_path.is_file():
                            relative_path = file_path.relative_to(documents_root)
                            archive.write(
                                file_path,
                                f"documents/{relative_path.as_posix()}",
                            )
                            document_count += 1

                manifest = {
                    "format": "BizFlow Backup",
                    "version": 1,
                    "tenant_id": tenant_id,
                    "schema_revision": schema_revision,
                    "created_at": datetime.now(
                        timezone.utc
                    ).isoformat(),
                    "database_dump_sha256": sha256_file(dump_path),
                    "document_count": document_count,
                }

                archive.writestr(
                    "manifest.json",
                    json.dumps(manifest, indent=2),
                )

            with zipfile.ZipFile(archive_path, "r") as archive:
                bad_file = archive.testzip()

                if bad_file is not None:
                    raise RuntimeError(
                        "Backup archive verification failed."
                    )

            salt = os.urandom(16)
            nonce = os.urandom(12)
            key = derive_key(password, salt)

            plaintext = archive_path.read_bytes()
            ciphertext = AESGCM(key).encrypt(
                nonce,
                plaintext,
                MAGIC,
            )

            with final_path.open("xb") as encrypted_file:
                encrypted_file.write(MAGIC)
                encrypted_file.write(salt)
                encrypted_file.write(nonce)
                encrypted_file.write(ciphertext)

            verification = verify_backup_file(final_path, password)

            return {
                "verified": verification["verified"],
                "filename": filename,
                "path": str(final_path),
                "size_bytes": final_path.stat().st_size,
                "checksum_sha256": sha256_file(final_path),
                "document_count": document_count,
            }

    except Exception:
        final_path.unlink(missing_ok=True)
        raise

def verify_backup_file(path: Path, password: str, expected_tenant_id: str | None = None) -> dict:
    with path.open("rb") as encrypted_file:
        magic = encrypted_file.read(len(MAGIC))

        if magic != MAGIC:
            raise RuntimeError("Invalid BizFlow backup format.")

        salt = encrypted_file.read(16)
        nonce = encrypted_file.read(12)
        ciphertext = encrypted_file.read()

    if len(salt) != 16 or len(nonce) != 12 or not ciphertext:
        raise RuntimeError("Backup file is incomplete.")

    key = derive_key(password, salt)

    try:
        plaintext = AESGCM(key).decrypt(
            nonce,
            ciphertext,
            MAGIC,
        )
    except Exception as exc:
        raise RuntimeError(
            "Backup password is incorrect or backup integrity failed."
        ) from exc

    with tempfile.TemporaryDirectory(
        prefix="bizflow_verify_"
    ) as temporary_directory:

        archive_path = Path(temporary_directory) / "verified.zip"
        archive_path.write_bytes(plaintext)

        with zipfile.ZipFile(archive_path, "r") as archive:
            bad_file = archive.testzip()

            if bad_file is not None:
                raise RuntimeError("Backup archive is corrupted.")

            if "manifest.json" not in archive.namelist():
                raise RuntimeError("Backup manifest is missing.")

            manifest = json.loads(
                archive.read("manifest.json").decode("utf-8")
            )

            if not manifest.get("tenant_id"):
                raise RuntimeError("Backup tenant identity is missing.")
            if not manifest.get("schema_revision"):
                raise RuntimeError("Backup schema revision is missing.")
            if expected_tenant_id is not None and manifest["tenant_id"] != expected_tenant_id:
                raise RuntimeError("Backup belongs to a different tenant.")

            dump_path = Path(temporary_directory) / "database.dump"
            dump_path.write_bytes(
                archive.read("database/database.dump")
            )

            if sha256_file(dump_path) != manifest["database_dump_sha256"]:
                raise RuntimeError("Database dump checksum mismatch.")

            return {
                "verified": True,
                "document_count": manifest["document_count"],
                "schema_revision": manifest["schema_revision"],
            }


def restore_verified_backup(
    path: Path,
    password: str,
    *,
    expected_tenant_id: str,
    confirm_tenant_id: str,
    restore_provider: DatabaseDumpProvider,
) -> dict:
    """Restore through an explicit provider after validating tenant identity.

    The application has no default restore provider and never performs an
    implicit destructive restore.
    """
    if confirm_tenant_id != expected_tenant_id:
        raise RuntimeError("Explicit tenant restore confirmation does not match target tenant")
    verify_backup_file(path, password, expected_tenant_id=expected_tenant_id)
    with tempfile.TemporaryDirectory(prefix="bizflow_restore_") as temporary_directory:
        archive_path = Path(temporary_directory) / "verified.zip"
        with path.open("rb") as encrypted_file:
            if encrypted_file.read(len(MAGIC)) != MAGIC:
                raise RuntimeError("Invalid BizFlow backup format.")
            salt = encrypted_file.read(16)
            nonce = encrypted_file.read(12)
            ciphertext = encrypted_file.read()
        plaintext = AESGCM(derive_key(password, salt)).decrypt(nonce, ciphertext, MAGIC)
        archive_path.write_bytes(plaintext)
        with zipfile.ZipFile(archive_path, "r") as archive:
            dump_path = Path(temporary_directory) / "database.dump"
            dump_path.write_bytes(archive.read("database/database.dump"))
            restore_provider.restore(expected_tenant_id, dump_path)
    return {"verified": True, "tenant_id": expected_tenant_id}

