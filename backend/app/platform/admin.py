import time
from collections import defaultdict
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.platform.email import EmailDeliveryError, get_email_service
from app.platform.rate_limit import check_resend_rate_limit
from app.platform.invitation_requests import (
    approve_replacement_request,
    create_replacement_request,
    reject_replacement_request,
)
from app.platform.invitations import (
    InvitationError,
    create_invitation,
    effective_invitation_status,
    get_invitation_by_token,
    normalize_email,
    record_audit_event,
    revoke_invitation,
)
from app.platform.models import (
    PlatformAdminIdentity,
    PlatformAuditEvent,
    PlatformInvitation,
    PlatformInvitationRequest,
    PlatformOwnerIdentity,
    PlatformTenant,
    TenantDatabaseConfig,
    TenantOwnerAssignment,
)
from app.platform.session import get_platform_db

platform_router = APIRouter(prefix="/api/platform", tags=["Platform Administration"])
public_invite_router = APIRouter(prefix="/api/public/invitations", tags=["Public Invitations"])

# Simple per-IP rate limiter for public resend requests (max 5 per 10 minutes)
_RESEND_RATE_BUCKET: dict[str, list[float]] = defaultdict(list)
_RESEND_WINDOW_SECONDS = 600
_RESEND_MAX_REQUESTS = 5


def _check_resend_rate_limit(client_key: str) -> None:
    now = time.monotonic()
    history = [ts for ts in _RESEND_RATE_BUCKET[client_key] if now - ts < _RESEND_WINDOW_SECONDS]
    if len(history) >= _RESEND_MAX_REQUESTS:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many replacement requests. Please try again later.",
        )
    history.append(now)
    _RESEND_RATE_BUCKET[client_key] = history


def _is_configured_admin_email(email: str, db: Session) -> bool:
    norm = normalize_email(email)
    if settings.platform_admin_emails:
        allowed = {normalize_email(e) for e in settings.platform_admin_emails.split(",") if e.strip()}
        if norm in allowed:
            return True
    admin_row = db.scalar(
        select(PlatformAdminIdentity).where(
            PlatformAdminIdentity.email == norm,
            PlatformAdminIdentity.is_active.is_(True),
        )
    )
    return admin_row is not None


def require_platform_admin(
    request: Request,
    db: Session = Depends(get_platform_db),
) -> str:
    admin_email = request.session.get("platform_admin_email")
    if not admin_email:
        owner_id = request.session.get("platform_owner_id")
        if owner_id:
            owner = db.get(PlatformOwnerIdentity, owner_id)
            if owner and owner.is_active:
                admin_email = owner.email

    if not admin_email:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Platform administrator authentication required.",
        )

    if not _is_configured_admin_email(admin_email, db):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="You are not authorized to access platform administration.",
        )
    return normalize_email(admin_email)


class CreateInvitationPayload(BaseModel):
    business_name: str = Field(min_length=1, max_length=255)
    owner_name: str = Field(min_length=1, max_length=255)
    email: str = Field(min_length=3, max_length=320)


class RejectRequestPayload(BaseModel):
    reason: str | None = Field(default=None, max_length=500)


class PublicResendPayload(BaseModel):
    token: str = Field(min_length=10, max_length=255)


class SuspendTenantPayload(BaseModel):
    reason: str = Field(default="Suspended by platform administrator", min_length=1, max_length=500)


def _serialize_invitation(inv: PlatformInvitation) -> dict:
    return {
        "id": inv.id,
        "email": inv.email,
        "business_name": inv.business_name,
        "owner_name": inv.owner_name,
        "status": effective_invitation_status(inv),
        "expires_at": inv.expires_at.isoformat(),
        "created_at": inv.created_at.isoformat() if inv.created_at else None,
        "created_by": inv.created_by,
        "accepted_by": inv.accepted_by,
        "accepted_at": inv.accepted_at.isoformat() if inv.accepted_at else None,
        "tenant_id": inv.tenant_id,
    }


