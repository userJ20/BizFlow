
from uuid import UUID

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.owner import Owner


def get_current_owner(
    request: Request,
    db: Session = Depends(get_db),
) -> Owner:
    """
    Validate the logged-in owner's session and return the active owner.
    """

    owner_id = request.session.get("owner_id")

    if not owner_id:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication required.",
        )

    try:
        parsed_owner_id = UUID(str(owner_id))
    except (ValueError, TypeError, AttributeError):
        request.session.clear()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid session. Please log in again.",
        )

    owner = db.scalar(
        select(Owner).where(
            Owner.id == parsed_owner_id,
            Owner.is_active.is_(True),
        )
    )

    if owner is None:
        request.session.clear()
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Owner session is invalid or inactive.",
        )

    return owner
