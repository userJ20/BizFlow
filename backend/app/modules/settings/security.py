
import hashlib
import hmac
import secrets
from datetime import datetime, timedelta, timezone

from app.modules.settings.models import OwnerSettings


SCRYPT_N = 2**14
SCRYPT_R = 8
SCRYPT_P = 1
SCRYPT_DKLEN = 64

MAX_FAILED_ATTEMPTS = 5
LOCKOUT_MINUTES = 15


def hash_app_password(password: str) -> str:
    """Create a salted scrypt password hash."""

    salt = secrets.token_bytes(16)

    password_hash = hashlib.scrypt(
        password.encode("utf-8"),
        salt=salt,
        n=SCRYPT_N,
        r=SCRYPT_R,
        p=SCRYPT_P,
        dklen=SCRYPT_DKLEN,
    )

    return (
        f"scrypt${SCRYPT_N}${SCRYPT_R}${SCRYPT_P}$"
        f"{salt.hex()}${password_hash.hex()}"
    )


def verify_app_password(password: str, stored_hash: str) -> bool:
    """Verify an app password using constant-time comparison."""

    try:
        algorithm, n, r, p, salt_hex, expected_hex = stored_hash.split("$")

        if algorithm != "scrypt":
            return False

        expected_hash = bytes.fromhex(expected_hex)

        actual_hash = hashlib.scrypt(
            password.encode("utf-8"),
            salt=bytes.fromhex(salt_hex),
            n=int(n),
            r=int(r),
            p=int(p),
            dklen=len(expected_hash),
        )

        return hmac.compare_digest(actual_hash, expected_hash)

    except (ValueError, TypeError):
        return False


def is_temporarily_locked(owner_settings: OwnerSettings) -> bool:
    """Check whether password verification is temporarily locked."""

    if owner_settings.locked_until is None:
        return False

    locked_until = owner_settings.locked_until

    if locked_until.tzinfo is None:
        locked_until = locked_until.replace(tzinfo=timezone.utc)

    return datetime.now(timezone.utc) < locked_until


def record_failed_attempt(owner_settings: OwnerSettings) -> None:
    """Record an incorrect password and apply temporary lockout."""

    owner_settings.failed_attempts += 1

    if owner_settings.failed_attempts >= MAX_FAILED_ATTEMPTS:
        owner_settings.locked_until = (
            datetime.now(timezone.utc)
            + timedelta(minutes=LOCKOUT_MINUTES)
        )


def reset_failed_attempts(owner_settings: OwnerSettings) -> None:
    """Clear failed-attempt tracking after successful verification."""

    owner_settings.failed_attempts = 0
    owner_settings.locked_until = None
