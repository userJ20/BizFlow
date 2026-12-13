
import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from .models import Account, DueDateChange, Obligation, Payment


router = APIRouter(prefix="/api/finance", tags=["Finance"])

Direction = Literal["receivable", "payable"]
Amount = Field(gt=0, max_digits=14, decimal_places=2)


class Input(BaseModel):
    # Trim first, so "   " fails min_length instead of being saved blank.
    model_config = ConfigDict(str_strip_whitespace=True)


class AccountIn(Input):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["cash", "bank"]
    opening_balance: Decimal = Field(Decimal(0), max_digits=14, decimal_places=2)


class ObligationIn(Input):
    direction: Direction
    source: str = Field(min_length=1, max_length=30)
    party_name: str = Field(min_length=1, max_length=255)
    amount: Decimal = Amount
    due_date: date | None = None


class PaymentIn(Input):
    id: uuid.UUID
    account_id: uuid.UUID
    amount: Decimal = Amount
    paid_on: date
    method: str = Field(min_length=1, max_length=30)
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)
    new_due_date: date | None = None


class BrokerageIn(Input):
    buyer: str = Field(min_length=1, max_length=255)
    seller: str = Field(min_length=1, max_length=255)
    deal_value: Decimal = Amount
    percent: Decimal | None = Field(None, gt=0, le=100)
    fixed: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    payer: Literal["buyer", "seller"]
    deal_date: date
    terms_days: int = Field(0, ge=0, le=3650)


def paid(db: Session, oid: uuid.UUID, owner_id: uuid.UUID) -> Decimal:
    return db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.obligation_id == oid,
            Payment.owner_id == owner_id,
        )
    )


def reminder(due: date | None, today: date):
    if due is None:
        return None

    days = (due - today).days

    if days < 0:
        return "overdue"

    return f"due_in_{days}" if days in (10, 7, 3, 1, 0) else None


def view(db: Session, obligation: Obligation, owner_id: uuid.UUID):
    done = paid(db, obligation.id, owner_id)
    left = obligation.amount - done

    payment_status = (
        "paid" if left <= 0
        else "partial" if done
        else "pending"
    )

    return dict(
        id=obligation.id,
        direction=obligation.direction,
        source=obligation.source,
        party_name=obligation.party_name,
        amount=obligation.amount,
        paid=done,
        outstanding=left,
        status=payment_status,
        original_due=obligation.original_due,
        due_date=obligation.due_date,
        reminder=(
            reminder(obligation.due_date, date.today())
            if left > 0
            else None
        ),
    )


def create_obligation(
    db: Session,
    body: ObligationIn,
    owner: Owner,
):
    row = Obligation(
        owner_id=owner.id,
        direction=body.direction,
        source=body.source,
        party_name=body.party_name.strip(),
        amount=body.amount,
        original_due=body.due_date,
        due_date=body.due_date,
    )

    db.add(row)
    db.commit()
    db.refresh(row)

    return view(db, row, owner.id)


