import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from app.db.idempotency import get_idempotent_response, save_idempotent_response
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.finance.models import Obligation
from app.modules.trading.models import (
    DirectTradingDeal,
    DirectTradingPurchase,
    DirectTradingSale,
    StockBatch,
    StockSale,
)

router = APIRouter(prefix="/api/trading", tags=["Trading"])

Carats = Field(gt=0, max_digits=12, decimal_places=3)


class StockBatchIn(BaseModel):
    id: uuid.UUID | None = None
    batch_no: str = Field(min_length=1, max_length=100)
    supplier: str = Field(min_length=1, max_length=255)
    supplier_id: uuid.UUID | None = None
    original_carats: Decimal = Carats
    purchase_rate: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    desired_additional_profit_per_carat: Decimal | None = Field(
        default=None, ge=0, max_digits=14, decimal_places=2
    )
    stone_category: Literal["certified", "uncertified"] | None = None
    entry_mode: Literal["detailed", "bulk"] | None = None
    currency: Literal["INR", "USD"] = "INR"
    exchange_rate: Decimal | None = Field(default=None, gt=0)
    foreign_amount: Decimal | None = Field(default=None, gt=0)
    deal_date: date | None = None
    due_date: date | None = None
    payment_terms_days: int | None = Field(default=None, ge=0)
    stone_items_json: str | None = None


class StockBatchUpdate(BaseModel):
    purchase_rate: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    desired_additional_profit_per_carat: Decimal | None = Field(
        default=None, ge=0, max_digits=14, decimal_places=2
    )


class StockSaleIn(BaseModel):
    id: uuid.UUID | None = None
    customer: str = Field(min_length=1, max_length=255)
    carats: Decimal = Carats
    selling_rate: Decimal | None = Field(default=None, gt=0, max_digits=14, decimal_places=2)
    date: str | None = Field(default=None, max_length=20)


class ReconcileIn(BaseModel):
    physical_carats: Decimal = Field(ge=0, max_digits=12, decimal_places=3)


class DirectDealIn(BaseModel):
    deal_ref: str = Field(min_length=1, max_length=100)
    supplier: str = Field(min_length=1, max_length=255)
    customer: str = Field(min_length=1, max_length=255)
    quality: str = ""
    sieve: str = ""
    notes: str = ""


class DirectLegIn(BaseModel):
    pieces: int = Field(gt=0)
    carats: Decimal = Carats
    rate: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    date: date
    terms: str = ""
    due_date: date | None = None
    status: str = "Pending"
    currency: Literal["INR", "USD"] = "INR"
    exchange_rate: Decimal | None = Field(default=None, gt=0)
    supplier_id: uuid.UUID | None = None
    customer_id: uuid.UUID | None = None
    has_broker: bool = False
    broker_name: str | None = Field(default=None, max_length=255)
    broker_percent: Decimal | None = Field(default=Decimal("1"), gt=0)
    broker_payer: str | None = Field(default=None, max_length=20)
    broker_notes: str | None = None


def money(value: Decimal | None) -> Decimal | None:
    if value is None:
        return None
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def get_batch_sales(db: Session, batch_id: uuid.UUID, owner_id: uuid.UUID) -> list[StockSale]:
    return list(
        db.scalars(
            select(StockSale)
            .where(StockSale.batch_id == batch_id, StockSale.owner_id == owner_id)
            .order_by(StockSale.date, StockSale.id)
        ).all()
    )


def sold_carats(db: Session, batch_id: uuid.UUID, owner_id: uuid.UUID) -> Decimal:
    return sum((sale.carats for sale in get_batch_sales(db, batch_id, owner_id)), Decimal("0"))


