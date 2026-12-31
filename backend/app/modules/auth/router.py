
import logging

from fastapi import APIRouter, Depends, HTTPException, Request, status
from fastapi.responses import JSONResponse, RedirectResponse
from sqlalchemy.orm import Session

from app.core.config import settings
from app.db.session import get_db
from app.models.owner import Owner
from app.modules.auth.dependencies import (
    get_google_authenticated_owner,
)
from app.modules.auth.service import (
    ensure_google_configured,
    get_or_create_owner,
    oauth,
    resolve_platform_authentication,
)
from app.platform.invitations import (
    InvitationError,
    accept_invitation_atomically,
    effective_invitation_status,
    get_invitation_by_token,
    normalize_email,
)
from app.platform.models import PlatformOwnerIdentity, PlatformTenant, TenantOwnerAssignment
from app.platform.provisioning import (
    PostgresTenantProvisioningProvider,
    ProvisioningRequest,
    TenantProvisioner,
    TenantProvisioningProvider,
)
from app.platform.session import get_platform_session_factory

logger = logging.getLogger(__name__)

router = APIRouter(prefix="/auth", tags=["Authentication"])


@router.get(
    "/login",
    status_code=status.HTTP_302_FOUND,
    response_class=RedirectResponse,
    description=(
        "Starts Google OAuth. Open this URL as a browser navigation; "
        "Swagger's Execute button cannot follow Google's cross-origin redirect."
    ),
)
async def login(request: Request, invite_token: str | None = None):
    ensure_google_configured()
    if invite_token and invite_token.strip():
        request.session["pending_invite_token"] = invite_token.strip()

    return await oauth.google.authorize_redirect(
        request,
        settings.google_redirect_uri,
        prompt="select_account",
    )


def get_tenant_provisioning_provider() -> TenantProvisioningProvider | None:
    """Return the configured TenantProvisioningProvider."""
    if settings.tenancy_mode == "database_per_tenant":
        return PostgresTenantProvisioningProvider()
    return None


