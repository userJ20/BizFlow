import json
import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, String, Text, UniqueConstraint, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Mapped, Session, mapped_column

from app.db.base import Base


class IdempotencyRecord(Base):
    __tablename__ = "idempotency_records"
    __table_args__ = (
        UniqueConstraint("owner_id", "method", "path", "idempotency_key", name="uq_idempotency_owner_req"),
    )

    id: Mapped[str] = mapped_column(String(36), primary_key=True, default=lambda: str(uuid.uuid4()))
    owner_id: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    method: Mapped[str] = mapped_column(String(10), nullable=False)
    path: Mapped[str] = mapped_column(String(255), nullable=False)
    idempotency_key: Mapped[str] = mapped_column(String(128), nullable=False)
    status_code: Mapped[int] = mapped_column(Integer, nullable=False)
    response_json: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), default=lambda: datetime.now(timezone.utc), nullable=False
    )


def get_idempotent_response(
    db: Session,
    *,
    owner_id: str,
    method: str,
    path: str,
    idempotency_key: str | None,
) -> tuple[int, dict] | None:
    if not idempotency_key or not idempotency_key.strip():
        return None
    row = db.scalar(
        select(IdempotencyRecord).where(
            IdempotencyRecord.owner_id == str(owner_id),
            IdempotencyRecord.method == method.upper(),
            IdempotencyRecord.path == path,
            IdempotencyRecord.idempotency_key == idempotency_key.strip(),
        )
    )
    if row is None:
        return None
    return row.status_code, json.loads(row.response_json)


def save_idempotent_response(
    db: Session,
    *,
    owner_id: str,
    method: str,
    path: str,
    idempotency_key: str | None,
    status_code: int,
    response_body: dict,
) -> None:
    if not idempotency_key or not idempotency_key.strip():
        return
    rec = IdempotencyRecord(
        owner_id=str(owner_id),
        method=method.upper(),
        path=path,
        idempotency_key=idempotency_key.strip(),
        status_code=status_code,
        response_json=json.dumps(response_body, default=str),
    )
    db.add(rec)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
