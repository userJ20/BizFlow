from datetime import date, timedelta
from decimal import Decimal, ROUND_HALF_UP
import uuid
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query, status
from fastapi.responses import JSONResponse
from app.db.idempotency import get_idempotent_response, save_idempotent_response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.modules.auth.dependencies import get_current_owner
from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.customer import Customer
from app.models.owner import Owner
from app.models.supplier import Supplier
from app.modules.brokerage.models import BrokerageDeal
from app.modules.finance.models import Obligation


router = APIRouter(prefix="/api/brokerage", tags=["Brokerage"])

Q2 = Decimal("0.01")


def q2(val: Decimal) -> Decimal:
    return val.quantize(Q2, rounding=ROUND_HALF_UP)


class BrokerageDealIn(BaseModel):
    deal_date: date | None = None
    payment_terms_days: int | None = Field(default=0, ge=0)
    due_date: date | None = None

    buyer_name: str = Field(min_length=1, max_length=255)
    buyer_customer_id: uuid.UUID | None = None
    seller_name: str = Field(min_length=1, max_length=255)
    seller_supplier_id: uuid.UUID | None = None

    currency: Literal["INR", "USD"] = "INR"
    exchange_rate: Decimal | None = Field(default=None, gt=0)

    total_carats: Decimal = Field(default=Decimal("0"), ge=0)
    rate_per_carat: Decimal = Field(default=Decimal("0"), ge=0)

    discount_type: Literal["percent", "fixed"] = "percent"
    discount_value: Decimal = Field(default=Decimal("0"), ge=0)

    brokerage_percent: Decimal = Field(default=Decimal("1"), ge=0)
    brokerage_payer: Literal["seller", "buyer"] = "seller"

    status: Literal["under_negotiation", "confirmed", "cancelled"] = "confirmed"
    negotiation_notes: str | None = None

    is_collaboration: bool = False
    collaborator_name: str | None = Field(default=None, max_length=255)
    collaborator_contact: str | None = Field(default=None, max_length=255)
    collaborator_split_type: Literal["percent", "fixed"] | None = None
    collaborator_split_value: Decimal | None = Field(default=None, ge=0)
    collaboration_notes: str | None = None
    notes: str | None = None


def _compute_deal(body: BrokerageDealIn):
    if body.status == "confirmed":
        if body.total_carats <= 0 or body.rate_per_carat <= 0:
            raise HTTPException(400, "Total carats and rate per carat must be > 0 for confirmed deals")
        if body.brokerage_percent <= 0:
            raise HTTPException(400, "Brokerage percentage must be > 0 for confirmed deals")
    if body.currency == "USD" and (body.exchange_rate is None or body.exchange_rate <= 0):
        raise HTTPException(400, "Manual exchange_rate > 0 is required for USD deals")

    rate = body.exchange_rate if body.currency == "USD" else Decimal("1")
    gross = q2(body.total_carats * body.rate_per_carat)

    if body.discount_type == "percent":
        if body.discount_value > Decimal("100"):
            raise HTTPException(400, "Discount percentage cannot exceed 100%")
        discount_amt = q2(gross * body.discount_value / Decimal("100"))
    else:
        if body.discount_value > gross:
            raise HTTPException(400, "Fixed discount cannot exceed gross amount")
        discount_amt = q2(body.discount_value)

    final_amt = q2(gross - discount_amt)
    inr_final = final_amt if body.currency == "INR" else q2(final_amt * rate)

    brok_amt = q2(final_amt * body.brokerage_percent / Decimal("100"))
    if body.status == "confirmed" and brok_amt <= 0:
        raise HTTPException(400, "Brokerage amount must be positive")
    inr_brok = brok_amt if body.currency == "INR" else q2(brok_amt * rate)

    collab_share = None
    inr_collab_share = None
    primary_share = brok_amt
    inr_primary_share = inr_brok

    if body.is_collaboration:
        if not body.collaborator_name or not body.collaborator_name.strip():
            raise HTTPException(400, "Collaborator name is required for collaboration deals")
        if body.collaborator_split_type is None or body.collaborator_split_value is None:
            raise HTTPException(400, "Collaborator split type and value are required")

        if body.collaborator_split_type == "percent":
            if body.collaborator_split_value > Decimal("100"):
                raise HTTPException(400, "Collaborator split percentage cannot exceed 100%")
            collab_share = q2(brok_amt * body.collaborator_split_value / Decimal("100"))
        else:
            if body.collaborator_split_value > brok_amt:
                raise HTTPException(400, "Collaborator fixed share cannot exceed total brokerage")
            collab_share = q2(body.collaborator_split_value)

        primary_share = q2(brok_amt - collab_share)
        inr_collab_share = collab_share if body.currency == "INR" else q2(collab_share * rate)
        inr_primary_share = q2(inr_brok - inr_collab_share)

    return {
        "gross_amount": gross,
        "discount_amount": discount_amt,
        "final_amount": final_amt,
        "inr_final_amount": inr_final,
        "brokerage_amount": brok_amt,
        "inr_brokerage_amount": inr_brok,
        "collaborator_share": collab_share,
        "inr_collaborator_share": inr_collab_share,
        "primary_broker_share": primary_share,
        "inr_primary_broker_share": inr_primary_share,
    }


