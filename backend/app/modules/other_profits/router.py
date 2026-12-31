import uuid
from decimal import Decimal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from app.db.idempotency import get_idempotent_response, save_idempotent_response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.other_profits.models import Investment, InvestmentEntry

router = APIRouter(prefix="/api/other-profits", tags=["Other Profits"])


class InvestmentIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    category: str = Field(min_length=1, max_length=100)
    principal: Decimal = Field(ge=0, max_digits=14, decimal_places=2)
    date: str = Field(min_length=1, max_length=20)
    payment_method: str = "Bank Transfer"
    notes: str = ""


class EntryIn(BaseModel):
    date: str = Field(min_length=1, max_length=20)
    due_date: str | None = Field(default=None, max_length=20)
    entry_type: str = Field(min_length=1, max_length=60)
    amount: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    payment_method: str = "Bank Transfer"
    notes: str = ""


def investment_view(db: Session, inv: Investment, owner_id: uuid.UUID) -> dict:
    entries = db.scalars(
        select(InvestmentEntry).where(
            InvestmentEntry.investment_id == inv.id,
            InvestmentEntry.owner_id == owner_id,
        )
    ).all()
    principal_returned = sum(
        (e.amount for e in entries if e.entry_type == "Principal Returned"), Decimal("0.00")
    )
    total_profit = sum(
        (e.amount for e in entries if e.entry_type != "Principal Returned"), Decimal("0.00")
    )
    return {
        "id": inv.id,
        "name": inv.name,
        "category": inv.category,
        "principal": inv.principal,
        "principal_returned": principal_returned,
        "active_principal": inv.principal - principal_returned,
        "total_profit": total_profit,
        "date": inv.date,
        "payment_method": inv.payment_method,
        "notes": inv.notes,
        "entries": entries,
    }


@router.get("/investments")
def list_investments(db: Session = Depends(get_db), owner: Owner = Depends(get_current_owner)):
    rows = db.scalars(select(Investment).where(Investment.owner_id == owner.id)).all()
    return [investment_view(db, r, owner.id) for r in rows]


@router.post("/investments", status_code=status.HTTP_201_CREATED)
def create_investment(
    body: InvestmentIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/other-profits/investments",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    row = Investment(
        owner_id=owner.id,
        name=body.name.strip(),
        category=body.category.strip(),
        principal=body.principal,
        date=body.date,
        payment_method=body.payment_method,
        notes=body.notes.strip(),
    )
    db.add(row)
    db.flush()
    result = investment_view(db, row, owner.id)
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/other-profits/investments",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body=result,
    )
    db.commit()
    db.refresh(row)
    return result


@router.post("/investments/{inv_id}/entries", status_code=status.HTTP_201_CREATED)
def add_entry(
    inv_id: uuid.UUID,
    body: EntryIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    inv = db.scalar(
        select(Investment).where(Investment.id == inv_id, Investment.owner_id == owner.id)
    )
    if inv is None:
        raise HTTPException(404, "Investment not found")
    entry = InvestmentEntry(
        owner_id=owner.id,
        investment_id=inv.id,
        date=body.date,
        due_date=body.due_date,
        entry_type=body.entry_type,
        amount=body.amount,
        payment_method=body.payment_method,
        notes=body.notes.strip(),
    )
    db.add(entry)
    db.commit()
    db.refresh(inv)
    return investment_view(db, inv, owner.id)