@router.post("/accounts", status_code=status.HTTP_201_CREATED)
def add_account(
    body: AccountIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    row = Account(
        owner_id=owner.id,
        name=body.name.strip(),
        kind=body.kind,
        opening_balance=body.opening_balance,
    )

    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this name already exists")
    db.refresh(row)

    return {"id": row.id}


@router.post("/obligations", status_code=status.HTTP_201_CREATED)
def add_obligation(
    body: ObligationIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return create_obligation(db, body, owner)


@router.get("/obligations")
def obligations(
    direction: Direction | None = None,
    source: str | None = None,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Obligation)
        .where(Obligation.owner_id == owner.id)
        .order_by(Obligation.due_date)
    )

    if direction:
        query = query.where(Obligation.direction == direction)

    if source:
        query = query.where(Obligation.source == source)

    return [
        view(db, obligation, owner.id)
        for obligation in db.scalars(query)
    ]


@router.post("/obligations/{oid}/payments")
def pay(
    oid: uuid.UUID,
    body: PaymentIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    obligation = db.scalar(
        select(Obligation)
        .where(
            Obligation.id == oid,
            Obligation.owner_id == owner.id,
        )
        .with_for_update()
    )

    if obligation is None:
        raise HTTPException(404, "Obligation not found")

    # Check the globally unique client-generated payment ID.
    old_payment = db.get(Payment, body.id)

    if old_payment is not None:
        if (
            old_payment.owner_id != owner.id
            or old_payment.obligation_id != oid
            or old_payment.amount != body.amount
            or old_payment.account_id != body.account_id
        ):
            raise HTTPException(409, "Payment ID already used")

        return view(db, obligation, owner.id)

    account = db.scalar(
        select(Account).where(
            Account.id == body.account_id,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    outstanding = obligation.amount - paid(
        db, obligation.id, owner.id
    )

    if body.amount > outstanding:
        raise HTTPException(422, "Exceeds outstanding amount")

    payment = Payment(
        id=body.id,
        owner_id=owner.id,
        obligation_id=oid,
        account_id=body.account_id,
        amount=body.amount,
        paid_on=body.paid_on,
        method=body.method,
        reference=body.reference,
        notes=body.notes,
    )

    db.add(payment)

    if body.new_due_date:
        db.add(
            DueDateChange(
                obligation_id=oid,
                old_date=obligation.due_date,
                new_date=body.new_due_date,
            )
        )
        obligation.due_date = body.new_due_date

    db.commit()
    db.refresh(obligation)

    return view(db, obligation, owner.id)


@router.get("/accounts/{aid}/book")
def book(
    aid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Cash Book or Bank Book, depending on the account kind."""

    account = db.scalar(
        select(Account).where(
            Account.id == aid,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    balance = account.opening_balance
    rows = []

    query = (
        select(Payment, Obligation)
        .join(
            Obligation,
            Obligation.id == Payment.obligation_id,
        )
        .where(
            Payment.account_id == aid,
            Payment.owner_id == owner.id,
            Obligation.owner_id == owner.id,
        )
        .order_by(Payment.paid_on)
    )

    for payment, obligation in db.execute(query):
        signed = (
            payment.amount
            if obligation.direction == "receivable"
            else -payment.amount
        )

        balance += signed

        rows.append(
            dict(
                date=payment.paid_on,
                party=obligation.party_name,
                source=obligation.source,
                amount=signed,
                balance=balance,
                reference=payment.reference,
            )
        )

    return dict(
        account=account.name,
        opening=account.opening_balance,
        closing=balance,
        entries=rows,
    )


@router.post("/brokerage", status_code=status.HTTP_201_CREATED)
def brokerage(
    body: BrokerageIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    if (body.percent is None) == (body.fixed is None):
        raise HTTPException(422, "Give either percent or fixed")

    fee = (
        body.fixed
        if body.fixed is not None
        else (
            body.deal_value * body.percent / 100
        ).quantize(Decimal("0.01"))
    )

    if fee <= 0:
        raise HTTPException(422, "Brokerage amount rounds to zero")

    due = body.deal_date + timedelta(days=body.terms_days)

    obligation_body = ObligationIn(
        direction="receivable",
        source="brokerage",
        party_name=getattr(body, body.payer),
        amount=fee,
        due_date=due,
    )

    return create_obligation(db, obligation_body, owner)


@router.get("/accounts")
def accounts(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = select(Account).where(
        Account.owner_id == owner.id
    )

    return [
        dict(id=account.id, name=account.name, kind=account.kind)
        for account in db.scalars(query)
    ]


@router.get("/payments")
def history(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Payment, Obligation)
        .join(
            Obligation,
            Obligation.id == Payment.obligation_id,
        )
        .where(
            Payment.owner_id == owner.id,
            Obligation.owner_id == owner.id,
        )
        .order_by(Payment.paid_on.desc())
    )

    return [
        dict(
            id=payment.id,
            paid_on=payment.paid_on,
            party_name=obligation.party_name,
            direction=obligation.direction,
            amount=payment.amount,
            method=payment.method,
            reference=payment.reference,
        )
        for payment, obligation in db.execute(query)
    ]
