
import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.models.customer import Customer
from app.models.supplier import Supplier
from .models import (
    Account,
    BankTransaction,
    DueDateChange,
    Entry,
    Obligation,
    Payment,
)


router = APIRouter(prefix="/api/finance", tags=["Finance"])

Direction = Literal["receivable", "payable"]
Amount = Field(gt=0, max_digits=14, decimal_places=2)


class Input(BaseModel):
    # Trim first, so "   " fails min_length instead of being saved blank.
    model_config = ConfigDict(str_strip_whitespace=True)


class AccountIn(Input):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["cash", "bank"]
    opening_balance: Decimal = Field(Decimal(0), max_digits=14, decimal_places=2)


class ObligationIn(Input):
    direction: Direction
    source: str = Field(min_length=1, max_length=30)
    party_name: str = Field("", max_length=255)  # blank when a customer/supplier is linked
    customer_id: uuid.UUID | None = None
    supplier_id: uuid.UUID | None = None
    amount: Decimal = Amount
    raised_on: date | None = None
    due_date: date | None = None


class PaymentIn(Input):
    id: uuid.UUID
    account_id: uuid.UUID
    amount: Decimal = Amount
    paid_on: date
    method: str = Field(min_length=1, max_length=30)
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)
    new_due_date: date | None = None


class BrokerageIn(Input):
    buyer: str = Field(min_length=1, max_length=255)
    seller: str = Field(min_length=1, max_length=255)
    deal_value: Decimal = Amount
    percent: Decimal | None = Field(None, gt=0, le=100)
    fixed: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)
    payer: Literal["buyer", "seller"]
    deal_date: date
    terms_days: int = Field(0, ge=0, le=3650)
    due_date: date | None = None

# ---------------------------------------------------------
# BANK BOOK REQUEST SCHEMAS
# ---------------------------------------------------------

class BankTransactionIn(BaseModel):
    id: uuid.UUID
    account_id: uuid.UUID
    kind: Literal[
        "money_received",
        "money_paid",
        "interest",
        "charges",
        "reconciliation",
    ]
    amount: Decimal = Amount
    transaction_date: date
    description: str = Field("", max_length=255)
    party: str = Field("", max_length=255)
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)


class AccountTransferIn(BaseModel):
    id: uuid.UUID
    from_account_id: uuid.UUID
    to_account_id: uuid.UUID
    amount: Decimal = Amount
    transaction_date: date
    description: str = Field("", max_length=255)
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)


class CashMovementIn(BaseModel):
    id: uuid.UUID
    cash_account_id: uuid.UUID
    bank_account_id: uuid.UUID
    amount: Decimal = Amount
    transaction_date: date
    direction: Literal["deposit", "withdrawal"]
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)


class ReconciliationIn(BaseModel):
    id: uuid.UUID
    account_id: uuid.UUID
    statement_balance: Decimal
    transaction_date: date
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)


# ---------------------------------------------------------
# EXISTING FINANCE HELPERS
# ---------------------------------------------------------

def paid(db: Session, oid: uuid.UUID, owner_id: uuid.UUID) -> Decimal:
    return db.scalar(
        select(func.coalesce(func.sum(Payment.amount), 0)).where(
            Payment.obligation_id == oid,
            Payment.owner_id == owner_id,
        )
    )


def reminder(due: date | None, today: date):
    if due is None:
        return None

    days = (due - today).days

    if days < 0:
        return "overdue"

    return f"due_in_{days}" if days in (10, 7, 3, 1, 0) else None


def view(db: Session, obligation: Obligation, owner_id: uuid.UUID):
    done = paid(db, obligation.id, owner_id)
    left = obligation.amount - done

    payment_status = (
        "paid" if left <= 0
        else "partial" if done
        else "pending"
    )

    return dict(
        id=obligation.id,
        direction=obligation.direction,
        source=obligation.source,
        party_name=obligation.party_name,
        customer_id=obligation.customer_id,
        supplier_id=obligation.supplier_id,
        raised_on=obligation.raised_on,
        amount=obligation.amount,
        paid=done,
        outstanding=left,
        status=payment_status,
        original_due=obligation.original_due,
        due_date=obligation.due_date,
        reminder=(
            reminder(obligation.due_date, date.today())
            if left > 0
            else None
        ),
    )


