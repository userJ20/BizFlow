from cryptography.fernet import Fernet, InvalidToken
from pydantic import SecretStr

from app.core.config import settings


class TenantCredentialError(RuntimeError):
    """Safe error for tenant credential encryption and decryption."""


def _fernet() -> Fernet:
    key: SecretStr | None = settings.tenant_credential_encryption_key

    if key is None:
        raise TenantCredentialError(
            "Tenant credential encryption is not configured"
        )

    try:
        return Fernet(key.get_secret_value().encode("utf-8"))
    except Exception as exc:
        raise TenantCredentialError(
            "Tenant credential encryption key is invalid"
        ) from exc


def encrypt_tenant_credential(value: str) -> str:
    if not value:
        raise TenantCredentialError("Tenant credential cannot be empty")

    try:
        return _fernet().encrypt(value.encode("utf-8")).decode("utf-8")
    except TenantCredentialError:
        raise
    except Exception as exc:
        raise TenantCredentialError(
            "Unable to encrypt tenant credential"
        ) from exc


def decrypt_tenant_credential(token: str) -> str:
    if not token:
        raise TenantCredentialError("Encrypted tenant credential is missing")

    try:
        return _fernet().decrypt(token.encode("utf-8")).decode("utf-8")
    except (InvalidToken, UnicodeDecodeError) as exc:
        raise TenantCredentialError(
            "Unable to decrypt tenant credential"
        ) from exc
