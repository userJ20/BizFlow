from datetime import datetime, timezone

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.invitations import (
    InvitationError,
    create_invitation,
    normalize_email,
    record_audit_event,
)
from app.platform.models import PlatformInvitation, PlatformInvitationRequest


def create_replacement_request(
    db: Session,
    *,
    invitation: PlatformInvitation,
    requester_email: str,
    requester_google_sub: str,
) -> PlatformInvitationRequest:
    norm_email = normalize_email(requester_email)
    if norm_email != normalize_email(invitation.email):
        raise InvitationError(
            "Requester email does not match the original invitation.",
            status_code=403,
        )

    if invitation.status == "accepted":
        raise InvitationError("This invitation has already been accepted.", status_code=409)
    if invitation.status == "revoked":
        raise InvitationError("Revoked invitations cannot be reissued.", status_code=400)

    existing_pending = db.scalar(
        select(PlatformInvitationRequest).where(
            PlatformInvitationRequest.invitation_id == invitation.id,
            PlatformInvitationRequest.status == "pending",
        )
    )
    if existing_pending is not None:
        raise InvitationError(
            "A replacement request is already pending for this invitation.",
            status_code=409,
        )

    req = PlatformInvitationRequest(
        invitation_id=invitation.id,
        requester_email=norm_email,
        requester_google_sub=requester_google_sub.strip(),
        status="pending",
    )
    db.add(req)
    db.flush()

    record_audit_event(
        db,
        event_type="invitation_request.created",
        actor_email=norm_email,
        target_type="invitation_request",
        target_id=req.id,
        details={"invitation_id": invitation.id},
    )
    return req


def approve_replacement_request(
    db: Session,
    *,
    req: PlatformInvitationRequest,
    reviewer_email: str,
    now: datetime | None = None,
) -> tuple[PlatformInvitationRequest, PlatformInvitation, str]:
    if req.status != "pending":
        raise InvitationError("Only pending requests can be approved.", status_code=409)

    original = db.get(PlatformInvitation, req.invitation_id)
    if original is None:
        raise InvitationError("Original invitation not found.", status_code=404)

    current_time = now or datetime.now(timezone.utc)
    req.status = "approved"
    req.reviewed_at = current_time
    req.reviewed_by = normalize_email(reviewer_email)

    new_inv, raw_token = create_invitation(
        db,
        email=original.email,
        business_name=original.business_name,
        owner_name=original.owner_name,
        created_by=reviewer_email,
        now=current_time,
    )

    record_audit_event(
        db,
        event_type="invitation_request.approved",
        actor_email=reviewer_email,
        target_type="invitation_request",
        target_id=req.id,
        details={"new_invitation_id": new_inv.id},
    )
    return req, new_inv, raw_token


def reject_replacement_request(
    db: Session,
    *,
    req: PlatformInvitationRequest,
    reviewer_email: str,
    reason: str | None = None,
    now: datetime | None = None,
) -> PlatformInvitationRequest:
    if req.status != "pending":
        raise InvitationError("Only pending requests can be rejected.", status_code=409)

    current_time = now or datetime.now(timezone.utc)
    req.status = "rejected"
    req.reviewed_at = current_time
    req.reviewed_by = normalize_email(reviewer_email)
    req.rejection_reason = reason.strip() if reason else None

    record_audit_event(
        db,
        event_type="invitation_request.rejected",
        actor_email=reviewer_email,
        target_type="invitation_request",
        target_id=req.id,
        details={"reason": req.rejection_reason},
    )
    return req