def batch_view(db: Session, batch: StockBatch, owner_id: uuid.UUID) -> dict:
    sales = get_batch_sales(db, batch.id, owner_id)
    sold = sum((sale.carats for sale in sales), Decimal("0"))
    unsold = batch.original_carats - sold
    physical = batch.physical_remaining

    if physical is None:
        available = unsold
        weight_loss = None
        weight_loss_pct = None
        discrepancy_status = "not_reconciled"
    else:
        available = min(physical, unsold)
        weight_loss = unsold - physical
        weight_loss_pct = (
            money((weight_loss / batch.original_carats) * Decimal("100"))
            if batch.original_carats > 0
            else Decimal("0.00")
        )
        discrepancy_status = (
            "weight_loss" if weight_loss > 0
            else "physical_excess" if weight_loss < 0
            else "balanced"
        )

    purchase_rate = batch.purchase_rate
    desired_profit = batch.desired_additional_profit_per_carat
    profit_complete = purchase_rate is not None and all(s.selling_rate is not None for s in sales)

    sale_views = []
    for sale in sales:
        sale_profit = (
            money(sale.carats * (sale.selling_rate - purchase_rate))
            if purchase_rate is not None and sale.selling_rate is not None
            else None
        )
        sale_views.append({
            "id": sale.id,
            "customer": sale.customer,
            "carats": sale.carats,
            "selling_rate": sale.selling_rate,
            "sale_profit": sale_profit,
            "date": sale.date,
        })

    original_remaining_cost = None
    cumulative_profit = None
    adjusted_remaining_cost = None
    revised_cost_price = None
    suggested_selling_rate = None

    if purchase_rate is not None:
        original_remaining_cost = money(unsold * purchase_rate)
        if profit_complete:
            cumulative_profit = money(
                sum(
                    (sale.carats * (sale.selling_rate - purchase_rate) for sale in sales),
                    Decimal("0"),
                )
            )
            adjusted_remaining_cost = money(original_remaining_cost - cumulative_profit)
            if unsold > 0:
                revised_cost_price = money(adjusted_remaining_cost / unsold)
                if desired_profit is not None:
                    suggested_selling_rate = money(revised_cost_price + desired_profit)

    return {
        "id": batch.id,
        "batch_no": batch.batch_no,
        "supplier": batch.supplier,
        "supplier_id": batch.supplier_id,
        "original_carats": batch.original_carats,
        "stone_category": batch.stone_category,
        "entry_mode": batch.entry_mode,
        "currency": batch.currency,
        "exchange_rate": batch.exchange_rate,
        "foreign_amount": batch.foreign_amount,
        "deal_date": batch.deal_date,
        "due_date": batch.due_date,
        "payment_terms_days": batch.payment_terms_days,
        "stone_items_json": batch.stone_items_json,
        "purchase_rate": purchase_rate,
        "desired_additional_profit_per_carat": desired_profit,
        "sold_carats": sold,
        "remaining_carats": unsold,
        "available_carats": available,
        "physical_remaining": physical,
        "weight_loss": weight_loss,
        "weight_loss_percentage": weight_loss_pct,
        "discrepancy_status": discrepancy_status,
        "original_remaining_cost": original_remaining_cost,
        "cumulative_profit": cumulative_profit,
        "adjusted_remaining_cost": adjusted_remaining_cost,
        "revised_cost_price_per_carat": revised_cost_price,
        "suggested_selling_rate": suggested_selling_rate,
        "profit_calculation_complete": profit_complete,
        "sales": sale_views,
    }


