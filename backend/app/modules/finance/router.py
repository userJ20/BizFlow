import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from app.db.session import SessionLocal
from .models import Account, DueDateChange, Obligation, Payment

router = APIRouter(prefix="/api/finance", tags=["finance"])
Direction = Literal["receivable", "payable"]
Amount = Field(gt=0, max_digits=14, decimal_places=2)

def get_db():
    with SessionLocal() as db:
        yield db

class AccountIn(BaseModel):
    name: str = Field(min_length=1)
    kind: Literal["cash", "bank"]
    opening_balance: Decimal = Decimal(0)

class ObligationIn(BaseModel):
    direction: Direction
    source: str
    party_name: str = Field(min_length=1)
    amount: Decimal = Amount
    due_date: date | None = None

class PaymentIn(BaseModel):
    id: uuid.UUID
    account_id: uuid.UUID
    amount: Decimal = Amount
    paid_on: date
    method: str
    reference: str = ""
    notes: str = ""
    new_due_date: date | None = None

class BrokerageIn(BaseModel):
    buyer: str
    seller: str
    deal_value: Decimal = Amount
    percent: Decimal | None = Field(None, gt=0, le=100)
    fixed: Decimal | None = Field(None, gt=0)
    payer: Literal["buyer", "seller"]
    deal_date: date
    terms_days: int = Field(0, ge=0)

def paid(db, oid):
    return db.scalar(select(func.coalesce(func.sum(Payment.amount), 0)).where(Payment.obligation_id == oid))

def reminder(due, today):
    if due is None: return None
    days = (due - today).days
    if days < 0: return "overdue"
    return f"due_in_{days}" if days in (10, 7, 3, 1, 0) else None

def view(db, o):
    done = paid(db, o.id)
    left = o.amount - done
    status = "paid" if left <= 0 else "partial" if done else "pending"
    return dict(id=o.id, direction=o.direction, source=o.source, party_name=o.party_name,
                amount=o.amount, paid=done, outstanding=left, status=status,
                original_due=o.original_due, due_date=o.due_date,
                reminder=reminder(o.due_date, date.today()) if left > 0 else None)

@router.post("/accounts", status_code=201)
def add_account(body: AccountIn, db: Session = Depends(get_db)):
    row = Account(**body.model_dump()); db.add(row); db.commit()
    return {"id": row.id}

@router.post("/obligations", status_code=201)
def add_obligation(body: ObligationIn, db: Session = Depends(get_db)):
    row = Obligation(**body.model_dump(), original_due=body.due_date); db.add(row); db.commit()
    return view(db, row)

@router.get("/obligations")
def obligations(direction: Direction | None = None, source: str | None = None, db: Session = Depends(get_db)):
    q = select(Obligation).order_by(Obligation.due_date)
    if direction: q = q.where(Obligation.direction == direction)
    if source: q = q.where(Obligation.source == source)
    return [view(db, o) for o in db.scalars(q)]

@router.post("/obligations/{oid}/payments")
def pay(oid: uuid.UUID, body: PaymentIn, db: Session = Depends(get_db)):
    o = db.get(Obligation, oid, with_for_update=True)  # serialises settlements
    if not o: raise HTTPException(404, "Obligation not found")
    old = db.get(Payment, body.id)
    if old:
        if old.obligation_id != oid or old.amount != body.amount:
            raise HTTPException(409, "Payment ID already used")
        return view(db, o)
    if not db.get(Account, body.account_id): raise HTTPException(404, "Account not found")
    if body.amount > o.amount - paid(db, oid): raise HTTPException(422, "Exceeds outstanding amount")
    db.add(Payment(obligation_id=oid, **body.model_dump(exclude={"new_due_date"})))
    if body.new_due_date:
        db.add(DueDateChange(obligation_id=oid, old_date=o.due_date, new_date=body.new_due_date))
        o.due_date = body.new_due_date
    db.commit()
    return view(db, o)

@router.get("/accounts/{aid}/book")
def book(aid: uuid.UUID, db: Session = Depends(get_db)):
    """Cash Book or Bank Book, depending on the account kind."""
    a = db.get(Account, aid)
    if not a: raise HTTPException(404, "Account not found")
    balance, rows = a.opening_balance, []
    q = select(Payment, Obligation).join(Obligation).where(Payment.account_id == aid).order_by(Payment.paid_on)
    for p, o in db.execute(q):
        signed = p.amount if o.direction == "receivable" else -p.amount
        balance += signed
        rows.append(dict(date=p.paid_on, party=o.party_name, source=o.source, amount=signed, balance=balance, reference=p.reference))
    return dict(account=a.name, opening=a.opening_balance, closing=balance, entries=rows)

@router.post("/brokerage", status_code=201)
def brokerage(body: BrokerageIn, db: Session = Depends(get_db)):
    if (body.percent is None) == (body.fixed is None):
        raise HTTPException(422, "Give either percent or fixed")
    fee = body.fixed or (body.deal_value * body.percent / 100).quantize(Decimal("0.01"))
    due = body.deal_date + timedelta(days=body.terms_days)
    return add_obligation(ObligationIn(direction="receivable", source="brokerage",
        party_name=getattr(body, body.payer), amount=fee, due_date=due), db)

@router.get("/accounts")
def accounts(db: Session = Depends(get_db)):
    return [dict(id=a.id, name=a.name, kind=a.kind) for a in db.scalars(select(Account))]

@router.get("/payments")
def history(db: Session = Depends(get_db)):
    q = select(Payment, Obligation).join(Obligation).order_by(Payment.paid_on.desc())
    return [dict(id=p.id, paid_on=p.paid_on, party_name=o.party_name, direction=o.direction,
                 amount=p.amount, method=p.method, reference=p.reference) for p, o in db.execute(q)]