def _validate_parties(db: Session, owner_id: uuid.UUID, body: BrokerageDealIn):
    if body.buyer_customer_id is not None:
        cust = db.scalar(
            select(Customer).where(Customer.id == body.buyer_customer_id, Customer.owner_id == owner_id)
        )
        if not cust:
            raise HTTPException(404, "Selected buyer customer not found")
    if body.seller_supplier_id is not None:
        supp = db.scalar(
            select(Supplier).where(Supplier.id == body.seller_supplier_id, Supplier.owner_id == owner_id)
        )
        if not supp:
            raise HTTPException(404, "Selected seller supplier not found")


def _sync_obligation(
    db: Session,
    owner_id: uuid.UUID,
    existing_id: uuid.UUID | None,
    *,
    direction: str,
    source: str,
    party_name: str,
    customer_id: uuid.UUID | None,
    supplier_id: uuid.UUID | None,
    raised_on: date,
    due_date: date | None,
    inr_amount: Decimal,
    currency: str,
    exchange_rate: Decimal | None,
    foreign_amount: Decimal | None,
) -> Obligation:
    ob = None
    if existing_id is not None:
        ob = db.scalar(select(Obligation).where(Obligation.id == existing_id, Obligation.owner_id == owner_id))
    if ob is None:
        ob = Obligation(
            owner_id=owner_id,
            direction=direction,
            source=source,
            party_name=party_name,
            customer_id=customer_id,
            supplier_id=supplier_id,
            raised_on=raised_on,
            amount=inr_amount,
            original_due=due_date,
            due_date=due_date,
            currency=currency,
            exchange_rate=exchange_rate,
            foreign_amount=foreign_amount,
        )
        db.add(ob)
        db.flush()
    else:
        ob.direction = direction
        ob.source = source
        ob.party_name = party_name
        ob.customer_id = customer_id
        ob.supplier_id = supplier_id
        ob.raised_on = raised_on
        ob.amount = inr_amount
        ob.due_date = due_date
        ob.currency = currency
        ob.exchange_rate = exchange_rate
        ob.foreign_amount = foreign_amount
    return ob


def _serialize(deal: BrokerageDeal) -> dict:
    return {
        "id": str(deal.id),
        "deal_date": str(deal.deal_date),
        "due_date": str(deal.due_date) if deal.due_date else None,
        "payment_terms_days": deal.payment_terms_days,
        "buyer_name": deal.buyer_name,
        "buyer_customer_id": str(deal.buyer_customer_id) if deal.buyer_customer_id else None,
        "seller_name": deal.seller_name,
        "seller_supplier_id": str(deal.seller_supplier_id) if deal.seller_supplier_id else None,
        "currency": deal.currency,
        "exchange_rate": str(deal.exchange_rate) if deal.exchange_rate is not None else None,
        "total_carats": str(deal.total_carats),
        "rate_per_carat": str(deal.rate_per_carat),
        "gross_amount": str(deal.gross_amount),
        "discount_type": deal.discount_type,
        "discount_value": str(deal.discount_value),
        "discount_amount": str(deal.discount_amount),
        "final_amount": str(deal.final_amount),
        "inr_final_amount": str(deal.inr_final_amount),
        "brokerage_percent": str(deal.brokerage_percent),
        "brokerage_amount": str(deal.brokerage_amount),
        "inr_brokerage_amount": str(deal.inr_brokerage_amount),
        "brokerage_payer": deal.brokerage_payer,
        "is_collaboration": deal.is_collaboration,
        "collaborator_name": deal.collaborator_name,
        "collaborator_contact": deal.collaborator_contact,
        "collaborator_split_type": deal.collaborator_split_type,
        "collaborator_split_value": str(deal.collaborator_split_value) if deal.collaborator_split_value is not None else None,
        "collaborator_share": str(deal.collaborator_share) if deal.collaborator_share is not None else None,
        "inr_collaborator_share": str(deal.inr_collaborator_share) if deal.inr_collaborator_share is not None else None,
        "primary_broker_share": str(deal.primary_broker_share),
        "inr_primary_broker_share": str(deal.inr_primary_broker_share),
        "collaboration_notes": deal.collaboration_notes,
        "negotiation_notes": deal.negotiation_notes,
        "notes": deal.notes,
        "status": deal.status,
        "finance_obligation_id": str(deal.finance_obligation_id) if deal.finance_obligation_id else None,
        "collaborator_obligation_id": str(deal.collaborator_obligation_id) if deal.collaborator_obligation_id else None,
    }