@router.get("/google/callback")
async def google_callback(
    request: Request,
    db: Session = Depends(get_db),
):
    ensure_google_configured()

    try:
        # Exchange authorization code for Google tokens.
        token = await oauth.google.authorize_access_token(request)

        userinfo = token.get("userinfo")

        if not userinfo:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Unable to retrieve Google account information.",
            )

        # Verify Google identity and resolve the platform tenant only when
        # database-per-tenant mode is explicitly enabled.
        pending_invite_token = request.session.pop("pending_invite_token", None)
        request.session.clear()

        verified_email = userinfo.get("email")
        google_sub = userinfo.get("sub")
        email_verified = userinfo.get("email_verified")

        accepted_invitation = None
        if pending_invite_token:
            if not email_verified or not verified_email or not google_sub:
                raise HTTPException(
                    status_code=status.HTTP_403_FORBIDDEN,
                    detail="A verified Google email is required to accept an invitation.",
                )
            request.session["pending_invite_email"] = normalize_email(verified_email)
            request.session["pending_invite_sub"] = str(google_sub)

        if verified_email and settings.platform_admin_emails:
            allowed_admins = {
                normalize_email(e)
                for e in settings.platform_admin_emails.split(",")
                if e.strip()
            }
            if normalize_email(verified_email) in allowed_admins:
                request.session["platform_admin_email"] = normalize_email(verified_email)

        if settings.tenancy_mode == "database_per_tenant":
            platform_factory = get_platform_session_factory()
            with platform_factory() as platform_db:
                if pending_invite_token:
                    try:
                        inv = get_invitation_by_token(platform_db, pending_invite_token)
                        if inv is None:
                            raise InvitationError("Invitation not found or invalid.", status_code=404)
                        if effective_invitation_status(inv) != "pending":
                            raise InvitationError("This invitation is no longer valid.", status_code=400)
                        if normalize_email(verified_email) != normalize_email(inv.email):
                            raise InvitationError(
                                "Your Google account email does not match the invited email address.",
                                status_code=403,
                            )

                        provider = get_tenant_provisioning_provider()
                        if provider is None:
                            raise HTTPException(
                                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                                detail="Tenant provisioning provider is not configured.",
                            )

                        import re
                        slug_base = re.sub(r"[^a-z0-9]+", "-", inv.business_name.lower()).strip("-") or "tenant"
                        slug = f"{slug_base[:60]}-{inv.id[:8]}"
                        logger.info("Provisioning started: invitation_id=%s slug=%s", inv.id, slug)
                        ctx = TenantProvisioner(provider).provision(
                            platform_db,
                            ProvisioningRequest(
                                google_sub=str(google_sub),
                                email=normalize_email(verified_email),
                                tenant_slug=slug,
                                tenant_name=inv.business_name,
                                secret_ref=f"env:TENANT_DB_{inv.id[:8].upper()}",
                                display_name=userinfo.get("name") or inv.owner_name,
                            ),
                        )
                        accepted_invitation = accept_invitation_atomically(
                            platform_db,
                            raw_token=pending_invite_token,
                            verified_email=verified_email,
                            google_sub=str(google_sub),
                            tenant_id=ctx.tenant_id,
                        )
                        platform_db.commit()
                        logger.info("Provisioning completed: invitation_id=%s tenant_id=%s", accepted_invitation.id, ctx.tenant_id)
                    except InvitationError as exc:
                        platform_db.rollback()
                        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc
                    except HTTPException:
                        platform_db.rollback()
                        raise
                    except Exception as exc:
                        platform_db.rollback()
                        logger.exception("Tenant provisioning failed for invitation_id=%s", getattr(accepted_invitation, "id", "unknown"))
                        raise HTTPException(
                            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
                            detail="Tenant provisioning failed. Please try again.",
                        ) from exc

                platform_owner, _tenant_context = resolve_platform_authentication(platform_db, dict(userinfo))
                request.session["platform_owner_id"] = platform_owner.id
        else:
            if pending_invite_token and settings.platform_database_url:
                platform_factory = get_platform_session_factory()
                with platform_factory() as platform_db:
                    try:
                        accepted_invitation = accept_invitation_atomically(
                            platform_db,
                            raw_token=pending_invite_token,
                            verified_email=verified_email,
                            google_sub=str(google_sub),
                        )
                        platform_db.commit()
                    except InvitationError as exc:
                        platform_db.rollback()
                        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

            if accepted_invitation is not None:
                owner = db.query(Owner).filter(Owner.google_sub == str(google_sub)).first()
                if owner is None:
                    owner = Owner(
                        google_sub=str(google_sub),
                        email=normalize_email(verified_email),
                        display_name=userinfo.get("name") or accepted_invitation.owner_name,
                        picture_url=userinfo.get("picture"),
                    )
                    db.add(owner)
                    db.commit()
                    db.refresh(owner)
                request.session["owner_id"] = str(owner.id)
            else:
                owner = get_or_create_owner(db, dict(userinfo))
                request.session["owner_id"] = str(owner.id)

        # Redirect to frontend route that selects the correct
        # landing page for mobile or desktop.
        return RedirectResponse(
            url=f"{settings.frontend_url}/auth/redirect",
            status_code=status.HTTP_303_SEE_OTHER,
        )

    except HTTPException:
        db.rollback()
        raise

    except Exception:
        db.rollback()
        logger.exception("Google OAuth callback failed")

        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Google authentication failed. Check backend logs.",
        )

@router.get("/me")
def current_owner(
    owner: Owner = Depends(get_google_authenticated_owner),
):
    return {
        "id": str(owner.id),
        "email": owner.email,
        "display_name": owner.display_name,
        "picture_url": owner.picture_url,
    }


@router.post("/logout")
def logout(request: Request):
    request.session.clear()

    response = JSONResponse(
        content={"message": "Logged out successfully."},
        status_code=status.HTTP_200_OK,
    )

    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
    )

    return response


@router.post("/test-session", include_in_schema=False)
def create_e2e_test_session(request: Request, alias: str = "primary"):
    """Test-only session fixture; strictly disabled unless ENVIRONMENT=test."""
    import secrets as _secrets

    if settings.environment != "test" or not settings.e2e_test_secret:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Not found")

    provided = request.headers.get("X-E2E-Test-Secret", "")
    expected = settings.e2e_test_secret.get_secret_value()
    if not provided or not _secrets.compare_digest(provided, expected):
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Invalid test fixture secret")

    if alias == "primary":
        target_email = settings.e2e_test_owner_email
    elif alias == "secondary":
        target_email = settings.e2e_test_owner_b_email
    else:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Invalid test owner alias")

    if not target_email:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Configured test owner email is not set")

    platform_factory = get_platform_session_factory()
    with platform_factory() as platform_db:
        owner = (
            platform_db.query(PlatformOwnerIdentity)
            .filter(
                PlatformOwnerIdentity.email == normalize_email(target_email),
                PlatformOwnerIdentity.is_active.is_(True),
            )
            .first()
        )
        if owner is None:
            raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Configured test owner not found")
        request.session.clear()
        request.session["platform_owner_id"] = owner.id

    return {"authenticated": True}
