
import uuid
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base

Money = Numeric(14, 2)
Weight = Numeric(12, 3)


class JewelleryPurchase(Base):
    __tablename__ = "jewellery_purchases"

    __table_args__ = (
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_jewellery_purchases_finance_owner",
        ),
        UniqueConstraint(
            "finance_obligation_id",
            name="uq_jewellery_purchases_finance_obligation",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    purchase_type: Mapped[str] = mapped_column(
        String(20), nullable=False
    )  # Diamond | Gold | Labour
    date: Mapped[str] = mapped_column(String(20), nullable=False)
    due_date: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )
    supplier: Mapped[str] = mapped_column(String(255), nullable=False)
    pieces: Mapped[int | None] = mapped_column(Integer, nullable=True)
    quantity: Mapped[Decimal] = mapped_column(Weight, nullable=False)
    quality: Mapped[str] = mapped_column(String(100), default="")
    rate: Mapped[Decimal] = mapped_column(Money, nullable=False)
    total: Mapped[Decimal] = mapped_column(Money, nullable=False)

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )


class JewelleryProduct(Base):
    __tablename__ = "jewellery_products"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str] = mapped_column(Text, default="")
    date: Mapped[str] = mapped_column(String(20), nullable=False)
    diamond_cost: Mapped[Decimal] = mapped_column(
        Money, default=Decimal("0.00")
    )
    gold_cost: Mapped[Decimal] = mapped_column(
        Money, default=Decimal("0.00")
    )
    labour_cost: Mapped[Decimal] = mapped_column(
        Money, default=Decimal("0.00")
    )
    additional_charges: Mapped[Decimal] = mapped_column(
        Money, default=Decimal("0.00")
    )
    total_cost: Mapped[Decimal] = mapped_column(
        Money, nullable=False
    )
    sold: Mapped[bool] = mapped_column(Boolean, default=False)
    costing_mode: Mapped[str] = mapped_column(
        String(20), nullable=False, default="manual"
    )


class JewellerySale(Base):
    __tablename__ = "jewellery_sales"

    __table_args__ = (
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_jewellery_sales_finance_owner",
        ),
        UniqueConstraint(
            "finance_obligation_id",
            name="uq_jewellery_sales_finance_obligation",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4
    )
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("jewellery_products.id", ondelete="CASCADE"),
        nullable=False,
    )
    customer: Mapped[str] = mapped_column(
        String(255), nullable=False
    )
    selling_price: Mapped[Decimal] = mapped_column(
        Money, nullable=False
    )
    sale_date: Mapped[str] = mapped_column(
        String(20), nullable=False
    )
    due_date: Mapped[str | None] = mapped_column(
        String(20), nullable=True
    )
    payment_status: Mapped[str] = mapped_column(
        String(30), default="Pending"
    )

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )


class JewelleryProductMaterial(Base):
    __tablename__ = "jewellery_product_materials"

    id: Mapped[uuid.UUID] = mapped_column(
        primary_key=True, default=uuid.uuid4
    )

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    product_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("jewellery_products.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    purchase_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("jewellery_purchases.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    material_type: Mapped[str] = mapped_column(
        String(20), nullable=False
    )

    quantity_used: Mapped[Decimal] = mapped_column(
        Weight, nullable=False
    )

    rate_snapshot: Mapped[Decimal] = mapped_column(
        Money, nullable=False
    )

    calculated_cost: Mapped[Decimal] = mapped_column(
        Money, nullable=False
    )


class GoldQuality(Base):
    """Owner-scoped gold quality/purity presets and custom qualities."""

    __tablename__ = "gold_qualities"

    __table_args__ = (
        UniqueConstraint("owner_id", "name", name="uq_gold_qualities_owner_name"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )
    name: Mapped[str] = mapped_column(String(50), nullable=False)
    is_preset: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
