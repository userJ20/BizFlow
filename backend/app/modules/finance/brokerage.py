"""Brokerage deals.

A deal records the diamond transaction you brokered. Brokerage owed to you is held as
one or two independent legs (the buyer's and/or the seller's). Each leg is an ordinary
Obligation, so partial receipts, due-date history, reminders, Cash/Bank Book entries and
party ledgers all work exactly as they do for any other receivable.

Settlement routes (who hands the money over):
    buyer leg : customer_to_owner      the customer pays you directly
                customer_to_supplier   the customer pays it with the deal money to the supplier,
                                       who passes it on to you
    seller leg: supplier_to_owner      the supplier pays you directly
                supplier_to_customer   the supplier pays it via the customer, who passes it on
"""
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.customer import Customer
from app.models.owner import Owner
from app.models.supplier import Supplier
from app.modules.auth.dependencies import get_current_owner
from .models import FinanceBrokerageDeal, Obligation, Payment
from .router import ZERO, Input, amount_field, paid_totals, view

router = APIRouter(prefix="/api/finance/brokerage", tags=["Brokerage"])

Route = Literal["customer_to_owner", "customer_to_supplier", "supplier_to_owner", "supplier_to_customer"]
ROUTES = {
    "buyer": ("customer_to_owner", "customer_to_supplier"),
    "seller": ("supplier_to_owner", "supplier_to_customer"),
}
MAX_FEE = Decimal(10) ** 12


class LegIn(Input):
    payer: Literal["buyer", "seller"]
    route: Route | None = None  # defaults to the payer paying you directly
    percent: Decimal | None = Field(None, gt=0, le=100)
    fixed: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    terms_days: int = Field(0, ge=0, le=3650)
    due_date: date | None = None  # overrides terms_days

    @model_validator(mode="after")
    def check(self):
        if (self.percent is None) == (self.fixed is None):
            raise ValueError("Give either percent or fixed for each brokerage leg")
        if self.route is not None and self.route not in ROUTES[self.payer]:
            raise ValueError(f"A {self.payer}-paid leg cannot use the route {self.route}")
        return self


class DealIn(Input):
    id: uuid.UUID | None = None  # client-supplied: a retry or re-import can never create a second deal
    reference: str = Field("", max_length=50)
    deal_date: date
    buyer: str = Field(min_length=1, max_length=255)
    seller: str = Field(min_length=1, max_length=255)
    buyer_customer_id: uuid.UUID | None = None
    seller_supplier_id: uuid.UUID | None = None
    quality: str = Field("", max_length=100)
    sieve: str = Field("", max_length=100)
    pieces: int | None = Field(None, ge=0, le=10**9)
    carats: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=3)
    rate: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    deal_value: Decimal = amount_field()
    notes: str = Field("", max_length=500)
    legs: list[LegIn] = Field(min_length=1, max_length=2)

    @model_validator(mode="after")
    def check(self):
        if len({leg.payer for leg in self.legs}) != len(self.legs):
            raise ValueError("Each side (buyer, seller) can have only one brokerage leg")
        return self


class CancelIn(Input):
    reason: str = Field(min_length=1, max_length=255)


class LegacyBrokerageIn(Input):
    """The original single-fee request, kept so older screens keep working."""

    buyer: str = Field(min_length=1, max_length=255)
    seller: str = Field(min_length=1, max_length=255)
    deal_value: Decimal = amount_field()
    percent: Decimal | None = Field(None, gt=0, le=100)
    fixed: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    payer: Literal["buyer", "seller"]
    deal_date: date
    terms_days: int = Field(0, ge=0, le=3650)

    @model_validator(mode="after")
    def check(self):
        if (self.percent is None) == (self.fixed is None):
            raise ValueError("Give either percent or fixed")
        return self


# ---------------------------------------------------------------- helpers


def fee_for(leg: LegIn, deal_value: Decimal) -> Decimal:
    fee = leg.fixed if leg.fixed is not None else (deal_value * leg.percent / 100).quantize(Decimal("0.01"))
    if fee <= 0:
        raise HTTPException(422, "Brokerage amount rounds to zero")
    if fee >= MAX_FEE:
        raise HTTPException(422, "Brokerage amount is too large")
    return fee


def owned_deal(db: Session, did: uuid.UUID, owner_id: uuid.UUID, lock: bool = False) -> FinanceBrokerageDeal:
    query = select(FinanceBrokerageDeal).where(FinanceBrokerageDeal.id == did, FinanceBrokerageDeal.owner_id == owner_id)
    deal = db.scalar(query.with_for_update() if lock else query)
    if deal is None:
        raise HTTPException(404, "Deal not found")
    return deal


