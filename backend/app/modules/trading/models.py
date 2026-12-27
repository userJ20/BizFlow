
import uuid
from datetime import date as DateValue
from decimal import Decimal

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Date,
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


Carats = Numeric(12, 3)
Money = Numeric(14, 2)


def new_id():
    return mapped_column(primary_key=True, default=uuid.uuid4)


class StockBatch(Base):
    """A purchase batch held as the owner's physical stock."""

    __tablename__ = "trading_stock_batches"

    __table_args__ = (
        CheckConstraint("original_carats > 0"),
        CheckConstraint(
            "physical_remaining IS NULL OR physical_remaining >= 0"
        ),
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_trading_stock_batches_id_owner",
        ),
        UniqueConstraint(
            "owner_id",
            "batch_no",
            name="uq_trading_stock_batches_owner_batch",
        ),
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_trading_stock_batches_finance_owner",
        ),
        UniqueConstraint(
            "finance_obligation_id",
            name="uq_trading_stock_batches_finance_obligation",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    batch_no: Mapped[str] = mapped_column(String(100), nullable=False)
    supplier: Mapped[str] = mapped_column(String(255), nullable=False)
    original_carats: Mapped[Decimal] = mapped_column(Carats, nullable=False)

    purchase_rate: Mapped[Decimal | None] = mapped_column(
        Money,
        nullable=True,
    )

    desired_additional_profit_per_carat: Mapped[Decimal | None] = (
        mapped_column(Money, nullable=True)
    )

    physical_remaining: Mapped[Decimal | None] = mapped_column(Carats)

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    stone_category: Mapped[str | None] = mapped_column(String(20), nullable=True)
    entry_mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    deal_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    payment_terms_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stone_items_json: Mapped[str | None] = mapped_column(Text, nullable=True)


class StockSale(Base):
    """An individual sale made from an own-stock purchase batch."""

    __tablename__ = "trading_stock_sales"

    __table_args__ = (
        CheckConstraint("carats > 0"),
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_trading_stock_sales_id_owner",
        ),
        ForeignKeyConstraint(
            ["batch_id", "owner_id"],
            [
                "trading_stock_batches.id",
                "trading_stock_batches.owner_id",
            ],
            name="fk_trading_stock_sales_batch_owner",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_trading_stock_sales_finance_owner",
        ),
        UniqueConstraint(
            "finance_obligation_id",
            name="uq_trading_stock_sales_finance_obligation",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    batch_id: Mapped[uuid.UUID] = mapped_column(nullable=False)

    customer: Mapped[str] = mapped_column(String(255), nullable=False)
    carats: Mapped[Decimal] = mapped_column(Carats, nullable=False)

    selling_rate: Mapped[Decimal | None] = mapped_column(
        Money,
        nullable=True,
    )

    date: Mapped[str] = mapped_column(String(20), nullable=False)

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    stone_category: Mapped[str | None] = mapped_column(String(20), nullable=True)
    entry_mode: Mapped[str | None] = mapped_column(String(20), nullable=True)
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    deal_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    due_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    payment_terms_days: Mapped[int | None] = mapped_column(Integer, nullable=True)
    stone_items_json: Mapped[str | None] = mapped_column(Text, nullable=True)


class DirectTradingDeal(Base):
    """A deal where goods are bought and sold without entering own stock."""

    __tablename__ = "trading_direct_deals"

    __table_args__ = (
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_trading_direct_deals_id_owner",
        ),
        UniqueConstraint(
            "owner_id",
            "deal_ref",
            name="uq_trading_direct_deals_owner_ref",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    deal_ref: Mapped[str] = mapped_column(String(100), nullable=False)
    supplier: Mapped[str] = mapped_column(String(255), nullable=False)
    customer: Mapped[str] = mapped_column(String(255), nullable=False)

    quality: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    sieve: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)


class DirectTradingPurchase(Base):
    """Supplier purchase details for a direct-trading deal."""

    __tablename__ = "trading_direct_purchases"

    __table_args__ = (
        CheckConstraint("pieces > 0"),
        CheckConstraint("carats > 0"),
        CheckConstraint("rate > 0"),
        UniqueConstraint(
            "deal_id",
            name="uq_trading_direct_purchases_deal",
        ),
        ForeignKeyConstraint(
            ["deal_id", "owner_id"],
            [
                "trading_direct_deals.id",
                "trading_direct_deals.owner_id",
            ],
            name="fk_trading_direct_purchases_deal_owner",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_trading_direct_purchases_finance_owner",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    deal_id: Mapped[uuid.UUID] = mapped_column(nullable=False)

    pieces: Mapped[int] = mapped_column(Integer, nullable=False)
    carats: Mapped[Decimal] = mapped_column(Carats, nullable=False)
    rate: Mapped[Decimal] = mapped_column(Money, nullable=False)

    date: Mapped[DateValue] = mapped_column(Date, nullable=False)
    terms: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    due_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30),
        default="Pending",
        nullable=False,
    )

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    has_broker: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    broker_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    broker_percent: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    broker_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    broker_payer: Mapped[str | None] = mapped_column(String(20), nullable=True)
    broker_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    broker_obligation_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    has_broker: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    broker_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    broker_percent: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    broker_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    broker_payer: Mapped[str | None] = mapped_column(String(20), nullable=True)
    broker_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    broker_obligation_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)


class DirectTradingSale(Base):
    """Customer sale details for a direct-trading deal."""

    __tablename__ = "trading_direct_sales"

    __table_args__ = (
        CheckConstraint("pieces > 0"),
        CheckConstraint("carats > 0"),
        CheckConstraint("rate > 0"),
        UniqueConstraint(
            "deal_id",
            name="uq_trading_direct_sales_deal",
        ),
        ForeignKeyConstraint(
            ["deal_id", "owner_id"],
            [
                "trading_direct_deals.id",
                "trading_direct_deals.owner_id",
            ],
            name="fk_trading_direct_sales_deal_owner",
            ondelete="CASCADE",
        ),
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_trading_direct_sales_finance_owner",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    deal_id: Mapped[uuid.UUID] = mapped_column(nullable=False)

    pieces: Mapped[int] = mapped_column(Integer, nullable=False)
    carats: Mapped[Decimal] = mapped_column(Carats, nullable=False)
    rate: Mapped[Decimal] = mapped_column(Money, nullable=False)

    date: Mapped[DateValue] = mapped_column(Date, nullable=False)
    terms: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    due_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    status: Mapped[str] = mapped_column(
        String(30),
        default="Pending",
        nullable=False,
    )

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    has_broker: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false", nullable=False)
    broker_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    broker_percent: Mapped[Decimal | None] = mapped_column(Numeric(7, 4), nullable=True)
    broker_amount: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    broker_payer: Mapped[str | None] = mapped_column(String(20), nullable=True)
    broker_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    broker_obligation_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
