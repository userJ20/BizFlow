import hashlib
import json
import secrets
from datetime import datetime, timedelta, timezone

from sqlalchemy import select, update
from sqlalchemy.orm import Session

from app.core.config import settings
from app.platform.models import PlatformAuditEvent, PlatformInvitation, PlatformTenant

INVITATION_TTL_HOURS = 48


class InvitationError(RuntimeError):
    def __init__(self, message: str, status_code: int = 400):
        super().__init__(message)
        self.status_code = status_code


def hash_invitation_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.strip().encode("utf-8")).hexdigest()


def generate_invitation_token() -> tuple[str, str]:
    raw_token = secrets.token_urlsafe(32)
    return raw_token, hash_invitation_token(raw_token)


def normalize_email(email: str) -> str:
    return email.strip().lower()


def _ensure_utc(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def record_audit_event(
    db: Session,
    *,
    event_type: str,
    actor_email: str,
    target_type: str,
    target_id: str,
    details: dict | None = None,
) -> PlatformAuditEvent:
    event = PlatformAuditEvent(
        event_type=event_type,
        actor_email=normalize_email(actor_email),
        target_type=target_type,
        target_id=target_id,
        details_json=json.dumps(details) if details else None,
    )
    db.add(event)
    return event


def effective_invitation_status(inv: PlatformInvitation, now: datetime | None = None) -> str:
    current_time = now or datetime.now(timezone.utc)
    if inv.status == "pending" and _ensure_utc(inv.expires_at) <= current_time:
        return "expired"
    return inv.status


def create_invitation(
    db: Session,
    *,
    email: str,
    business_name: str,
    owner_name: str,
    created_by: str,
    now: datetime | None = None,
) -> tuple[PlatformInvitation, str]:
    normalized_email = normalize_email(email)
    clean_business = business_name.strip()
    clean_owner = owner_name.strip()
    if not normalized_email or "@" not in normalized_email:
        raise InvitationError("A valid email address is required.", status_code=422)
    if not clean_business:
        raise InvitationError("Business name is required.", status_code=422)
    if not clean_owner:
        raise InvitationError("Owner name is required.", status_code=422)

    current_time = now or datetime.now(timezone.utc)
    raw_token, token_hash = generate_invitation_token()
    invitation = PlatformInvitation(
        email=normalized_email,
        business_name=clean_business,
        owner_name=clean_owner,
        token_hash=token_hash,
        status="pending",
        expires_at=current_time + timedelta(hours=INVITATION_TTL_HOURS),
        created_by=normalize_email(created_by),
    )
    db.add(invitation)
    db.flush()

    record_audit_event(
        db,
        event_type="invitation.created",
        actor_email=created_by,
        target_type="invitation",
        target_id=invitation.id,
        details={"email": normalized_email, "business_name": clean_business},
    )
    return invitation, raw_token


def get_invitation_by_token(db: Session, raw_token: str) -> PlatformInvitation | None:
    if not raw_token or not raw_token.strip():
        return None
    token_hash = hash_invitation_token(raw_token)
    return db.scalar(select(PlatformInvitation).where(PlatformInvitation.token_hash == token_hash))


def revoke_invitation(db: Session, invitation: PlatformInvitation, *, actor_email: str) -> PlatformInvitation:
    if invitation.status == "accepted":
        raise InvitationError("Accepted invitations cannot be revoked.", status_code=409)
    if invitation.status == "revoked":
        return invitation

    invitation.status = "revoked"
    record_audit_event(
        db,
        event_type="invitation.revoked",
        actor_email=actor_email,
        target_type="invitation",
        target_id=invitation.id,
        details={"email": invitation.email},
    )
    return invitation


def accept_invitation_atomically(
    db: Session,
    *,
    raw_token: str,
    verified_email: str,
    google_sub: str,
    tenant_id: str | None = None,
    now: datetime | None = None,
) -> PlatformInvitation:
    invitation = get_invitation_by_token(db, raw_token)
    if invitation is None:
        raise InvitationError("Invitation not found or invalid.", status_code=404)

    current_time = now or datetime.now(timezone.utc)
    if invitation.status == "revoked":
        raise InvitationError("This invitation has been revoked.", status_code=400)
    if invitation.status == "accepted":
        raise InvitationError("This invitation has already been used.", status_code=409)
    if _ensure_utc(invitation.expires_at) <= current_time:
        invitation.status = "expired"
        raise InvitationError("This invitation has expired.", status_code=400)

    if normalize_email(verified_email) != normalize_email(invitation.email):
        raise InvitationError(
            "Your Google account email does not match the invited email address.",
            status_code=403,
        )

    if settings.tenancy_mode == "database_per_tenant":
        if not tenant_id:
            raise InvitationError("A provisioned tenant_id is required in database_per_tenant mode.", status_code=400)
        tenant_row = db.get(PlatformTenant, tenant_id)
        if tenant_row is None or tenant_row.status != "active":
            raise InvitationError("Target tenant must exist and be active.", status_code=400)

    result = db.execute(
        update(PlatformInvitation)
        .where(
            PlatformInvitation.id == invitation.id,
            PlatformInvitation.status == "pending",
        )
        .values(
            status="accepted",
            accepted_by=google_sub.strip(),
            accepted_at=current_time,
            tenant_id=tenant_id,
        )
    )
    if result.rowcount != 1:
        raise InvitationError("This invitation has already been used.", status_code=409)

    db.refresh(invitation)
    record_audit_event(
        db,
        event_type="invitation.accepted",
        actor_email=verified_email,
        target_type="invitation",
        target_id=invitation.id,
        details={"google_sub": google_sub, "tenant_id": tenant_id},
    )
    return invitation
