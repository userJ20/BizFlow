
from typing import Any

from authlib.integrations.starlette_client import OAuth
from fastapi import HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models.owner import Owner
from app.platform.models import PlatformOwnerIdentity
from app.platform.resolution import TenantContext, resolve_tenant_for_google_sub


# Google OAuth client
oauth = OAuth()

oauth.register(
    name="google",
    client_id=settings.google_client_id,
    client_secret=(
        settings.google_client_secret.get_secret_value()
        if settings.google_client_secret
        else None
    ),
    server_metadata_url=(
        "https://accounts.google.com/.well-known/openid-configuration"
    ),
    client_kwargs={
        "scope": "openid email profile",
    },
)


def ensure_google_configured() -> None:
    """Ensure Google OAuth credentials are configured."""
    if not settings.google_client_id or not settings.google_client_secret:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Google authentication is not configured.",
        )
    if settings.tenancy_mode != "database_per_tenant" and (not settings.owner_email or not settings.owner_email.strip()):
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The authorized owner email is not configured.",
        )


def validate_google_userinfo(userinfo: dict[str, Any]) -> tuple[str, str, bool]:
    """Validate the stable Google subject and verified-email claim."""
    google_sub = userinfo.get("sub")
    email = userinfo.get("email")
    email_verified = userinfo.get("email_verified", False)
    if not google_sub or not email:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Google did not return a valid identity.")
    if email_verified is not True:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Your Google email must be verified.")
    return str(google_sub), str(email).strip().lower(), True


def resolve_platform_authentication(db: Session, userinfo: dict[str, Any]) -> tuple[PlatformOwnerIdentity, TenantContext]:
    """Resolve a pre-provisioned platform owner and active tenant."""
    google_sub, normalized_email, _ = validate_google_userinfo(userinfo)
    identity = db.scalar(select(PlatformOwnerIdentity).where(PlatformOwnerIdentity.google_sub == google_sub))
    if identity is None or identity.email != normalized_email:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="This Google account is not assigned to a BizFlow tenant.")
    context = resolve_tenant_for_google_sub(db, google_sub)
    return identity, context


def get_or_create_owner(
    db: Session,
    userinfo: dict[str, Any],
) -> Owner:
    """Validate Google's identity and retrieve the authorized BizFlow owner."""

    google_sub, normalized_email, _ = validate_google_userinfo(userinfo)
    authorized_email = (settings.owner_email or "").strip().lower()

    if not authorized_email:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="The authorized owner email is not configured.",
        )

    if normalized_email != authorized_email:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="This Google account is not authorized for BizFlow.",
        )

    owner = db.scalar(
        select(Owner).where(
            (Owner.google_sub == google_sub)
            | (Owner.email == normalized_email)
        )
    )

    if owner:
        # Do not silently link a different Google identity to an existing owner.
        if owner.google_sub != google_sub:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Google identity does not match the registered owner.",
            )

        if not owner.is_active:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="This BizFlow owner account is inactive.",
            )

        owner.email_verified = True
        owner.email = normalized_email
        owner.display_name = userinfo.get("name")
        owner.picture_url = userinfo.get("picture")

        db.commit()
        db.refresh(owner)
        return owner

    owner = Owner(
        google_sub=google_sub,
        email=normalized_email,
        email_verified=True,
        display_name=userinfo.get("name"),
        picture_url=userinfo.get("picture"),
        is_active=True,
    )

    db.add(owner)
    db.commit()
    db.refresh(owner)

    return owner