@router.get("/batches")
def list_batches(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    batches = db.scalars(
        select(StockBatch)
        .where(StockBatch.owner_id == owner.id)
        .order_by(StockBatch.batch_no)
    ).all()
    return [batch_view(db, batch, owner.id) for batch in batches]


@router.post("/batches", status_code=status.HTTP_201_CREATED)
def create_batch(
    body: StockBatchIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/trading/batches",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])
    batch_id = body.id or uuid.uuid4()
    batch_no = body.batch_no.strip()
    supplier = body.supplier.strip()
    if not batch_no or not supplier:
        raise HTTPException(422, "Batch number and supplier are required")

    existing = db.get(StockBatch, batch_id)
    if existing is not None:
        if (
            existing.owner_id != owner.id
            or existing.batch_no != batch_no
            or existing.supplier != supplier
            or existing.original_carats != body.original_carats
            or existing.purchase_rate != body.purchase_rate
            or existing.desired_additional_profit_per_carat != body.desired_additional_profit_per_carat
        ):
            raise HTTPException(409, "Batch ID already used")
        return batch_view(db, existing, owner.id)

    batch = StockBatch(
        id=batch_id,
        owner_id=owner.id,
        batch_no=batch_no,
        supplier=supplier,
        supplier_id=body.supplier_id,
        original_carats=body.original_carats,
        purchase_rate=body.purchase_rate,
        desired_additional_profit_per_carat=body.desired_additional_profit_per_carat,
        stone_category=body.stone_category,
        entry_mode=body.entry_mode,
        currency=body.currency,
        exchange_rate=body.exchange_rate if body.currency == "USD" else None,
        foreign_amount=body.foreign_amount if body.currency == "USD" else None,
        deal_date=body.deal_date,
        due_date=body.due_date,
        payment_terms_days=body.payment_terms_days,
        stone_items_json=body.stone_items_json,
    )
    db.add(batch)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Batch number or ID already exists")
    db.refresh(batch)
    return batch_view(db, batch, owner.id)


@router.patch("/batches/{batch_id}")
def update_batch(
    batch_id: uuid.UUID,
    body: StockBatchUpdate,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    batch = db.scalar(
        select(StockBatch)
        .where(StockBatch.id == batch_id, StockBatch.owner_id == owner.id)
        .with_for_update()
    )
    if batch is None:
        raise HTTPException(404, "Stock batch not found")

    updates = body.model_dump(exclude_unset=True)
    if not updates:
        raise HTTPException(422, "No batch changes provided")

    if "purchase_rate" in updates:
        new_purchase_rate = updates["purchase_rate"]
        if new_purchase_rate != batch.purchase_rate:
            existing_sale_id = db.scalar(
                select(StockSale.id)
                .where(StockSale.batch_id == batch.id, StockSale.owner_id == owner.id)
                .limit(1)
            )
            if existing_sale_id is not None:
                raise HTTPException(409, "Purchase rate cannot be changed after the first sale")
        batch.purchase_rate = new_purchase_rate

    if "desired_additional_profit_per_carat" in updates:
        batch.desired_additional_profit_per_carat = updates["desired_additional_profit_per_carat"]

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Batch update could not be saved")
    db.refresh(batch)
    return batch_view(db, batch, owner.id)


@router.post("/batches/{batch_id}/sales", status_code=status.HTTP_201_CREATED)
def add_stock_sale(
    batch_id: uuid.UUID,
    body: StockSaleIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path=f"/api/trading/batches/{batch_id}/sales",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])
    batch = db.scalar(
        select(StockBatch)
        .where(StockBatch.id == batch_id, StockBatch.owner_id == owner.id)
        .with_for_update()
    )
    if batch is None:
        raise HTTPException(404, "Stock batch not found")
    if batch.purchase_rate is not None and body.selling_rate is None:
        raise HTTPException(422, "Selling rate is required for this batch")

    sale_id = body.id or uuid.uuid4()
    sale_date = body.date or date.today().strftime("%d/%m/%Y")
    existing = db.get(StockSale, sale_id)
    if existing is not None:
        if (
            existing.owner_id != owner.id
            or existing.batch_id != batch_id
            or existing.customer != body.customer.strip()
            or existing.carats != body.carats
            or existing.selling_rate != body.selling_rate
            or existing.date != sale_date
        ):
            raise HTTPException(409, "Sale ID already used")
        return batch_view(db, batch, owner.id)

    sold = sold_carats(db, batch.id, owner.id)
    unsold = batch.original_carats - sold
    available = min(batch.physical_remaining, unsold) if batch.physical_remaining is not None else unsold
    if body.carats > available:
        raise HTTPException(422, "Sale exceeds available carats")

    sale = StockSale(
        id=sale_id,
        owner_id=owner.id,
        batch_id=batch.id,
        customer=body.customer.strip(),
        carats=body.carats,
        selling_rate=body.selling_rate,
        date=sale_date,
    )
    db.add(sale)
    if batch.physical_remaining is not None:
        batch.physical_remaining -= body.carats

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Sale could not be saved")
    db.refresh(batch)
    return batch_view(db, batch, owner.id)


@router.post("/batches/{batch_id}/reconcile")
def reconcile_stock(
    batch_id: uuid.UUID,
    body: ReconcileIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    batch = db.scalar(
        select(StockBatch)
        .where(StockBatch.id == batch_id, StockBatch.owner_id == owner.id)
        .with_for_update()
    )
    if batch is None:
        raise HTTPException(404, "Stock batch not found")

    sold = sold_carats(db, batch.id, owner.id)
    unsold = batch.original_carats - sold
    batch.physical_remaining = body.physical_carats
    discrepancy = unsold - body.physical_carats
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Stock reconciliation could not be saved")
    db.refresh(batch)
    return {
        **batch_view(db, batch, owner.id),
        "reconciliation_weight_loss": discrepancy,
    }


def direct_deal_view(db: Session, deal: DirectTradingDeal, owner_id: uuid.UUID) -> dict:
    purchase = db.scalar(
        select(DirectTradingPurchase).where(
            DirectTradingPurchase.deal_id == deal.id,
            DirectTradingPurchase.owner_id == owner_id,
        )
    )
    sale = db.scalar(
        select(DirectTradingSale).where(
            DirectTradingSale.deal_id == deal.id,
            DirectTradingSale.owner_id == owner_id,
        )
    )
    return {
        "id": deal.id,
        "deal_ref": deal.deal_ref,
        "supplier": deal.supplier,
        "customer": deal.customer,
        "quality": deal.quality,
        "sieve": deal.sieve,
        "notes": deal.notes,
        "purchase": purchase,
        "sale": sale,
        "supplier": deal.supplier,
        "customer": deal.customer,
    }


@router.get("/direct-deals")
def list_direct_deals(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    deals = db.scalars(
        select(DirectTradingDeal)
        .where(DirectTradingDeal.owner_id == owner.id)
        .order_by(DirectTradingDeal.deal_ref)
    ).all()
    return [direct_deal_view(db, deal, owner.id) for deal in deals]


@router.post("/direct-deals", status_code=status.HTTP_201_CREATED)
def create_direct_deal(
    body: DirectDealIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/trading/direct-deals",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])
    deal = DirectTradingDeal(
        owner_id=owner.id,
        deal_ref=body.deal_ref.strip(),
        supplier=body.supplier.strip(),
        customer=body.customer.strip(),
        quality=body.quality.strip(),
        sieve=body.sieve.strip(),
        notes=body.notes.strip(),
    )
    db.add(deal)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Deal reference already exists")
    db.refresh(deal)
    return direct_deal_view(db, deal, owner.id)


def _sync_direct_broker(
    db: Session,
    owner_id: uuid.UUID,
    leg: DirectTradingPurchase | DirectTradingSale,
    body: DirectLegIn,
):
    if body.currency == "USD" and (body.exchange_rate is None or body.exchange_rate <= 0):
        raise HTTPException(400, "Manual exchange_rate > 0 is required for USD")

    base_amt = money(body.carats * body.rate) or Decimal("0")
    rate = body.exchange_rate if body.currency == "USD" else Decimal("1")
    inr_amt = base_amt if body.currency == "INR" else money(base_amt * rate)
    leg.foreign_amount = base_amt if body.currency == "USD" else None

    if not body.has_broker:
        leg.broker_amount = None
        return

    if not body.broker_name or not body.broker_name.strip():
        raise HTTPException(400, "Broker name is required when a broker is involved")

    pct = body.broker_percent if body.broker_percent is not None else Decimal("1")
    brok_inr = money(inr_amt * pct / Decimal("100"))
    brok_foreign = money(base_amt * pct / Decimal("100")) if body.currency == "USD" else None
    leg.broker_amount = brok_inr

    ob = None
    if leg.broker_obligation_id is not None:
        ob = db.scalar(
            select(Obligation).where(
                Obligation.id == leg.broker_obligation_id,
                Obligation.owner_id == owner_id,
            )
        )
    if ob is None:
        ob = Obligation(
            owner_id=owner_id,
            direction="payable",
            source="trading_brokerage",
            party_name=body.broker_name.strip(),
            raised_on=body.date,
            amount=brok_inr,
            original_due=body.due_date,
            due_date=body.due_date,
            currency=body.currency,
            exchange_rate=body.exchange_rate if body.currency == "USD" else None,
            foreign_amount=brok_foreign,
        )
        db.add(ob)
        db.flush()
        leg.broker_obligation_id = ob.id
    else:
        ob.party_name = body.broker_name.strip()
        ob.raised_on = body.date
        ob.amount = brok_inr
        ob.due_date = body.due_date
        ob.currency = body.currency
        ob.exchange_rate = body.exchange_rate if body.currency == "USD" else None
        ob.foreign_amount = brok_foreign


@router.post("/direct-deals/{deal_id}/purchase")
def save_direct_purchase(
    deal_id: uuid.UUID,
    body: DirectLegIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    deal = db.scalar(
        select(DirectTradingDeal).where(
            DirectTradingDeal.id == deal_id,
            DirectTradingDeal.owner_id == owner.id,
        )
    )
    if deal is None:
        raise HTTPException(404, "Direct deal not found")

    data = body.model_dump(exclude={"customer_id"})
    existing = db.scalar(
        select(DirectTradingPurchase).where(
            DirectTradingPurchase.deal_id == deal_id,
            DirectTradingPurchase.owner_id == owner.id,
        )
    )
    if existing:
        for key, value in data.items():
            setattr(existing, key, value)
        leg = existing
    else:
        leg = DirectTradingPurchase(
            owner_id=owner.id,
            deal_id=deal.id,
            **data,
        )
        db.add(leg)
    _sync_direct_broker(db, owner.id, leg, body)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Direct purchase could not be saved")
    db.refresh(deal)
    return direct_deal_view(db, deal, owner.id)


@router.post("/direct-deals/{deal_id}/sale")
def save_direct_sale(
    deal_id: uuid.UUID,
    body: DirectLegIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    deal = db.scalar(
        select(DirectTradingDeal).where(
            DirectTradingDeal.id == deal_id,
            DirectTradingDeal.owner_id == owner.id,
        )
    )
    if deal is None:
        raise HTTPException(404, "Direct deal not found")

    data = body.model_dump(exclude={"supplier_id"})
    existing = db.scalar(
        select(DirectTradingSale).where(
            DirectTradingSale.deal_id == deal_id,
            DirectTradingSale.owner_id == owner.id,
        )
    )
    if existing:
        for key, value in data.items():
            setattr(existing, key, value)
        leg = existing
    else:
        leg = DirectTradingSale(
            owner_id=owner.id,
            deal_id=deal.id,
            **data,
        )
        db.add(leg)
    _sync_direct_broker(db, owner.id, leg, body)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Direct sale could not be saved")
    db.refresh(deal)
    return direct_deal_view(db, deal, owner.id)
