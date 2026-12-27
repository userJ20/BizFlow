import uuid
from datetime import date
from decimal import Decimal, ROUND_HALF_UP

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.trading.models import StockBatch, StockSale


router = APIRouter(prefix="/api/trading", tags=["Trading"])

Carats = Field(gt=0, max_digits=12, decimal_places=3)


class StockBatchIn(BaseModel):
    id: uuid.UUID | None = None
    batch_no: str = Field(min_length=1, max_length=100)
    supplier: str = Field(min_length=1, max_length=255)
    original_carats: Decimal = Carats
    purchase_rate: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    desired_additional_profit_per_carat: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)


class StockBatchUpdate(BaseModel):
    purchase_rate: Decimal | None = Field(
        default=None, ge=0, max_digits=14, decimal_places=2
    )
    desired_additional_profit_per_carat: Decimal | None = Field(
        default=None, ge=0, max_digits=14, decimal_places=2
    )


class StockSaleIn(BaseModel):
    id: uuid.UUID | None = None
    customer: str = Field(min_length=1, max_length=255)
    carats: Decimal = Carats
    selling_rate: Decimal | None = Field(default=None, ge=0, max_digits=14, decimal_places=2)
    date: str | None = Field(default=None, max_length=20)


class ReconcileIn(BaseModel):
    physical_carats: Decimal = Field(ge=0, max_digits=12, decimal_places=3)


def money(value: Decimal) -> Decimal:
    return value.quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


def get_batch_sales(db: Session, batch_id: uuid.UUID, owner_id: uuid.UUID):
    return db.scalars(
        select(StockSale)
        .where(
            StockSale.batch_id == batch_id,
            StockSale.owner_id == owner_id,
        )
        .order_by(StockSale.date, StockSale.id)
    ).all()


def sold_carats(db: Session, batch_id: uuid.UUID, owner_id: uuid.UUID) -> Decimal:
    return sum(
        (sale.carats for sale in get_batch_sales(db, batch_id, owner_id)),
        Decimal("0"),
    )


def batch_view(db: Session, batch: StockBatch, owner_id: uuid.UUID):
    sales = get_batch_sales(db, batch.id, owner_id)
    sold = sum((sale.carats for sale in sales), Decimal("0"))
    unsold = batch.original_carats - sold
    physical = batch.physical_remaining

    available = physical if physical is not None else unsold
    weight_loss = unsold - physical if physical is not None else None
    if physical is None:
        discrepancy_status = "not_reconciled"
    elif weight_loss > 0:
        discrepancy_status = "weight_loss"
    elif weight_loss < 0:
        discrepancy_status = "physical_excess"
    else:
        discrepancy_status = "balanced"

    original_remaining_cost = None
    cumulative_profit = None
    adjusted_remaining_cost = None
    revised_cost_price = None
    suggested_selling_rate = None
    profit_calculation_complete = False

    if batch.purchase_rate is not None:
        original_remaining_cost = money(unsold * batch.purchase_rate)
        rates_complete = all(sale.selling_rate is not None for sale in sales)
        if rates_complete:
            cumulative_profit = money(
                sum(
                    (
                        sale.carats * (sale.selling_rate - batch.purchase_rate)
                        for sale in sales
                    ),
                    Decimal("0"),
                )
            )
            adjusted_remaining_cost = money(
                original_remaining_cost - cumulative_profit
            )
            profit_calculation_complete = True
            if unsold > 0:
                revised_cost_price = money(adjusted_remaining_cost / unsold)
                if batch.desired_additional_profit_per_carat is not None:
                    suggested_selling_rate = money(
                        revised_cost_price
                        + batch.desired_additional_profit_per_carat
                    )

    return {
        "id": batch.id,
        "batch_no": batch.batch_no,
        "supplier": batch.supplier,
        "original_carats": batch.original_carats,
        "purchase_rate": batch.purchase_rate,
        "desired_additional_profit_per_carat": batch.desired_additional_profit_per_carat,
        "sold_carats": sold,
        "remaining_carats": unsold,
        "available_carats": available,
        "physical_remaining": physical,
        "weight_loss": weight_loss,
        "discrepancy_status": discrepancy_status,
        "original_remaining_cost": original_remaining_cost,
        "cumulative_profit": cumulative_profit,
        "adjusted_remaining_cost": adjusted_remaining_cost,
        "revised_cost_price_per_carat": revised_cost_price,
        "suggested_selling_rate": suggested_selling_rate,
        "profit_calculation_complete": profit_calculation_complete,
        "sales": [
            {
                "id": sale.id,
                "customer": sale.customer,
                "carats": sale.carats,
                "selling_rate": sale.selling_rate,
                "sale_profit": (
                    money(sale.carats * (sale.selling_rate - batch.purchase_rate))
                    if sale.selling_rate is not None and batch.purchase_rate is not None
                    else None
                ),
                "date": sale.date,
            }
            for sale in sales
        ],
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
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    batch_id = body.id or uuid.uuid4()
    existing = db.get(StockBatch, batch_id)
    if existing is not None:
        if (
            existing.owner_id != owner.id
            or existing.batch_no != body.batch_no.strip()
            or existing.supplier != body.supplier.strip()
            or existing.original_carats != body.original_carats
            or existing.purchase_rate != body.purchase_rate
            or existing.desired_additional_profit_per_carat
            != body.desired_additional_profit_per_carat
        ):
            raise HTTPException(409, "Batch ID already used")
        return batch_view(db, existing, owner.id)

    batch_no = body.batch_no.strip()
    supplier = body.supplier.strip()
    if not batch_no or not supplier:
        raise HTTPException(422, "Batch number and supplier are required")

    batch = StockBatch(
        id=batch_id,
        owner_id=owner.id,
        batch_no=batch_no,
        supplier=supplier,
        original_carats=body.original_carats,
        purchase_rate=body.purchase_rate,
        desired_additional_profit_per_carat=body.desired_additional_profit_per_carat,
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
        .where(
            StockBatch.id == batch_id,
            StockBatch.owner_id == owner.id,
        )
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
                .where(
                    StockSale.batch_id == batch.id,
                    StockSale.owner_id == owner.id,
                )
                .limit(1)
            )

            if existing_sale_id is not None:
                raise HTTPException(
                    409,
                    "Purchase rate cannot be changed after the first sale",
                )

        batch.purchase_rate = new_purchase_rate

    if "desired_additional_profit_per_carat" in updates:
        batch.desired_additional_profit_per_carat = updates[
            "desired_additional_profit_per_carat"
        ]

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

    if not body.customer.strip():
        raise HTTPException(422, "Customer is required")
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

    sales = get_batch_sales(db, batch.id, owner.id)
    sold = sum((sale.carats for sale in sales), Decimal("0"))
    unsold = batch.original_carats - sold
    available = batch.physical_remaining if batch.physical_remaining is not None else unsold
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

    db.commit()
    db.refresh(batch)
    return {
        **batch_view(db, batch, owner.id),
        "reconciliation_weight_loss": discrepancy,
    }