@router.get("")
def list_brokerage_deals(
    deal_status: Literal["under_negotiation", "confirmed", "cancelled"] | None = Query(default=None, alias="status"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = select(BrokerageDeal).where(BrokerageDeal.owner_id == owner.id)
    if deal_status is not None:
        query = query.where(BrokerageDeal.status == deal_status)
    rows = db.scalars(
        query
        .order_by(BrokerageDeal.deal_date.desc())
    ).all()
    return [_serialize(r) for r in rows]


@router.get("/{deal_id}")
def get_brokerage_deal(deal_id: uuid.UUID, db: Session = Depends(get_db), owner: Owner = Depends(get_current_owner)):
    deal = db.scalar(select(BrokerageDeal).where(BrokerageDeal.id == deal_id, BrokerageDeal.owner_id == owner.id))
    if not deal:
        raise HTTPException(404, "Brokerage deal not found")
    return _serialize(deal)


@router.post("", status_code=status.HTTP_201_CREATED)
def create_brokerage_deal(
    body: BrokerageDealIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/brokerage",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])
    _validate_parties(db, owner.id, body)
    calc = _compute_deal(body)
    deal_date = body.deal_date or date.today()
    due_date = body.due_date
    if due_date is None and body.payment_terms_days is not None:
        due_date = deal_date + timedelta(days=body.payment_terms_days)

    payer_name = body.seller_name.strip() if body.brokerage_payer == "seller" else body.buyer_name.strip()
    payer_cust_id = body.buyer_customer_id if body.brokerage_payer == "buyer" else None
    payer_supp_id = body.seller_supplier_id if body.brokerage_payer == "seller" else None

    ob_id = None
    collab_ob_id = None
    if body.status == "confirmed" and calc["inr_brokerage_amount"] > 0:
        ob = _sync_obligation(
            db,
            owner.id,
            None,
            direction="receivable",
            source="brokerage",
            party_name=payer_name,
            customer_id=payer_cust_id,
            supplier_id=payer_supp_id,
            raised_on=deal_date,
            due_date=due_date,
            inr_amount=calc["inr_brokerage_amount"],
            currency=body.currency,
            exchange_rate=body.exchange_rate if body.currency == "USD" else None,
            foreign_amount=calc["brokerage_amount"] if body.currency == "USD" else None,
        )
        ob_id = ob.id

        if body.is_collaboration and calc["inr_collaborator_share"] and calc["inr_collaborator_share"] > 0:
            collab_ob = _sync_obligation(
                db,
                owner.id,
                None,
                direction="payable",
                source="brokerage_collaboration",
                party_name=body.collaborator_name.strip(),
                customer_id=None,
                supplier_id=None,
                raised_on=deal_date,
                due_date=due_date,
                inr_amount=calc["inr_collaborator_share"],
                currency=body.currency,
                exchange_rate=body.exchange_rate if body.currency == "USD" else None,
                foreign_amount=calc["collaborator_share"] if body.currency == "USD" else None,
            )
            collab_ob_id = collab_ob.id

    deal = BrokerageDeal(
        owner_id=owner.id,
        deal_date=deal_date,
        due_date=due_date,
        payment_terms_days=body.payment_terms_days,
        buyer_name=body.buyer_name.strip(),
        buyer_customer_id=body.buyer_customer_id,
        seller_name=body.seller_name.strip(),
        seller_supplier_id=body.seller_supplier_id,
        currency=body.currency,
        exchange_rate=body.exchange_rate if body.currency == "USD" else None,
        total_carats=body.total_carats,
        rate_per_carat=body.rate_per_carat,
        gross_amount=calc["gross_amount"],
        discount_type=body.discount_type,
        discount_value=body.discount_value,
        discount_amount=calc["discount_amount"],
        final_amount=calc["final_amount"],
        inr_final_amount=calc["inr_final_amount"],
        brokerage_percent=body.brokerage_percent,
        brokerage_amount=calc["brokerage_amount"],
        inr_brokerage_amount=calc["inr_brokerage_amount"],
        brokerage_payer=body.brokerage_payer,
        is_collaboration=body.is_collaboration,
        collaborator_name=body.collaborator_name.strip() if body.collaborator_name else None,
        collaborator_contact=body.collaborator_contact,
        collaborator_split_type=body.collaborator_split_type,
        collaborator_split_value=body.collaborator_split_value,
        collaborator_share=calc["collaborator_share"],
        inr_collaborator_share=calc["inr_collaborator_share"],
        primary_broker_share=calc["primary_broker_share"],
        inr_primary_broker_share=calc["inr_primary_broker_share"],
        collaboration_notes=body.collaboration_notes,
        negotiation_notes=body.negotiation_notes,
        notes=body.notes,
        status=body.status,
        finance_obligation_id=ob_id,
        collaborator_obligation_id=collab_ob_id,
    )
    db.add(deal)
    db.flush()
    result = _serialize(deal)
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/brokerage",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body=result,
    )
    db.commit()
    db.refresh(deal)
    return result


@router.put("/{deal_id}")
def update_brokerage_deal(
    deal_id: uuid.UUID,
    body: BrokerageDealIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    deal = db.scalar(
        select(BrokerageDeal).where(BrokerageDeal.id == deal_id, BrokerageDeal.owner_id == owner.id)
    )
    if not deal:
        raise HTTPException(404, "Brokerage deal not found")

    _validate_parties(db, owner.id, body)
    calc = _compute_deal(body)
    deal_date = body.deal_date or deal.deal_date
    due_date = body.due_date
    if due_date is None and body.payment_terms_days is not None:
        due_date = deal_date + timedelta(days=body.payment_terms_days)

    payer_name = body.seller_name.strip() if body.brokerage_payer == "seller" else body.buyer_name.strip()
    payer_cust_id = body.buyer_customer_id if body.brokerage_payer == "buyer" else None
    payer_supp_id = body.seller_supplier_id if body.brokerage_payer == "seller" else None

    if body.status == "confirmed" and calc["inr_brokerage_amount"] > 0:
        ob = _sync_obligation(
            db,
            owner.id,
            deal.finance_obligation_id,
            direction="receivable",
            source="brokerage",
            party_name=payer_name,
            customer_id=payer_cust_id,
            supplier_id=payer_supp_id,
            raised_on=deal_date,
            due_date=due_date,
            inr_amount=calc["inr_brokerage_amount"],
            currency=body.currency,
            exchange_rate=body.exchange_rate if body.currency == "USD" else None,
            foreign_amount=calc["brokerage_amount"] if body.currency == "USD" else None,
        )
        deal.finance_obligation_id = ob.id

        if body.is_collaboration and calc["inr_collaborator_share"] and calc["inr_collaborator_share"] > 0:
            collab_ob = _sync_obligation(
                db,
                owner.id,
                deal.collaborator_obligation_id,
                direction="payable",
                source="brokerage_collaboration",
                party_name=body.collaborator_name.strip(),
                customer_id=None,
                supplier_id=None,
                raised_on=deal_date,
                due_date=due_date,
                inr_amount=calc["inr_collaborator_share"],
                currency=body.currency,
                exchange_rate=body.exchange_rate if body.currency == "USD" else None,
                foreign_amount=calc["collaborator_share"] if body.currency == "USD" else None,
            )
            deal.collaborator_obligation_id = collab_ob.id

    deal.deal_date = deal_date
    deal.due_date = due_date
    deal.payment_terms_days = body.payment_terms_days
    deal.buyer_name = body.buyer_name.strip()
    deal.buyer_customer_id = body.buyer_customer_id
    deal.seller_name = body.seller_name.strip()
    deal.seller_supplier_id = body.seller_supplier_id
    deal.currency = body.currency
    deal.exchange_rate = body.exchange_rate if body.currency == "USD" else None
    deal.total_carats = body.total_carats
    deal.rate_per_carat = body.rate_per_carat
    deal.gross_amount = calc["gross_amount"]
    deal.discount_type = body.discount_type
    deal.discount_value = body.discount_value
    deal.discount_amount = calc["discount_amount"]
    deal.final_amount = calc["final_amount"]
    deal.inr_final_amount = calc["inr_final_amount"]
    deal.brokerage_percent = body.brokerage_percent
    deal.brokerage_amount = calc["brokerage_amount"]
    deal.inr_brokerage_amount = calc["inr_brokerage_amount"]
    deal.brokerage_payer = body.brokerage_payer
    deal.is_collaboration = body.is_collaboration
    deal.collaborator_name = body.collaborator_name.strip() if body.collaborator_name else None
    deal.collaborator_contact = body.collaborator_contact
    deal.collaborator_split_type = body.collaborator_split_type
    deal.collaborator_split_value = body.collaborator_split_value
    deal.collaborator_share = calc["collaborator_share"]
    deal.inr_collaborator_share = calc["inr_collaborator_share"]
    deal.primary_broker_share = calc["primary_broker_share"]
    deal.inr_primary_broker_share = calc["inr_primary_broker_share"]
    deal.collaboration_notes = body.collaboration_notes
    deal.negotiation_notes = body.negotiation_notes
    deal.notes = body.notes
    deal.status = body.status

    db.commit()
    db.refresh(deal)
    return _serialize(deal)
