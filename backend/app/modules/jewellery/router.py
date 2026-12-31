import uuid
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from app.db.idempotency import get_idempotent_response, save_idempotent_response
from pydantic import BaseModel, Field, model_validator
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from app.platform.compat import get_compatible_db

# Compatibility name retained for the existing route signatures.
get_db = get_compatible_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.jewellery.models import (
    GoldQuality,
    JewelleryProduct,
    JewelleryPurchase,
    JewellerySale,
    JewelleryProductMaterial,
)

router = APIRouter(prefix="/api/jewellery", tags=["Jewellery"])

ZERO = Decimal("0.00")
CENT = Decimal("0.01")


class PurchaseIn(BaseModel):
    purchase_type: Literal["Diamond", "Gold", "Labour"]
    date: str = Field(min_length=1, max_length=20)
    due_date: str | None = Field(default=None, max_length=20)
    supplier: str = Field(min_length=1, max_length=255)
    pieces: int | None = Field(default=None, gt=0)
    quantity: Decimal = Field(gt=0, max_digits=12, decimal_places=3)
    quality: str = ""
    rate: Decimal = Field(gt=0, max_digits=14, decimal_places=2)


class MaterialUsageIn(BaseModel):
    purchase_id: uuid.UUID
    quantity_used: Decimal = Field(gt=0, max_digits=12, decimal_places=3)


class ProductIn(BaseModel):
    name: str = Field(min_length=1, max_length=255)
    description: str = ""
    date: str = Field(min_length=1, max_length=20)

    costing_mode: Literal["manual", "automatic"] = "manual"

    diamond_cost: Decimal = Field(default=ZERO, ge=0, max_digits=14, decimal_places=2)
    gold_cost: Decimal = Field(default=ZERO, ge=0, max_digits=14, decimal_places=2)
    labour_cost: Decimal = Field(default=ZERO, ge=0, max_digits=14, decimal_places=2)
    additional_charges: Decimal = Field(default=ZERO, ge=0, max_digits=14, decimal_places=2)

    materials: list[MaterialUsageIn] = Field(default_factory=list)

    @model_validator(mode="after")
    def validate_costing_mode(self):
        if self.costing_mode == "automatic" and not self.materials:
            raise ValueError("Automatic costing requires at least one material purchase.")
        if self.costing_mode == "manual" and self.materials:
            raise ValueError("Manual costing cannot include automatic material selections.")
        purchase_ids = [item.purchase_id for item in self.materials]
        if len(purchase_ids) != len(set(purchase_ids)):
            raise ValueError("A purchase can only be selected once per product.")
        return self


class SaleIn(BaseModel):
    product_id: uuid.UUID
    customer: str = Field(min_length=1, max_length=255)
    selling_price: Decimal = Field(gt=0, max_digits=14, decimal_places=2)
    sale_date: str = Field(min_length=1, max_length=20)
    due_date: str | None = Field(default=None, max_length=20)
    payment_status: str = "Pending"