def add_obligation(
    db: Session,
    body: ObligationIn,
    owner: Owner,
) -> Obligation:
    """Add an obligation to the current transaction without committing."""
    if body.customer_id and body.supplier_id:
        raise HTTPException(422, "Link a customer or a supplier, not both")

    linked = None
    for model, pid in (
        (Customer, body.customer_id),
        (Supplier, body.supplier_id),
    ):
        if pid:
            linked = db.scalar(
                select(model).where(
                    model.id == pid,
                    model.owner_id == owner.id,
                )
            )
            if linked is None:
                raise HTTPException(404, f"{model.__name__} not found")

    name = linked.name if linked else body.party_name
    if not name:
        raise HTTPException(
            422,
            "Give a party name or link a customer or supplier",
        )

    row = Obligation(
        owner_id=owner.id,
        direction=body.direction,
        source=body.source,
        party_name=name,
        customer_id=body.customer_id,
        supplier_id=body.supplier_id,
        raised_on=body.raised_on or date.today(),
        amount=body.amount,
        original_due=body.due_date,
        due_date=body.due_date,
    )

    db.add(row)
    return row


def create_obligation(
    db: Session,
    body: ObligationIn,
    owner: Owner,
):
    row = add_obligation(db, body, owner)

    db.commit()
    db.refresh(row)

    return view(db, row, owner.id)

# ---------------------------------------------------------
# ACCOUNTS
# ---------------------------------------------------------