@platform_router.get("/overview")
def get_platform_overview(
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    total_tenants = db.scalar(select(func.count(PlatformTenant.id))) or 0
    active_tenants = db.scalar(select(func.count(PlatformTenant.id)).where(PlatformTenant.status == "active")) or 0
    suspended_tenants = db.scalar(select(func.count(PlatformTenant.id)).where(PlatformTenant.status == "suspended")) or 0

    now = datetime.now(timezone.utc)
    pending_invitations = (
        db.scalar(
            select(func.count(PlatformInvitation.id)).where(
                PlatformInvitation.status == "pending",
                PlatformInvitation.expires_at > now,
            )
        )
        or 0
    )
    pending_requests = (
        db.scalar(
            select(func.count(PlatformInvitationRequest.id)).where(
                PlatformInvitationRequest.status == "pending"
            )
        )
        or 0
    )
    recent_invitations = db.scalars(
        select(PlatformInvitation).order_by(PlatformInvitation.created_at.desc()).limit(5)
    ).all()

    return {
        "stats": {
            "total_tenants": total_tenants,
            "registered_businesses": total_tenants,
            "active_tenants": active_tenants,
            "suspended_tenants": suspended_tenants,
            "pending_invitations": pending_invitations,
            "pending_requests": pending_requests,
        },
        "recent_invitations": [_serialize_invitation(inv) for inv in recent_invitations],
    }


@platform_router.post("/invitations", status_code=status.HTTP_201_CREATED)
def create_platform_invitation(
    payload: CreateInvitationPayload,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    try:
        invitation, raw_token = create_invitation(
            db,
            email=payload.email,
            business_name=payload.business_name,
            owner_name=payload.owner_name,
            created_by=admin_email,
        )
        invite_url = f"{settings.frontend_url}/invite/{raw_token}"
        email_service = get_email_service()
        email_service.send_invitation_email(
            to_email=invitation.email,
            owner_name=invitation.owner_name,
            business_name=invitation.business_name,
            invite_url=invite_url,
            expires_hours=48,
        )
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Invitation was not created because email delivery failed.",
        ) from exc

    return {
        "invitation": _serialize_invitation(invitation),
        "invite_url": invite_url,
    }


@platform_router.get("/invitations")
def list_platform_invitations(
    status_filter: str | None = Query(default=None, alias="status"),
    search: str | None = Query(default=None),
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    stmt = select(PlatformInvitation).order_by(PlatformInvitation.created_at.desc())
    if search and search.strip():
        term = f"%{search.strip().lower()}%"
        stmt = stmt.where(
            func.lower(PlatformInvitation.business_name).like(term)
            | func.lower(PlatformInvitation.email).like(term)
        )
    rows = db.scalars(stmt).all()
    serialized = [_serialize_invitation(inv) for inv in rows]
    if status_filter and status_filter != "all":
        serialized = [item for item in serialized if item["status"] == status_filter]
    return {"invitations": serialized}


@platform_router.get("/invitations/{invitation_id}")
def get_platform_invitation_detail(
    invitation_id: str,
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    inv = db.get(PlatformInvitation, invitation_id)
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    return {"invitation": _serialize_invitation(inv)}


@platform_router.post("/invitations/{invitation_id}/revoke")
def revoke_platform_invitation(
    invitation_id: str,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    inv = db.get(PlatformInvitation, invitation_id)
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    try:
        revoke_invitation(db, inv, actor_email=admin_email)
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"invitation": _serialize_invitation(inv)}


@platform_router.post("/invitations/{invitation_id}/resend", status_code=status.HTTP_201_CREATED)
def resend_platform_invitation(
    invitation_id: str,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    old_inv = db.get(PlatformInvitation, invitation_id)
    if old_inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    if old_inv.status == "accepted":
        raise HTTPException(status_code=status.HTTP_409_CONFLICT, detail="Accepted invitations cannot be reissued.")

    try:
        if old_inv.status == "pending":
            old_inv.status = "revoked"
        new_inv, raw_token = create_invitation(
            db,
            email=old_inv.email,
            business_name=old_inv.business_name,
            owner_name=old_inv.owner_name,
            created_by=admin_email,
        )
        invite_url = f"{settings.frontend_url}/invite/{raw_token}"
        get_email_service().send_invitation_email(
            to_email=new_inv.email,
            owner_name=new_inv.owner_name,
            business_name=new_inv.business_name,
            invite_url=invite_url,
            expires_hours=48,
        )
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Replacement invitation was not created because email delivery failed.",
        ) from exc

    return {"invitation": _serialize_invitation(new_inv), "invite_url": invite_url}


@public_invite_router.get("/{token}")
def validate_public_invitation(
    token: str,
    db: Session = Depends(get_platform_db),
):
    inv = get_invitation_by_token(db, token)
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")
    return {
        "business_name": inv.business_name,
        "owner_name": inv.owner_name,
        "email": inv.email,
        "status": effective_invitation_status(inv),
        "expires_at": inv.expires_at.isoformat(),
    }


@public_invite_router.post("/request-resend", status_code=status.HTTP_201_CREATED)
def request_invitation_resend(
    payload: PublicResendPayload,
    request: Request,
    db: Session = Depends(get_platform_db),
):
    client_ip = request.client.host if request.client else "unknown"
    check_resend_rate_limit(client_ip)

    requester_email = request.session.get("pending_invite_email")
    requester_sub = request.session.get("pending_invite_sub")
    if not requester_email or not requester_sub:
        owner_id = request.session.get("platform_owner_id")
        if owner_id:
            owner = db.get(PlatformOwnerIdentity, owner_id)
            if owner:
                requester_email = owner.email
                requester_sub = owner.google_sub

    if not requester_email or not requester_sub:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google authentication is required to request a replacement invitation.",
        )

    inv = get_invitation_by_token(db, payload.token)
    if inv is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Invitation not found.")

    try:
        req = create_replacement_request(
            db,
            invitation=inv,
            requester_email=requester_email,
            requester_google_sub=requester_sub,
        )
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    return {"id": req.id, "status": req.status}


@platform_router.get("/invitation-requests")
def list_platform_invitation_requests(
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    rows = db.scalars(
        select(PlatformInvitationRequest).order_by(PlatformInvitationRequest.created_at.desc())
    ).all()
    return {
        "requests": [
            {
                "id": r.id,
                "invitation_id": r.invitation_id,
                "requester_email": r.requester_email,
                "status": r.status,
                "created_at": r.created_at.isoformat() if r.created_at else None,
                "reviewed_at": r.reviewed_at.isoformat() if r.reviewed_at else None,
                "reviewed_by": r.reviewed_by,
                "rejection_reason": r.rejection_reason,
            }
            for r in rows
        ]
    }


@platform_router.post("/invitation-requests/{request_id}/approve")
def approve_platform_invitation_request(
    request_id: str,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    req = db.get(PlatformInvitationRequest, request_id)
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found.")
    try:
        updated_req, new_inv, raw_token = approve_replacement_request(
            db, req=req, reviewer_email=admin_email
        )
        invite_url = f"{settings.frontend_url}/invite/{raw_token}"
        get_email_service().send_invitation_email(
            to_email=new_inv.email,
            owner_name=new_inv.owner_name,
            business_name=new_inv.business_name,
            invite_url=invite_url,
            expires_hours=48,
        )
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    except EmailDeliveryError as exc:
        db.rollback()
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Failed to deliver replacement invitation email.",
        ) from exc

    return {
        "request_status": updated_req.status,
        "invitation": _serialize_invitation(new_inv),
        "invite_url": invite_url,
    }


@platform_router.post("/invitation-requests/{request_id}/reject")
def reject_platform_invitation_request(
    request_id: str,
    payload: RejectRequestPayload,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    req = db.get(PlatformInvitationRequest, request_id)
    if req is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Request not found.")
    try:
        updated_req = reject_replacement_request(
            db, req=req, reviewer_email=admin_email, reason=payload.reason
        )
        db.commit()
    except InvitationError as exc:
        db.rollback()
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
    return {"id": updated_req.id, "status": updated_req.status}


@platform_router.get("/tenants")
def list_platform_tenants(
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    tenants = db.scalars(select(PlatformTenant).order_by(PlatformTenant.created_at.desc())).all()
    results = []
    for t in tenants:
        assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.tenant_id == t.id))
        owner = db.get(PlatformOwnerIdentity, assignment.owner_id) if assignment else None
        results.append(
            {
                "id": t.id,
                "slug": t.slug,
                "name": t.name,
                "status": t.status,
                "schema_revision": t.schema_revision,
                "provisioning_attempts": t.provisioning_attempts,
                "provisioning_error": t.provisioning_error,
                "owner_email": owner.email if owner else None,
                "created_at": t.created_at.isoformat() if t.created_at else None,
            }
        )
    return {"tenants": results}


@platform_router.get("/tenants/{tenant_id}")
def get_platform_tenant_detail(
    tenant_id: str,
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    tenant = db.get(PlatformTenant, tenant_id)
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found.")
    assignment = db.scalar(select(TenantOwnerAssignment).where(TenantOwnerAssignment.tenant_id == tenant.id))
    owner = db.get(PlatformOwnerIdentity, assignment.owner_id) if assignment else None
    db_config = db.get(TenantDatabaseConfig, tenant.id)
    audit_events = db.scalars(
        select(PlatformAuditEvent)
        .where(PlatformAuditEvent.target_id == tenant.id)
        .order_by(PlatformAuditEvent.created_at.desc())
        .limit(20)
    ).all()

    return {
        "tenant": {
            "id": tenant.id,
            "slug": tenant.slug,
            "name": tenant.name,
            "status": tenant.status,
            "schema_revision": tenant.schema_revision,
            "provisioning_attempts": tenant.provisioning_attempts,
            "provisioning_error": tenant.provisioning_error,
            "created_at": tenant.created_at.isoformat() if tenant.created_at else None,
            "owner_email": owner.email if owner else None,
            "owner_display_name": owner.display_name if owner else None,
            "database_key": db_config.database_key if db_config else None,
            "database_provider": db_config.provider if db_config else None,
        },
        "audit_events": [
            {
                "id": e.id,
                "event_type": e.event_type,
                "actor_email": e.actor_email,
                "created_at": e.created_at.isoformat() if e.created_at else None,
                "details_json": e.details_json,
            }
            for e in audit_events
        ],
    }


@platform_router.post("/tenants/{tenant_id}/suspend")
def suspend_platform_tenant(
    tenant_id: str,
    payload: SuspendTenantPayload | None = None,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    tenant = db.get(PlatformTenant, tenant_id)
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found.")
    previous_status = tenant.status
    tenant.status = "suspended"
    reason = payload.reason.strip() if payload else "Suspended by platform administrator"
    record_audit_event(
        db,
        event_type="tenant.suspended",
        actor_email=admin_email,
        target_type="tenant",
        target_id=tenant.id,
        details={"previous_status": previous_status, "new_status": "suspended", "reason": reason},
    )
    db.commit()
    return {"id": tenant.id, "status": tenant.status, "reason": reason}


@platform_router.post("/tenants/{tenant_id}/reactivate")
def reactivate_platform_tenant(
    tenant_id: str,
    admin_email: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    tenant = db.get(PlatformTenant, tenant_id)
    if tenant is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Tenant not found.")
    previous_status = tenant.status
    tenant.status = "active"
    record_audit_event(
        db,
        event_type="tenant.reactivated",
        actor_email=admin_email,
        target_type="tenant",
        target_id=tenant.id,
        details={"previous_status": previous_status, "new_status": "active"},
    )
    db.commit()
    return {"id": tenant.id, "status": tenant.status}


@platform_router.get("/audit-events")
def list_platform_audit_events(
    _admin: str = Depends(require_platform_admin),
    db: Session = Depends(get_platform_db),
):
    events = db.scalars(
        select(PlatformAuditEvent).order_by(PlatformAuditEvent.created_at.desc()).limit(100)
    ).all()
    return {
        "events": [
            {
                "id": e.id,
                "event_type": e.event_type,
                "actor_email": e.actor_email,
                "target_type": e.target_type,
                "target_id": e.target_id,
                "details_json": e.details_json,
                "created_at": e.created_at.isoformat() if e.created_at else None,
            }
            for e in events
        ]
    }
