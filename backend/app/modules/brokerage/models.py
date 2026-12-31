import uuid
from datetime import date as DateValue
from decimal import Decimal

from sqlalchemy import (
    Boolean,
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
Rate = Numeric(14, 4)


def new_id():
    return mapped_column(primary_key=True, default=uuid.uuid4)


class BrokerageDeal(Base):
    """A brokerage deal with optional USD conversion, discount, and collaboration split."""

    __tablename__ = "brokerage_deals"

    __table_args__ = (
        UniqueConstraint("id", "owner_id", name="uq_brokerage_deals_id_owner"),
        ForeignKeyConstraint(
            ["finance_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_brokerage_deals_finance_owner",
        ),
        UniqueConstraint(
            "finance_obligation_id",
            name="uq_brokerage_deals_finance_obligation",
        ),
        ForeignKeyConstraint(
            ["collaborator_obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_brokerage_deals_collab_owner",
        ),
        UniqueConstraint(
            "collaborator_obligation_id",
            name="uq_brokerage_deals_collab_obligation",
        ),
    )

    id: Mapped[uuid.UUID] = new_id()
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    deal_date: Mapped[DateValue] = mapped_column(Date, nullable=False)
    due_date: Mapped[DateValue | None] = mapped_column(Date, nullable=True)
    payment_terms_days: Mapped[int | None] = mapped_column(Integer, nullable=True)

    buyer_name: Mapped[str] = mapped_column(String(255), nullable=False)
    buyer_customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )
    seller_name: Mapped[str] = mapped_column(String(255), nullable=False)
    seller_supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        nullable=True,
        index=True,
    )

    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Rate, nullable=True)

    total_carats: Mapped[Decimal] = mapped_column(Carats, nullable=False)
    rate_per_carat: Mapped[Decimal] = mapped_column(Money, nullable=False)
    gross_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)

    discount_type: Mapped[str] = mapped_column(String(10), default="percent", nullable=False)
    discount_value: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)
    discount_amount: Mapped[Decimal] = mapped_column(Money, default=0, nullable=False)

    final_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    inr_final_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)

    brokerage_percent: Mapped[Decimal] = mapped_column(Numeric(7, 4), nullable=False)
    brokerage_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    inr_brokerage_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    brokerage_payer: Mapped[str] = mapped_column(String(10), default="seller", nullable=False)

    is_collaboration: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    collaborator_name: Mapped[str | None] = mapped_column(String(255), nullable=True)
    collaborator_contact: Mapped[str | None] = mapped_column(String(255), nullable=True)
    collaborator_split_type: Mapped[str | None] = mapped_column(String(10), nullable=True)
    collaborator_split_value: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    collaborator_share: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    inr_collaborator_share: Mapped[Decimal | None] = mapped_column(Money, nullable=True)
    primary_broker_share: Mapped[Decimal] = mapped_column(Money, nullable=False)
    inr_primary_broker_share: Mapped[Decimal] = mapped_column(Money, nullable=False)
    collaboration_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    negotiation_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(30), default="confirmed", server_default="confirmed", nullable=False)

    finance_obligation_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    collaborator_obligation_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