@router.post("/accounts", status_code=status.HTTP_201_CREATED)
def add_account(
    body: AccountIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    row = Account(
        owner_id=owner.id,
        name=body.name.strip(),
        kind=body.kind,
        opening_balance=body.opening_balance,
    )

    db.add(row)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this name already exists")
    db.refresh(row)

    return {"id": row.id}


@router.get("/accounts")
def accounts(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = select(Account).where(
        Account.owner_id == owner.id
    )

    return [
        dict(id=account.id, name=account.name, kind=account.kind)
        for account in db.scalars(query)
    ]


# ---------------------------------------------------------
# OBLIGATIONS
# ---------------------------------------------------------

@router.post("/obligations", status_code=status.HTTP_201_CREATED)
def post_obligation(
    body: ObligationIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    return create_obligation(db, body, owner)


@router.get("/obligations")
def obligations(
    direction: Direction | None = None,
    source: str | None = None,
    customer_id: uuid.UUID | None = None,
    supplier_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Obligation)
        .where(Obligation.owner_id == owner.id)
        .order_by(Obligation.due_date)
    )

    if direction:
        query = query.where(Obligation.direction == direction)

    if source:
        query = query.where(Obligation.source == source)

    if customer_id:
        query = query.where(Obligation.customer_id == customer_id)

    if supplier_id:
        query = query.where(Obligation.supplier_id == supplier_id)

    return [
        view(db, obligation, owner.id)
        for obligation in db.scalars(query)
    ]


# ---------------------------------------------------------
# PAYMENTS
# ---------------------------------------------------------

@router.post("/obligations/{oid}/payments")
def pay(
    oid: uuid.UUID,
    body: PaymentIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    obligation = db.scalar(
        select(Obligation)
        .where(
            Obligation.id == oid,
            Obligation.owner_id == owner.id,
        )
        .with_for_update()
    )

    if obligation is None:
        raise HTTPException(404, "Obligation not found")

    old_payment = db.get(Payment, body.id)

    if old_payment is not None:
        if (
            old_payment.owner_id != owner.id
            or old_payment.obligation_id != oid
            or old_payment.amount != body.amount
            or old_payment.account_id != body.account_id
        ):
            raise HTTPException(409, "Payment ID already used")

        return view(db, obligation, owner.id)

    account = db.scalar(
        select(Account).where(
            Account.id == body.account_id,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    if (body.method == "cash") != (account.kind == "cash"):
        raise HTTPException(422, "Cash payments use a cash account; other methods use a bank account")

    outstanding = obligation.amount - paid(
        db, obligation.id, owner.id
    )

    if body.amount > outstanding:
        raise HTTPException(422, "Exceeds outstanding amount")

    payment = Payment(
        id=body.id,
        owner_id=owner.id,
        obligation_id=oid,
        account_id=body.account_id,
        amount=body.amount,
        paid_on=body.paid_on,
        method=body.method,
        reference=body.reference,
        notes=body.notes,
    )

    db.add(payment)

    if body.new_due_date:
        db.add(
            DueDateChange(
                obligation_id=oid,
                old_date=obligation.due_date,
                new_date=body.new_due_date,
            )
        )
        obligation.due_date = body.new_due_date

    db.commit()
    db.refresh(obligation)

    return view(db, obligation, owner.id)


@router.get("/accounts/{aid}/book")
def book(
    aid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Cash Book or Bank Book, depending on the account kind."""

    account = db.scalar(
        select(Account).where(
            Account.id == aid,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    moves = [
        dict(entry_id=None, date=p.paid_on, party=o.party_name, source=o.source,
             amount=p.amount if o.direction == "receivable" else -p.amount,
             reference=p.reference)
        for p, o in db.execute(
            select(Payment, Obligation)
            .join(Obligation, Obligation.id == Payment.obligation_id)
            .where(Payment.account_id == aid, Payment.owner_id == owner.id)
        )
    ]
    entries = db.scalars(select(Entry).where(Entry.account_id == aid, Entry.owner_id == owner.id))
    reversed_ids = set(db.scalars(select(Entry.reverses_id).where(Entry.owner_id == owner.id)))
    moves += [
        dict(entry_id=e.id, date=e.entry_date, party=e.description, source=e.category,
             amount=e.amount, reference="",
             reversible=e.reverses_id is None and e.id not in reversed_ids)
        for e in entries
    ]

    bank_transactions = db.scalars(
        select(BankTransaction).where(
            BankTransaction.account_id == aid,
            BankTransaction.owner_id == owner.id,
        )
    )

    positive_kinds = {
        "money_received",
        "interest",
        "transfer_in",
        "cash_deposit",
        "reconciliation_in",
    }

    moves += [
        dict(
            entry_id=None,
            date=transaction.transaction_date,
            party=transaction.party or transaction.description,
            source=transaction.kind,
            amount=(
                transaction.amount
                if transaction.kind in positive_kinds
                else -transaction.amount
            ),
            reference=transaction.reference,
        )
        for transaction in bank_transactions
    ]

    balance = account.opening_balance
    for row in sorted(moves, key=lambda m: m["date"]):
        balance += row["amount"]
        row["balance"] = balance

    return dict(
        account=account.name,
        opening=account.opening_balance,
        closing=balance,
        entries=sorted(moves, key=lambda m: m["date"]),
    )


class EntryIn(Input):
    id: uuid.UUID  # client-generated: blocks duplicates
    account_id: uuid.UUID
    amount: Decimal = Field(max_digits=14, decimal_places=2)
    entry_date: date
    category: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=500)
    to_account_id: uuid.UUID | None = None  # set for a transfer


def owned_account(db: Session, aid: uuid.UUID, owner_id: uuid.UUID) -> Account:
    account = db.scalar(select(Account).where(Account.id == aid, Account.owner_id == owner_id))
    if account is None:
        raise HTTPException(404, "Account not found")
    return account


@router.post("/entries", status_code=status.HTTP_201_CREATED)
def add_entry(
    body: EntryIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    old = db.get(Entry, body.id)
    if old is not None:
        if old.owner_id != owner.id or old.account_id != body.account_id or abs(old.amount) != abs(body.amount):
            raise HTTPException(409, "Entry ID already used")
        return {"id": old.id}

    if body.amount == 0:
        raise HTTPException(422, "Amount cannot be zero")
    owned_account(db, body.account_id, owner.id)

    common = dict(owner_id=owner.id, entry_date=body.entry_date,
                  category=body.category, description=body.description)
    amount, transfer_id = body.amount, None
    if body.to_account_id:
        owned_account(db, body.to_account_id, owner.id)
        if body.to_account_id == body.account_id or amount < 0:
            raise HTTPException(422, "Transfer needs two accounts and a positive amount")
        transfer_id, amount = body.id, -amount
        db.add(Entry(id=uuid.uuid4(), account_id=body.to_account_id, amount=body.amount,
                     transfer_id=transfer_id, **common))
    db.add(Entry(id=body.id, account_id=body.account_id, amount=amount,
                 transfer_id=transfer_id, **common))
    db.commit()
    return {"id": body.id}


@router.post("/entries/{eid}/reverse", status_code=status.HTTP_201_CREATED)
def reverse_entry(
    eid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    entry = db.scalar(select(Entry).where(Entry.id == eid, Entry.owner_id == owner.id))
    if entry is None:
        raise HTTPException(404, "Entry not found")
    if entry.reverses_id:
        raise HTTPException(422, "A reversal cannot be reversed")

    # Both sides of a transfer are reversed together.
    rows = [entry]
    if entry.transfer_id:
        rows = db.scalars(select(Entry).where(
            Entry.transfer_id == entry.transfer_id, Entry.owner_id == owner.id,
            Entry.reverses_id.is_(None))).all()
    for row in rows:
        db.add(Entry(owner_id=owner.id, account_id=row.account_id, amount=-row.amount,
                     entry_date=date.today(), category="Reversal",
                     description=f"Reversal: {row.description}"[:500],
                     transfer_id=row.transfer_id, reverses_id=row.id))
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Already reversed")
    return {"reversed": len(rows)}




# ---------------------------------------------------------
# BANK TRANSACTIONS
# ---------------------------------------------------------

@router.post(
    "/bank-transactions",
    status_code=status.HTTP_201_CREATED,
)
def create_bank_transaction(
    body: BankTransactionIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    existing = db.get(BankTransaction, body.id)

    if existing is not None:
        if (
            existing.owner_id != owner.id
            or existing.account_id != body.account_id
            or existing.amount != body.amount
            or existing.kind != body.kind
        ):
            raise HTTPException(409, "Transaction ID already used")

        return {"id": existing.id, "duplicate": True}

    account = db.scalar(
        select(Account).where(
            Account.id == body.account_id,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    transaction = BankTransaction(
        id=body.id,
        owner_id=owner.id,
        account_id=body.account_id,
        kind=body.kind,
        amount=body.amount,
        transaction_date=body.transaction_date,
        description=body.description.strip(),
        party=body.party.strip(),
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    db.add(transaction)
    db.commit()

    return {"id": transaction.id}


@router.get("/bank-transactions")
def list_bank_transactions(
    account_id: uuid.UUID | None = None,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = select(BankTransaction).where(
        BankTransaction.owner_id == owner.id
    )

    if account_id:
        query = query.where(
            BankTransaction.account_id == account_id
        )

    query = query.order_by(
        BankTransaction.transaction_date.desc()
    )

    return [
        dict(
            id=row.id,
            account_id=row.account_id,
            kind=row.kind,
            amount=row.amount,
            transaction_date=row.transaction_date,
            description=row.description,
            party=row.party,
            reference=row.reference,
            notes=row.notes,
            transfer_id=row.transfer_id,
            linked_account_id=row.linked_account_id,
        )
        for row in db.scalars(query)
    ]


# ---------------------------------------------------------
# ACCOUNT TRANSFERS
# ---------------------------------------------------------

@router.post("/transfers", status_code=status.HTTP_201_CREATED)
def transfer(
    body: AccountTransferIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    existing = db.scalar(
        select(BankTransaction).where(
            BankTransaction.transfer_id == body.id,
            BankTransaction.owner_id == owner.id,
        )
    )

    if existing is not None:
        return {"transfer_id": body.id, "duplicate": True}

    if body.from_account_id == body.to_account_id:
        raise HTTPException(422, "Choose two different accounts")

    accounts_found = db.scalars(
        select(Account).where(
            Account.id.in_([
                body.from_account_id,
                body.to_account_id,
            ]),
            Account.owner_id == owner.id,
        )
    ).all()

    account_map = {row.id: row for row in accounts_found}

    if len(account_map) != 2:
        raise HTTPException(404, "One or both accounts not found")

    debit = BankTransaction(
        id=uuid.uuid4(),
        owner_id=owner.id,
        account_id=body.from_account_id,
        linked_account_id=body.to_account_id,
        transfer_id=body.id,
        kind="transfer_out",
        amount=body.amount,
        transaction_date=body.transaction_date,
        description=body.description.strip(),
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    credit = BankTransaction(
        id=uuid.uuid4(),
        owner_id=owner.id,
        account_id=body.to_account_id,
        linked_account_id=body.from_account_id,
        transfer_id=body.id,
        kind="transfer_in",
        amount=body.amount,
        transaction_date=body.transaction_date,
        description=body.description.strip(),
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    try:
        db.add_all([debit, credit])
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"transfer_id": body.id}


# ---------------------------------------------------------
# CASH DEPOSITS AND WITHDRAWALS
# ---------------------------------------------------------

@router.post("/cash-movements", status_code=status.HTTP_201_CREATED)
def cash_movement(
    body: CashMovementIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    existing = db.scalar(
        select(BankTransaction).where(
            BankTransaction.transfer_id == body.id,
            BankTransaction.owner_id == owner.id,
        )
    )

    if existing is not None:
        return {"movement_id": body.id, "duplicate": True}

    if body.cash_account_id == body.bank_account_id:
        raise HTTPException(422, "Choose two different accounts")

    accounts_found = db.scalars(
        select(Account).where(
            Account.id.in_([
                body.cash_account_id,
                body.bank_account_id,
            ]),
            Account.owner_id == owner.id,
        )
    ).all()

    account_map = {row.id: row for row in accounts_found}

    if len(account_map) != 2:
        raise HTTPException(404, "One or both accounts not found")

    if (
        account_map[body.cash_account_id].kind != "cash"
        or account_map[body.bank_account_id].kind != "bank"
    ):
        raise HTTPException(
            422,
            "Select one cash account and one bank account",
        )

    if body.direction == "deposit":
        cash_kind = "cash_withdrawal"
        bank_kind = "cash_deposit"
    else:
        cash_kind = "cash_deposit"
        bank_kind = "cash_withdrawal"

    cash_entry = BankTransaction(
        id=uuid.uuid4(),
        owner_id=owner.id,
        account_id=body.cash_account_id,
        linked_account_id=body.bank_account_id,
        transfer_id=body.id,
        kind=cash_kind,
        amount=body.amount,
        transaction_date=body.transaction_date,
        description=(
            "Cash deposited into bank"
            if body.direction == "deposit"
            else "Cash withdrawn from bank"
        ),
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    bank_entry = BankTransaction(
        id=uuid.uuid4(),
        owner_id=owner.id,
        account_id=body.bank_account_id,
        linked_account_id=body.cash_account_id,
        transfer_id=body.id,
        kind=bank_kind,
        amount=body.amount,
        transaction_date=body.transaction_date,
        description=(
            "Cash deposit"
            if body.direction == "deposit"
            else "Cash withdrawal"
        ),
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    try:
        db.add_all([cash_entry, bank_entry])
        db.commit()
    except Exception:
        db.rollback()
        raise

    return {"movement_id": body.id}


# ---------------------------------------------------------
# STATEMENT RECONCILIATION
# ---------------------------------------------------------

@router.post("/accounts/{aid}/reconcile")
def reconcile(
    aid: uuid.UUID,
    body: ReconciliationIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    existing = db.get(BankTransaction, body.id)

    if existing is not None:
        if (
            existing.owner_id != owner.id
            or existing.account_id != aid
            or existing.kind not in (
                "reconciliation_in",
                "reconciliation_out",
            )
        ):
            raise HTTPException(409, "Reconciliation ID already used")

        return {
            "id": existing.id,
            "duplicate": True,
        }

    account = db.scalar(
        select(Account).where(
            Account.id == aid,
            Account.owner_id == owner.id,
        )
    )

    if account is None:
        raise HTTPException(404, "Account not found")

    # Include payments, ledger entries, and legacy bank transactions.
    current_balance = account.opening_balance

    payment_query = (
        select(Payment, Obligation)
        .join(
            Obligation,
            Obligation.id == Payment.obligation_id,
        )
        .where(
            Payment.account_id == aid,
            Payment.owner_id == owner.id,
            Obligation.owner_id == owner.id,
        )
    )

    for payment, obligation in db.execute(payment_query):
        current_balance += (
            payment.amount
            if obligation.direction == "receivable"
            else -payment.amount
        )

    for entry in db.scalars(
        select(Entry).where(
            Entry.account_id == aid,
            Entry.owner_id == owner.id,
        )
    ):
        current_balance += entry.amount

    positive_kinds = {
        "money_received",
        "interest",
        "transfer_in",
        "cash_deposit",
        "reconciliation_in",
    }

    for transaction in db.scalars(
        select(BankTransaction).where(
            BankTransaction.account_id == aid,
            BankTransaction.owner_id == owner.id,
        )
    ):
        current_balance += (
            transaction.amount
            if transaction.kind in positive_kinds
            else -transaction.amount
        )

    difference = body.statement_balance - current_balance

    if difference == 0:
        return {
            "reconciled": True,
            "adjustment": Decimal("0.00"),
            "message": "Account already matches statement balance",
        }

    adjustment = BankTransaction(
        id=body.id,
        owner_id=owner.id,
        account_id=aid,
        kind=(
            "reconciliation_in"
            if difference > 0
            else "reconciliation_out"
        ),
        amount=abs(difference),
        transaction_date=body.transaction_date,
        description="Statement reconciliation adjustment",
        reference=body.reference.strip(),
        notes=body.notes.strip(),
    )

    db.add(adjustment)
    db.commit()

    return {
        "id": adjustment.id,
        "reconciled": True,
        "previous_balance": current_balance,
        "statement_balance": body.statement_balance,
        "adjustment": difference,
    }


@router.post(
    "/brokerage",
    status_code=status.HTTP_201_CREATED,
    tags=["Brokerage"],
)
def brokerage(
    body: BrokerageIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    if (body.percent is None) == (body.fixed is None):
        raise HTTPException(422, "Give either percent or fixed")

    fee = (
        body.fixed
        if body.fixed is not None
        else (
            body.deal_value * body.percent / 100
        ).quantize(Decimal("0.01"))
    )

    if fee <= 0:
        raise HTTPException(422, "Brokerage amount rounds to zero")

    due = body.due_date or (
        body.deal_date + timedelta(days=body.terms_days)
    )

    obligation_body = ObligationIn(
        direction="receivable",
        source="brokerage",
        party_name=getattr(body, body.payer),
        amount=fee,
        due_date=due,
    )

    return create_obligation(db, obligation_body, owner)


@router.get("/payments")
def history(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Payment, Obligation)
        .join(
            Obligation,
            Obligation.id == Payment.obligation_id,
        )
        .where(
            Payment.owner_id == owner.id,
            Obligation.owner_id == owner.id,
        )
        .order_by(Payment.paid_on.desc())
    )

    return [
        dict(
            id=payment.id,
            paid_on=payment.paid_on,
            party_name=obligation.party_name,
            direction=obligation.direction,
            amount=payment.amount,
            method=payment.method,
            reference=payment.reference,
        )
        for payment, obligation in db.execute(query)
    ]


# Balance sign: positive means the party owes you; negative means you owe them.
SIGN = {"receivable": 1, "payable": -1}
Kind = Literal["customer", "supplier"]


@router.get("/balances")
def balances(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    totals: dict[tuple[str, uuid.UUID], dict] = {}
    for o in db.scalars(select(Obligation).where(
        Obligation.owner_id == owner.id,
        (Obligation.customer_id.is_not(None)) | (Obligation.supplier_id.is_not(None)),
    )):
        kind, pid = ("customer", o.customer_id) if o.customer_id else ("supplier", o.supplier_id)
        row = totals.setdefault((kind, pid), dict(kind=kind, id=pid, receivable=Decimal(0), payable=Decimal(0)))
        row[o.direction] += o.amount - paid(db, o.id, owner.id)

    names = {c.id: c.name for c in db.scalars(select(Customer).where(Customer.owner_id == owner.id))}
    names |= {s.id: s.name for s in db.scalars(select(Supplier).where(Supplier.owner_id == owner.id))}
    out = []
    for row in totals.values():
        row["name"] = names.get(row["id"], "")
        row["net"] = row["receivable"] - row["payable"]
        out.append(row)
    return sorted(out, key=lambda r: r["name"].lower())


@router.get("/ledger/{kind}/{pid}")
def ledger(
    kind: Kind,
    pid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    model, column = (Customer, Obligation.customer_id) if kind == "customer" else (Supplier, Obligation.supplier_id)
    party = db.scalar(select(model).where(model.id == pid, model.owner_id == owner.id))
    if party is None:
        raise HTTPException(404, f"{kind.title()} not found")

    lines = []
    for o in db.scalars(select(Obligation).where(Obligation.owner_id == owner.id, column == pid)):
        sign = SIGN[o.direction]
        lines.append((o.raised_on, 0, dict(
            date=o.raised_on, type=o.direction, source=o.source,
            description=f"{o.direction.title()} ({o.source})", amount=sign * o.amount)))
        for p in db.scalars(select(Payment).where(Payment.obligation_id == o.id, Payment.owner_id == owner.id)):
            lines.append((p.paid_on, 1, dict(
                date=p.paid_on, type="payment", source=p.method,
                description=f"Payment ({p.method})" + (f" {p.reference}" if p.reference else ""),
                amount=-sign * p.amount)))

    balance, rows = Decimal(0), []
    for _, _, line in sorted(lines, key=lambda x: (x[0], x[1])):
        balance += line["amount"]
        rows.append(line | dict(balance=balance))
    return dict(kind=kind, id=pid, name=party.name, balance=balance, entries=rows)
