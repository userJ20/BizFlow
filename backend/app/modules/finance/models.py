import uuid
from datetime import date, datetime
from decimal import Decimal
from sqlalchemy import CheckConstraint, ForeignKey, Numeric, String, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base

Money = Numeric(14, 2)
def pk(): return mapped_column(primary_key=True, default=uuid.uuid4)

class Account(Base):
    __tablename__ = "accounts"
    id: Mapped[uuid.UUID] = pk()
    name: Mapped[str] = mapped_column(String(100), unique=True)
    kind: Mapped[str] = mapped_column(String(4))  # cash | bank
    opening_balance: Mapped[Decimal] = mapped_column(Money, default=0)

class Obligation(Base):
    """One receivable or payable. Balances are derived from its payments."""
    __tablename__ = "obligations"
    __table_args__ = (CheckConstraint("amount > 0"),)
    id: Mapped[uuid.UUID] = pk()
    direction: Mapped[str] = mapped_column(String(10))  # receivable | payable
    source: Mapped[str] = mapped_column(String(30))  # trading, brokerage, ...
    party_name: Mapped[str] = mapped_column(String(255))
    amount: Mapped[Decimal] = mapped_column(Money)
    original_due: Mapped[date | None]
    due_date: Mapped[date | None]

class DueDateChange(Base):
    __tablename__ = "due_date_changes"
    id: Mapped[uuid.UUID] = pk()
    obligation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("obligations.id"))
    old_date: Mapped[date | None]
    new_date: Mapped[date]
    changed_at: Mapped[datetime] = mapped_column(server_default=func.now())

class Payment(Base):
    __tablename__ = "payments"
    __table_args__ = (CheckConstraint("amount > 0"),)
    id: Mapped[uuid.UUID] = pk()  # client-generated: blocks duplicates
    obligation_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("obligations.id"))
    account_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("accounts.id"))
    amount: Mapped[Decimal] = mapped_column(Money)
    paid_on: Mapped[date]
    method: Mapped[str] = mapped_column(String(30))
    reference: Mapped[str] = mapped_column(String(100), default="")
    notes: Mapped[str] = mapped_column(String(500), default="")