@router.get("/purchases")
def list_purchases(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return db.scalars(
        select(JewelleryPurchase)
        .where(JewelleryPurchase.owner_id == owner.id)
        .order_by(JewelleryPurchase.date.desc())
    ).all()


@router.post("/purchases", status_code=status.HTTP_201_CREATED)
def create_purchase(
    body: PurchaseIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/jewellery/purchases",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    total = (body.quantity * body.rate).quantize(CENT)

    row = JewelleryPurchase(
        owner_id=owner.id,
        purchase_type=body.purchase_type,
        date=body.date,
        due_date=body.due_date,
        supplier=body.supplier.strip(),
        pieces=body.pieces,
        quantity=body.quantity,
        quality=body.quality.strip(),
        rate=body.rate,
        total=total,
    )

    db.add(row)
    db.flush()
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/jewellery/purchases",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body={"id": str(row.id), "total": str(row.total)},
    )
    db.commit()
    db.refresh(row)
    return row


@router.get("/products")
def list_products(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return db.scalars(
        select(JewelleryProduct)
        .where(JewelleryProduct.owner_id == owner.id)
        .order_by(JewelleryProduct.date.desc())
    ).all()


@router.post("/products", status_code=status.HTTP_201_CREATED)
def create_product(
    body: ProductIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    try:
        diamond_cost = body.diamond_cost
        gold_cost = body.gold_cost
        labour_cost = body.labour_cost
        material_rows = []

        if body.costing_mode == "automatic":
            diamond_cost = ZERO
            gold_cost = ZERO
            labour_cost = ZERO

            for item in body.materials:
                purchase = db.scalar(
                    select(JewelleryPurchase)
                    .where(
                        JewelleryPurchase.id == item.purchase_id,
                        JewelleryPurchase.owner_id == owner.id,
                    )
                    .with_for_update()
                )

                if purchase is None:
                    raise HTTPException(404, "Selected material purchase not found.")

                already_used = db.scalar(
                    select(func.coalesce(func.sum(
                        JewelleryProductMaterial.quantity_used
                    ), 0)).where(
                        JewelleryProductMaterial.purchase_id == purchase.id,
                        JewelleryProductMaterial.owner_id == owner.id,
                    )
                )

                remaining = purchase.quantity - Decimal(str(already_used or 0))

                if item.quantity_used > remaining:
                    raise HTTPException(
                        422,
                        f"Insufficient remaining quantity for {purchase.purchase_type} "
                        f"purchase from {purchase.supplier}. Available: {remaining}.",
                    )

                calculated_cost = (
                    item.quantity_used * purchase.rate
                ).quantize(CENT)

                material_rows.append(
                    JewelleryProductMaterial(
                        owner_id=owner.id,
                        purchase_id=purchase.id,
                        material_type=purchase.purchase_type,
                        quantity_used=item.quantity_used,
                        rate_snapshot=purchase.rate,
                        calculated_cost=calculated_cost,
                    )
                )

                if purchase.purchase_type == "Diamond":
                    diamond_cost += calculated_cost
                elif purchase.purchase_type == "Gold":
                    gold_cost += calculated_cost
                elif purchase.purchase_type == "Labour":
                    labour_cost += calculated_cost

        diamond_cost = diamond_cost.quantize(CENT)
        gold_cost = gold_cost.quantize(CENT)
        labour_cost = labour_cost.quantize(CENT)
        additional_charges = body.additional_charges.quantize(CENT)

        total_cost = (
            diamond_cost + gold_cost + labour_cost + additional_charges
        ).quantize(CENT)

        product = JewelleryProduct(
            owner_id=owner.id,
            name=body.name.strip(),
            description=body.description.strip(),
            date=body.date,
            costing_mode=body.costing_mode,
            diamond_cost=diamond_cost,
            gold_cost=gold_cost,
            labour_cost=labour_cost,
            additional_charges=additional_charges,
            total_cost=total_cost,
            sold=False,
        )

        db.add(product)
        db.flush()

        for material in material_rows:
            material.product_id = product.id
            db.add(material)

        db.commit()
        db.refresh(product)
        return product

    except Exception:
        db.rollback()
        raise


@router.get("/products/{product_id}/materials")
def list_product_materials(
    product_id: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    product = db.scalar(
        select(JewelleryProduct).where(
            JewelleryProduct.id == product_id,
            JewelleryProduct.owner_id == owner.id,
        )
    )
    if product is None:
        raise HTTPException(404, "Jewellery product not found.")

    rows = db.scalars(
        select(JewelleryProductMaterial).where(
            JewelleryProductMaterial.product_id == product_id,
            JewelleryProductMaterial.owner_id == owner.id,
        )
    ).all()

    return rows


@router.get("/sales")
def list_sales(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return db.scalars(
        select(JewellerySale)
        .where(JewellerySale.owner_id == owner.id)
        .order_by(JewellerySale.sale_date.desc())
    ).all()


@router.post("/sales", status_code=status.HTTP_201_CREATED)
def create_sale(
    body: SaleIn,
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/jewellery/sales",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])
    product = db.scalar(
        select(JewelleryProduct).where(
            JewelleryProduct.id == body.product_id,
            JewelleryProduct.owner_id == owner.id,
        ).with_for_update()
    )

    if product is None:
        raise HTTPException(404, "Jewellery product not found.")

    if product.sold:
        raise HTTPException(409, "Product already sold.")

    sale = JewellerySale(
        owner_id=owner.id,
        product_id=product.id,
        customer=body.customer.strip(),
        selling_price=body.selling_price,
        sale_date=body.sale_date,
        due_date=body.due_date,
        payment_status=body.payment_status,
    )

    product.sold = True
    db.add(sale)
    db.flush()
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/jewellery/sales",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body={"id": str(sale.id), "selling_price": str(sale.selling_price)},
    )
    db.commit()
    db.refresh(sale)
    return sale


PRESET_GOLD_QUALITIES = [
    "24K (999)",
    "22K (916)",
    "20K (833)",
    "18K (750)",
    "14K (585)",
    "9K (375)",
    "Other",
]


class GoldQualityIn(BaseModel):
    name: str = Field(min_length=1, max_length=50)


@router.get("/gold-qualities")
def list_gold_qualities(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    custom_rows = db.scalars(
        select(GoldQuality)
        .where(GoldQuality.owner_id == owner.id)
        .order_by(GoldQuality.name.asc())
    ).all()
    existing_lower = {r.name.lower() for r in custom_rows}
    result = [
        {"id": None, "name": p, "is_preset": True}
        for p in PRESET_GOLD_QUALITIES
        if p.lower() not in existing_lower
    ]
    for r in custom_rows:
        result.append({"id": str(r.id), "name": r.name, "is_preset": r.is_preset})
    return result


@router.post("/gold-qualities", status_code=status.HTTP_201_CREATED)
def create_gold_quality(
    body: GoldQualityIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    clean = body.name.strip()
    if not clean:
        raise HTTPException(400, "Gold quality name cannot be empty")
    if any(p.lower() == clean.lower() for p in PRESET_GOLD_QUALITIES):
        return {"id": None, "name": clean, "is_preset": True}
    existing = db.scalar(
        select(GoldQuality).where(
            GoldQuality.owner_id == owner.id,
            func.lower(GoldQuality.name) == clean.lower(),
        )
    )
    if existing:
        raise HTTPException(409, "Gold quality already exists")
    row = GoldQuality(owner_id=owner.id, name=clean, is_preset=False)
    db.add(row)
    db.commit()
    db.refresh(row)
    return {"id": str(row.id), "name": row.name, "is_preset": False}