def deal_view(deal: FinanceBrokerageDeal, legs: list[Obligation], done: dict, today: date) -> dict:
    views = [view(leg, done.get(leg.id), today) for leg in sorted(legs, key=lambda x: x.leg or "")]
    live = [v for v in views if not v["cancelled"]]
    earned = sum((v["amount"] for v in live), ZERO)
    received = sum((v["paid"] for v in live), ZERO)
    return dict(
        id=deal.id, reference=deal.reference, deal_date=deal.deal_date,
        buyer=deal.buyer_name, seller=deal.seller_name,
        buyer_customer_id=deal.buyer_customer_id, seller_supplier_id=deal.seller_supplier_id,
        quality=deal.quality, sieve=deal.sieve, pieces=deal.pieces, carats=deal.carats, rate=deal.rate,
        deal_value=deal.deal_value, notes=deal.notes, status=deal.status,
        cancel_reason=deal.cancel_reason,
        legs=views,
        earned=earned, received=received, outstanding=earned - received,
        overdue=sum((v["outstanding"] for v in live if v["due_date"] and v["due_date"] < today), ZERO),
    )


def deal_detail(db: Session, deal: FinanceBrokerageDeal, owner_id: uuid.UUID) -> dict:
    legs = db.scalars(select(Obligation).where(
        Obligation.deal_id == deal.id, Obligation.owner_id == owner_id)).all()
    return deal_view(deal, list(legs), paid_totals(db, owner_id), date.today())


def next_reference(db: Session, owner_id: uuid.UUID) -> str:
    used = set(db.scalars(select(FinanceBrokerageDeal.reference).where(FinanceBrokerageDeal.owner_id == owner_id)))
    n = len(used) + 1
    while f"BRK-{n:04d}" in used:
        n += 1
    return f"BRK-{n:04d}"


def make_deal(db: Session, body: DealIn, owner: Owner) -> FinanceBrokerageDeal:
    if body.id is not None:
        old = db.get(FinanceBrokerageDeal, body.id)
        if old is not None:
            # A repeat of the same request returns the saved deal; anything else is a clash.
            if old.owner_id != owner.id or old.deal_value != body.deal_value:
                raise HTTPException(409, "Deal ID already used")
            return old

    customer = supplier = None
    if body.buyer_customer_id:
        customer = db.scalar(select(Customer).where(
            Customer.id == body.buyer_customer_id, Customer.owner_id == owner.id))
        if customer is None:
            raise HTTPException(404, "Customer not found")
    if body.seller_supplier_id:
        supplier = db.scalar(select(Supplier).where(
            Supplier.id == body.seller_supplier_id, Supplier.owner_id == owner.id))
        if supplier is None:
            raise HTTPException(404, "Supplier not found")

    reference = body.reference or next_reference(db, owner.id)
    if db.scalar(select(FinanceBrokerageDeal.id).where(
            FinanceBrokerageDeal.owner_id == owner.id, FinanceBrokerageDeal.reference == reference)):
        raise HTTPException(409, f"Reference {reference} is already used")

    deal = FinanceBrokerageDeal(
        id=body.id or uuid.uuid4(), owner_id=owner.id, reference=reference, deal_date=body.deal_date,
        buyer_name=customer.name if customer else body.buyer,
        seller_name=supplier.name if supplier else body.seller,
        buyer_customer_id=body.buyer_customer_id, seller_supplier_id=body.seller_supplier_id,
        quality=body.quality, sieve=body.sieve, pieces=body.pieces, carats=body.carats, rate=body.rate,
        deal_value=body.deal_value, notes=body.notes,
    )
    db.add(deal)
    db.flush()

    for leg in body.legs:
        buyer_side = leg.payer == "buyer"
        due = leg.due_date or body.deal_date + timedelta(days=leg.terms_days)
        db.add(Obligation(
            owner_id=owner.id, direction="receivable", source="brokerage",
            party_name=deal.buyer_name if buyer_side else deal.seller_name,
            customer_id=body.buyer_customer_id if buyer_side else None,
            supplier_id=None if buyer_side else body.seller_supplier_id,
            raised_on=body.deal_date, amount=fee_for(leg, body.deal_value),
            original_due=due, due_date=due,
            deal_id=deal.id, leg=leg.payer, route=leg.route or ROUTES[leg.payer][0],
        ))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Could not save the deal (duplicate reference or ID)")
    db.refresh(deal)
    return deal


# --------------------------------------------------------------- endpoints


