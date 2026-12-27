import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
    Integer,
    Numeric,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


Money = Numeric(14, 2)


def pk():
    return mapped_column(primary_key=True, default=uuid.uuid4)


class Account(Base):
    __tablename__ = "accounts"

    __table_args__ = (
        UniqueConstraint(
            "owner_id",
            "name",
            name="uq_accounts_owner_name",
        ),
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_accounts_id_owner",
        ),
        CheckConstraint("kind IN ('cash', 'bank')", name="ck_accounts_kind"),
    )

    id: Mapped[uuid.UUID] = pk()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    name: Mapped[str] = mapped_column(
        String(100),
        nullable=False,
    )

    kind: Mapped[str] = mapped_column(String(4))  # cash | bank

    opening_balance: Mapped[Decimal] = mapped_column(
        Money,
        default=0,
    )


class BrokerageDeal(Base):
    """A diamond deal the owner brokered. Its brokerage legs are Obligation rows (deal_id set)."""

    __tablename__ = "brokerage_deals"

    __table_args__ = (
        UniqueConstraint("owner_id", "reference", name="uq_deals_owner_reference"),
        CheckConstraint("deal_value > 0", name="ck_deals_value"),
        CheckConstraint("status IN ('active', 'cancelled')", name="ck_deals_status"),
    )

    id: Mapped[uuid.UUID] = pk()
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"), nullable=False, index=True)

    reference: Mapped[str] = mapped_column(String(50))
    deal_date: Mapped[date]
    buyer_name: Mapped[str] = mapped_column(String(255))
    seller_name: Mapped[str] = mapped_column(String(255))
    buyer_customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"))
    seller_supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"))

    quality: Mapped[str] = mapped_column(String(100), default="")
    sieve: Mapped[str] = mapped_column(String(100), default="")
    pieces: Mapped[int | None] = mapped_column(Integer)
    carats: Mapped[Decimal | None] = mapped_column(Numeric(14, 3))
    rate: Mapped[Decimal | None] = mapped_column(Money)
    deal_value: Mapped[Decimal] = mapped_column(Money)
    notes: Mapped[str] = mapped_column(String(500), default="")

    status: Mapped[str] = mapped_column(String(10), default="active")
    cancelled_at: Mapped[datetime | None]
    cancel_reason: Mapped[str | None] = mapped_column(String(255))
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())


class Obligation(Base):
    """One receivable or payable. Balances are derived from its payments."""

    __tablename__ = "obligations"

    __table_args__ = (
        CheckConstraint("amount > 0"),
        CheckConstraint(
            "direction IN ('receivable', 'payable')", name="ck_obligations_direction"),
        CheckConstraint(
            "customer_id IS NULL OR supplier_id IS NULL", name="ck_obligations_one_party"),
        CheckConstraint("leg IS NULL OR leg IN ('buyer', 'seller')", name="ck_obligations_leg"),
        CheckConstraint(
            "route IS NULL OR route IN ('customer_to_owner', 'customer_to_supplier', "
            "'supplier_to_owner', 'supplier_to_customer')", name="ck_obligations_route"),
        CheckConstraint("(deal_id IS NULL) = (leg IS NULL)", name="ck_obligations_deal_leg"),
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_obligations_id_owner",
        ),
        UniqueConstraint("deal_id", "leg", name="uq_obligations_deal_leg"),
    )

    id: Mapped[uuid.UUID] = pk()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    direction: Mapped[str] = mapped_column(String(10))
    source: Mapped[str] = mapped_column(String(30))
    party_name: Mapped[str] = mapped_column(String(255))
    customer_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("customers.id", ondelete="RESTRICT"), index=True)
    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"), index=True)
    raised_on: Mapped[date] = mapped_column(server_default=func.current_date())
    amount: Mapped[Decimal] = mapped_column(Money)

    original_due: Mapped[date | None]
    due_date: Mapped[date | None]

    # Brokerage legs only: which deal, which side pays, and how it is settled.
    deal_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("brokerage_deals.id", ondelete="RESTRICT"), index=True)
    leg: Mapped[str | None] = mapped_column(String(6))
    route: Mapped[str | None] = mapped_column(String(24))
    # Set when a mistaken deal is cancelled. Cancelled items are ignored by every total.
    cancelled_at: Mapped[datetime | None]


class AmountChange(Base):
    """Audit trail for a corrected or waived amount."""

    __tablename__ = "amount_changes"

    id: Mapped[uuid.UUID] = pk()
    obligation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("obligations.id", ondelete="CASCADE"), nullable=False, index=True)
    old_amount: Mapped[Decimal] = mapped_column(Money)
    new_amount: Mapped[Decimal] = mapped_column(Money)
    reason: Mapped[str | None] = mapped_column(String(255))
    changed_at: Mapped[datetime] = mapped_column(server_default=func.now())


class DueDateChange(Base):
    __tablename__ = "due_date_changes"

    id: Mapped[uuid.UUID] = pk()

    obligation_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("obligations.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )

    old_date: Mapped[date | None]
    new_date: Mapped[date]
    reason: Mapped[str | None] = mapped_column(String(255))

    changed_at: Mapped[datetime] = mapped_column(
        server_default=func.now(),
    )


class Payment(Base):
    __tablename__ = "payments"

    __table_args__ = (
        CheckConstraint("amount > 0"),
        ForeignKeyConstraint(
            ["obligation_id", "owner_id"],
            ["obligations.id", "obligations.owner_id"],
            name="fk_payments_obligation_owner",
        ),
        ForeignKeyConstraint(
            ["account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
            name="fk_payments_account_owner",
        ),
    )

    id: Mapped[uuid.UUID] = pk()  # client-generated: blocks duplicates

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    obligation_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False,
        index=True,
    )

    account_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False,
        index=True,
    )

    amount: Mapped[Decimal] = mapped_column(Money)
    paid_on: Mapped[date]
    method: Mapped[str] = mapped_column(String(30))
    reference: Mapped[str] = mapped_column(String(100), default="")
    notes: Mapped[str] = mapped_column(String(500), default="")


class Entry(Base):
    """Money moved without an obligation. Never edited or deleted, only reversed."""

    __tablename__ = "entries"
    __table_args__ = (
        ForeignKeyConstraint(["account_id", "owner_id"], ["accounts.id", "accounts.owner_id"]),
        CheckConstraint("amount <> 0", name="ck_entries_amount_nonzero"),
    )

    id: Mapped[uuid.UUID] = pk()
    owner_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("owners.id"), index=True)
    account_id: Mapped[uuid.UUID] = mapped_column(index=True)
    amount: Mapped[Decimal] = mapped_column(Money)  # + money in, - money out
    entry_date: Mapped[date]
    category: Mapped[str] = mapped_column(String(50))
    description: Mapped[str] = mapped_column(String(500))
    transfer_id: Mapped[uuid.UUID | None]
    reverses_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("entries.id", name="fk_entries_reverses"), unique=True)
    created_at: Mapped[datetime] = mapped_column(server_default=func.now())
