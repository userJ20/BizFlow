
import hashlib
import json
import uuid
from datetime import datetime, timezone
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.modules.settings.models import SettingsAuditLog


GENESIS_HASH = "0" * 64


def append_audit_event(
    db: Session,
    owner_id: uuid.UUID,
    action: str,
    category: str,
    outcome: str,
    details: dict[str, Any] | None = None,
    resource_id: str | None = None,
) -> SettingsAuditLog:
    """
    Append an immutable, hash-chained audit event.

    The caller is responsible for committing or rolling back
    the transaction containing this event.
    """

    # Serialize audit writes for this owner to prevent chain races.
    lock_key = int.from_bytes(owner_id.bytes[:8], "big", signed=True)

    db.execute(
        text("SELECT pg_advisory_xact_lock(:lock_key)"),
        {"lock_key": lock_key},
    )

    previous_event = db.scalar(
        select(SettingsAuditLog)
        .where(SettingsAuditLog.owner_id == owner_id)
        .order_by(
            SettingsAuditLog.created_at.desc(),
            SettingsAuditLog.id.desc(),
        )
        .limit(1)
    )

    previous_hash = (
        previous_event.event_hash
        if previous_event is not None
        else GENESIS_HASH
    )

    event_id = uuid.uuid4()
    created_at = datetime.now(timezone.utc)
    safe_details = details or {}

    payload = {
        "id": str(event_id),
        "owner_id": str(owner_id),
        "action": action,
        "category": category,
        "outcome": outcome,
        "details": safe_details,
        "resource_id": resource_id,
        "previous_hash": previous_hash,
        "created_at": created_at.isoformat(),
    }

    canonical_payload = json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
    )

    event_hash = hashlib.sha256(
        canonical_payload.encode("utf-8")
    ).hexdigest()

    event = SettingsAuditLog(
        id=event_id,
        owner_id=owner_id,
        action=action,
        category=category,
        outcome=outcome,
        details=safe_details,
        resource_id=resource_id,
        previous_hash=previous_hash,
        event_hash=event_hash,
        created_at=created_at,
    )

    db.add(event)
    db.flush()

    return event
