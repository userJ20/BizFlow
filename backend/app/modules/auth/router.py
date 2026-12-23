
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
)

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
async def login(request: Request):
    ensure_google_configured()

    return await oauth.google.authorize_redirect(
        request,
        settings.google_redirect_uri,
        prompt="select_account",
    )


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

        # Verify Google identity and retrieve authorized owner.
        owner = get_or_create_owner(db, dict(userinfo))

        # Store only the internal owner ID in the signed session.
        request.session.clear()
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