@router.post("/deals", status_code=status.HTTP_201_CREATED)
def add_deal(
    body: DealIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return deal_detail(db, make_deal(db, body, owner), owner.id)


@router.get("/deals")
def deals(
    state: Literal["active", "cancelled", "all"] = "active",
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = select(FinanceBrokerageDeal).where(FinanceBrokerageDeal.owner_id == owner.id)
    if state != "all":
        query = query.where(FinanceBrokerageDeal.status == state)
    rows = db.scalars(query.order_by(FinanceBrokerageDeal.deal_date.desc(), FinanceBrokerageDeal.reference.desc())).all()

    by_deal: dict[uuid.UUID, list[Obligation]] = {}
    for leg in db.scalars(select(Obligation).where(
            Obligation.owner_id == owner.id, Obligation.deal_id.is_not(None))):
        by_deal.setdefault(leg.deal_id, []).append(leg)

    done, today = paid_totals(db, owner.id), date.today()
    return [deal_view(d, by_deal.get(d.id, []), done, today) for d in rows]


@router.get("/deals/{did}")
def deal(
    did: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return deal_detail(db, owned_deal(db, did, owner.id), owner.id)


@router.post("/deals/{did}/cancel")
def cancel_deal(
    did: uuid.UUID,
    body: CancelIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Cancel a deal entered by mistake. Not allowed once any brokerage has been received:
    after that, use 'Adjust amount' on a leg to waive what is no longer due."""
    deal_row = owned_deal(db, did, owner.id, lock=True)
    if deal_row.status == "cancelled":
        raise HTTPException(409, "This deal is already cancelled")

    legs = db.scalars(select(Obligation).where(
        Obligation.deal_id == did, Obligation.owner_id == owner.id).with_for_update()).all()
    paid = db.scalar(select(func.count(Payment.id)).where(
        Payment.owner_id == owner.id, Payment.obligation_id.in_([leg.id for leg in legs])))
    if paid:
        raise HTTPException(409, "Brokerage has already been received on this deal. Adjust the amount instead of cancelling")

    now = datetime.now()
    deal_row.status, deal_row.cancelled_at, deal_row.cancel_reason = "cancelled", now, body.reason
    for leg in legs:
        leg.cancelled_at = now
    db.commit()
    db.refresh(deal_row)
    return deal_detail(db, deal_row, owner.id)


@router.post("", status_code=status.HTTP_201_CREATED)
def add_single_fee(
    body: LegacyBrokerageIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Original one-fee request. Now creates a proper deal with a single leg and returns that leg."""
    created = make_deal(db, DealIn(
        deal_date=body.deal_date, buyer=body.buyer, seller=body.seller, deal_value=body.deal_value,
        legs=[LegIn(payer=body.payer, percent=body.percent, fixed=body.fixed, terms_days=body.terms_days)],
    ), owner)
    leg = db.scalar(select(Obligation).where(Obligation.deal_id == created.id))
    return view(leg, ZERO)


@router.get("/report")
def report(
    date_from: date | None = Query(None, alias="from"),
    date_to: date | None = Query(None, alias="to"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Earned / received / due brokerage.

    earned, received_to_date, outstanding, overdue: for deals dated inside the period.
    received_in_period: money actually received inside the period, whichever deal it was for.
    Items that predate deals (single fees from the older screen) are listed as 'standalone'.
    """
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "The start date is after the end date")

    today, done = date.today(), paid_totals(db, owner.id)
    legs = db.scalars(select(Obligation).where(
        Obligation.owner_id == owner.id, Obligation.source == "brokerage",
        Obligation.direction == "receivable", Obligation.cancelled_at.is_(None),
    )).all()
    deals_by_id = {d.id: d for d in db.scalars(select(FinanceBrokerageDeal).where(FinanceBrokerageDeal.owner_id == owner.id))}

    def inside(day: date) -> bool:
        return (date_from is None or day >= date_from) and (date_to is None or day <= date_to)

    rows: dict[object, dict] = {}
    by_route: dict[str, dict] = {}
    totals = dict(earned=ZERO, received_to_date=ZERO, outstanding=ZERO, overdue=ZERO)

    for leg in legs:
        if not inside(leg.raised_on):
            continue
        paid_amount, left = done.get(leg.id, ZERO), leg.amount - done.get(leg.id, ZERO)
        late = left if left > 0 and leg.due_date and leg.due_date < today else ZERO
        key = leg.deal_id or leg.id
        parent = deals_by_id.get(leg.deal_id)
        row = rows.setdefault(key, dict(
            deal_id=leg.deal_id, kind="deal" if parent else "standalone",
            reference=parent.reference if parent else "â€”", deal_date=leg.raised_on,
            buyer=parent.buyer_name if parent else leg.party_name,
            seller=parent.seller_name if parent else "",
            deal_value=parent.deal_value if parent else None,
            earned=ZERO, received=ZERO, outstanding=ZERO, overdue=ZERO))
        route = by_route.setdefault(leg.route or "standalone", dict(
            route=leg.route or "standalone", earned=ZERO, received=ZERO, outstanding=ZERO))
        for target in (row, route):
            target["earned"] += leg.amount
            target["received"] += paid_amount
            target["outstanding"] += max(left, ZERO)
        row["overdue"] += late
        totals["earned"] += leg.amount
        totals["received_to_date"] += paid_amount
        totals["outstanding"] += max(left, ZERO)
        totals["overdue"] += late

    leg_ids = [leg.id for leg in legs]
    pay_query = select(func.coalesce(func.sum(Payment.amount), 0)).where(
        Payment.owner_id == owner.id, Payment.obligation_id.in_(leg_ids)) if leg_ids else None
    if pay_query is not None:
        if date_from:
            pay_query = pay_query.where(Payment.paid_on >= date_from)
        if date_to:
            pay_query = pay_query.where(Payment.paid_on <= date_to)
    received_in_period = db.scalar(pay_query) if pay_query is not None else ZERO

    return dict(
        date_from=date_from, date_to=date_to, as_of=today,
        **totals, received_in_period=Decimal(received_in_period or 0),
        by_route=sorted(by_route.values(), key=lambda r: r["route"]),
        deals=sorted(rows.values(), key=lambda r: (r["deal_date"], r["reference"]), reverse=True),
    )

