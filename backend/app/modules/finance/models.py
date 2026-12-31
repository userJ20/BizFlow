
import uuid
from datetime import date, datetime
from decimal import Decimal

from sqlalchemy import (
    CheckConstraint,
    ForeignKey,
    ForeignKeyConstraint,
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


class Obligation(Base):
    """One receivable or payable. Balances are derived from its payments."""

    __tablename__ = "obligations"

    __table_args__ = (
        CheckConstraint("amount > 0"),
        CheckConstraint(
            "customer_id IS NULL OR supplier_id IS NULL",
            name="ck_obligations_one_party",
        ),
        UniqueConstraint(
            "id",
            "owner_id",
            name="uq_obligations_id_owner",
        ),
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
        ForeignKey("customers.id", ondelete="RESTRICT"),
        index=True,
    )

    supplier_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("suppliers.id", ondelete="RESTRICT"),
        index=True,
    )

    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)

    raised_on: Mapped[date] = mapped_column(
        server_default=func.current_date(),
    )

    amount: Mapped[Decimal] = mapped_column(Money)

    original_due: Mapped[date | None]
    due_date: Mapped[date | None]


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

    id: Mapped[uuid.UUID] = pk()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    obligation_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False,
    )

    account_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False,
    )

    amount: Mapped[Decimal] = mapped_column(Money)
    currency: Mapped[str] = mapped_column(String(3), default="INR", server_default="INR", nullable=False)
    exchange_rate: Mapped[Decimal | None] = mapped_column(Numeric(14, 4), nullable=True)
    foreign_amount: Mapped[Decimal | None] = mapped_column(Numeric(14, 2), nullable=True)
    paid_on: Mapped[date]
    method: Mapped[str] = mapped_column(String(30))
    reference: Mapped[str] = mapped_column(String(100), default="")
    notes: Mapped[str] = mapped_column(String(500), default="")


class Entry(Base):
    """Money moved without an obligation. Never edited or deleted, only reversed."""

    __tablename__ = "entries"

    __table_args__ = (
        ForeignKeyConstraint(
            ["account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
        ),
    )

    id: Mapped[uuid.UUID] = pk()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id"),
        index=True,
    )

    account_id: Mapped[uuid.UUID]

    amount: Mapped[Decimal] = mapped_column(
        Money,
    )  # + money in, - money out

    entry_date: Mapped[date]
    category: Mapped[str] = mapped_column(String(50))
    description: Mapped[str] = mapped_column(String(500))
    transfer_id: Mapped[uuid.UUID | None]
    reverses_id: Mapped[uuid.UUID | None] = mapped_column(unique=True)

    created_at: Mapped[datetime] = mapped_column(
        server_default=func.now(),
    )


class BankTransaction(Base):
    __tablename__ = "bank_transactions"

    __table_args__ = (
        CheckConstraint(
            "amount > 0",
            name="ck_bank_transactions_amount_positive",
        ),
        ForeignKeyConstraint(
            ["account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
            name="fk_bank_transactions_account_owner",
        ),
        ForeignKeyConstraint(
            ["linked_account_id", "owner_id"],
            ["accounts.id", "accounts.owner_id"],
            name="fk_bank_transactions_linked_account_owner",
        ),
    )

    # Client-generated UUID for duplicate-submission protection.
    id: Mapped[uuid.UUID] = pk()

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("owners.id", ondelete="RESTRICT"),
        nullable=False,
        index=True,
    )

    account_id: Mapped[uuid.UUID] = mapped_column(
        nullable=False,
    )

    kind: Mapped[str] = mapped_column(
        String(30),
        nullable=False,
    )

    amount: Mapped[Decimal] = mapped_column(
        Money,
        nullable=False,
    )

    transaction_date: Mapped[date] = mapped_column(
        nullable=False,
    )

    description: Mapped[str] = mapped_column(
        String(255),
        default="",
    )

    party: Mapped[str] = mapped_column(
        String(255),
        default="",
    )

    reference: Mapped[str] = mapped_column(
        String(100),
        default="",
    )

    notes: Mapped[str] = mapped_column(
        String(500),
        default="",
    )

    # Shared identifier for the debit and credit sides of a transfer.
    transfer_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
        index=True,
    )

    linked_account_id: Mapped[uuid.UUID | None] = mapped_column(
        nullable=True,
    )
