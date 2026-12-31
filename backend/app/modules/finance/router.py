
import uuid
from datetime import date, timedelta
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, status
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.idempotency import get_idempotent_response, save_idempotent_response
from app.db.session import get_db
from app.platform.compat import get_compatible_db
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
from app.modules.brokerage.models import BrokerageDeal
from app.modules.trading.models import DirectTradingPurchase, DirectTradingSale
from app.modules.jewellery.models import JewelleryPurchase, JewellerySale
from app.modules.other_profits.models import InvestmentEntry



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
    currency: Literal["INR", "USD"] = "INR"
    exchange_rate: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=4)
    foreign_amount: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=2)


class PaymentIn(Input):
    id: uuid.UUID
    account_id: uuid.UUID
    amount: Decimal = Amount
    paid_on: date
    method: str = Field(min_length=1, max_length=30)
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)
    currency: Literal["INR", "USD"] | None = None
    exchange_rate: Decimal | None = Field(None, gt=0, max_digits=14, decimal_places=4)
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
        currency=obligation.currency,
        exchange_rate=obligation.exchange_rate,
        foreign_amount=obligation.foreign_amount,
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
        currency=body.currency,
        exchange_rate=body.exchange_rate if body.currency == "USD" else None,
        foreign_amount=body.foreign_amount if body.currency == "USD" else None,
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
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/finance/accounts",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    row = Account(
        owner_id=owner.id,
        name=body.name.strip(),
        kind=body.kind,
        opening_balance=body.opening_balance,
    )

    db.add(row)
    db.flush()
    result_body = {"id": row.id}
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/finance/accounts",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body=result_body,
    )
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this name already exists")
    db.refresh(row)

    return result_body


@router.get("/accounts")
def accounts(
    db: Session = Depends(get_compatible_db),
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
    x_idempotency_key: str | None = Header(default=None, alias="X-Idempotency-Key"),
    db: Session = Depends(get_compatible_db),
    owner: Owner = Depends(get_current_owner),
):
    cached = get_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/finance/obligations",
        idempotency_key=x_idempotency_key,
    )
    if cached is not None:
        return JSONResponse(status_code=cached[0], content=cached[1])

    result = create_obligation(db, body, owner)
    save_idempotent_response(
        db,
        owner_id=str(owner.id),
        method="POST",
        path="/api/finance/obligations",
        idempotency_key=x_idempotency_key,
        status_code=status.HTTP_201_CREATED,
        response_body=result if isinstance(result, dict) else {"id": str(getattr(result, "id", ""))},
    )
    db.commit()
    return result


@router.get("/obligations")
def obligations(
    direction: Direction | None = None,
    source: str | None = None,
    customer_id: uuid.UUID | None = None,
    supplier_id: uuid.UUID | None = None,
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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

    payment_currency = body.currency or obligation.currency or "INR"
    if payment_currency == "USD" and not body.exchange_rate:
        raise HTTPException(422, "A USD payment requires an exchange rate")
    inr_amount = (body.amount * body.exchange_rate).quantize(Decimal("0.01")) if payment_currency == "USD" else body.amount
    foreign_amount = body.amount if payment_currency == "USD" else None

    if old_payment is not None:
        if (
            old_payment.owner_id != owner.id
            or old_payment.obligation_id != oid
            or old_payment.amount != inr_amount
            or old_payment.account_id != body.account_id
            or old_payment.currency != payment_currency
            or old_payment.exchange_rate != (body.exchange_rate if payment_currency == "USD" else None)
            or old_payment.foreign_amount != foreign_amount
        ):
            raise HTTPException(409, detail={
                "code": "payment_conflict",
                "transaction_id": str(body.id),
                "reason": "The transaction ID already belongs to a different server-side payment.",
                "local_transaction": {"amount": str(body.amount), "currency": payment_currency, "exchange_rate": str(body.exchange_rate) if body.exchange_rate else None, "account_id": str(body.account_id)},
                "server_transaction": {"amount": str(old_payment.foreign_amount or old_payment.amount), "currency": old_payment.currency, "exchange_rate": str(old_payment.exchange_rate) if old_payment.exchange_rate else None, "account_id": str(old_payment.account_id), "created_at": None},
            })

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

    if inr_amount > outstanding:
        raise HTTPException(422, "Exceeds outstanding amount")

    payment = Payment(
        id=body.id,
        owner_id=owner.id,
        obligation_id=oid,
        account_id=body.account_id,
        amount=inr_amount,
        currency=payment_currency,
        exchange_rate=body.exchange_rate if payment_currency == "USD" else None,
        foreign_amount=foreign_amount,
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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
            currency=payment.currency,
            exchange_rate=payment.exchange_rate,
            foreign_amount=payment.foreign_amount,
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
    db: Session = Depends(get_compatible_db),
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
    db: Session = Depends(get_compatible_db),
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


@router.get("/dashboard")
def dashboard(start: date | None = None, end: date | None = None, db: Session = Depends(get_compatible_db), owner: Owner = Depends(get_current_owner)):
    """Owner-scoped dashboard aggregates; monetary totals are canonical INR."""
    if start and end and start > end:
        raise HTTPException(422, "start must not be after end")
    oq = select(Obligation).where(Obligation.owner_id == owner.id)
    pq = select(Payment, Obligation).join(Obligation, Obligation.id == Payment.obligation_id).where(Payment.owner_id == owner.id, Obligation.owner_id == owner.id)
    if start:
        oq = oq.where(Obligation.raised_on >= start); pq = pq.where(Payment.paid_on >= start)
    if end:
        oq = oq.where(Obligation.raised_on <= end); pq = pq.where(Payment.paid_on <= end)
    obs = list(db.scalars(oq)); pay_rows = list(db.execute(pq))
    paid_by = {oid: total for oid, total in db.execute(select(Payment.obligation_id, func.coalesce(func.sum(Payment.amount), 0)).where(Payment.owner_id == owner.id).group_by(Payment.obligation_id))}
    paid_by = {o.id: paid_by.get(o.id, Decimal(0)) for o in obs}
    receivables = sum((o.amount - paid_by[o.id] for o in obs if o.direction == "receivable"), Decimal(0))
    payables = sum((o.amount - paid_by[o.id] for o in obs if o.direction == "payable"), Decimal(0))
    received = sum((p.amount for p, o in pay_rows if o.direction == "receivable"), Decimal(0))
    paid_out = sum((p.amount for p, o in pay_rows if o.direction == "payable"), Decimal(0))
    monthly = {}
    for p, o in pay_rows:
        row = monthly.setdefault(p.paid_on.strftime("%Y-%m"), {"received": Decimal(0), "paid": Decimal(0)})
        row["received" if o.direction == "receivable" else "paid"] += p.amount
    brokerage_q = select(BrokerageDeal).where(BrokerageDeal.owner_id == owner.id, BrokerageDeal.status == "confirmed")
    if start: brokerage_q = brokerage_q.where(BrokerageDeal.deal_date >= start)
    if end: brokerage_q = brokerage_q.where(BrokerageDeal.deal_date <= end)
    brokerage = list(db.scalars(brokerage_q))
    def in_range(value) -> bool:
        try:
            current = value if isinstance(value, date) else date.fromisoformat(str(value)[:10])
        except (TypeError, ValueError):
            return False
        return (start is None or current >= start) and (end is None or current <= end)

    account_balances = []
    for account in db.scalars(select(Account).where(Account.owner_id == owner.id)):
        payment_total = db.scalar(select(func.coalesce(func.sum(case((Obligation.direction == "receivable", Payment.amount), else_=-Payment.amount)), 0)).join(Obligation, Obligation.id == Payment.obligation_id).where(Payment.account_id == account.id, Payment.owner_id == owner.id)) or Decimal(0)
        entry_total = db.scalar(select(func.coalesce(func.sum(Entry.amount), 0)).where(Entry.account_id == account.id, Entry.owner_id == owner.id)) or Decimal(0)
        account_balances.append({"id": account.id, "name": account.name, "kind": account.kind, "balance": account.opening_balance + payment_total + entry_total})
    cash_balance = sum((a["balance"] for a in account_balances if a["kind"] == "cash"), Decimal(0))
    bank_balance = sum((a["balance"] for a in account_balances if a["kind"] == "bank"), Decimal(0))
    trading_sales = [r for r in db.scalars(select(DirectTradingSale).where(DirectTradingSale.owner_id == owner.id)) if in_range(r.date)]
    trading_value = sum((r.carats * r.rate for r in trading_sales), Decimal(0))
    jewellery_purchases = [r for r in db.scalars(select(JewelleryPurchase).where(JewelleryPurchase.owner_id == owner.id)) if in_range(r.date)]
    jewellery_sales = [r for r in db.scalars(select(JewellerySale).where(JewellerySale.owner_id == owner.id)) if in_range(r.sale_date)]
    investment_entries = [r for r in db.scalars(select(InvestmentEntry).where(InvestmentEntry.owner_id == owner.id)) if in_range(r.date)]
    jewellery_value = sum((r.selling_price for r in jewellery_sales), Decimal(0)) + sum((r.total for r in jewellery_purchases), Decimal(0))
    other_profit = sum((r.amount for r in investment_entries if any(word in r.entry_type.lower() for word in ("profit", "interest", "rent"))), Decimal(0))

    def month(value) -> str:
        return str(value)[:7]

    def add_series(target, key, value, when, **extra):
        if in_range(when):
            row = target.setdefault(month(when), {"receivables": Decimal(0), "payables": Decimal(0), "outstanding": Decimal(0), "trading": Decimal(0), "brokerage": Decimal(0), "jewellery": Decimal(0), "other_profits": Decimal(0), "received": Decimal(0), "paid": Decimal(0), "cash_in": Decimal(0), "cash_out": Decimal(0), "bank_in": Decimal(0), "bank_out": Decimal(0), "usd_foreign": Decimal(0), "usd_inr": Decimal(0), "inr": Decimal(0)})
            row[key] += value
            for name, amount in extra.items():
                row[name] += amount

    chart_series = {}
    for obligation in obs:
        outstanding_amount = obligation.amount - paid_by[obligation.id]
        add_series(chart_series, "receivables" if obligation.direction == "receivable" else "payables", outstanding_amount, obligation.raised_on, outstanding=outstanding_amount)
    for deal in brokerage:
        add_series(chart_series, "brokerage", deal.inr_brokerage_amount, deal.deal_date)
    for sale in db.scalars(select(DirectTradingSale).where(DirectTradingSale.owner_id == owner.id)):
        add_series(chart_series, "trading", sale.carats * sale.rate, sale.date)
    for sale in db.scalars(select(JewellerySale).where(JewellerySale.owner_id == owner.id)):
        add_series(chart_series, "jewellery", sale.selling_price, sale.sale_date)
    for purchase in db.scalars(select(JewelleryPurchase).where(JewelleryPurchase.owner_id == owner.id)):
        add_series(chart_series, "jewellery", purchase.total, purchase.date)
    for entry in investment_entries:
        if any(word in entry.entry_type.lower() for word in ("profit", "interest", "rent")):
            add_series(chart_series, "other_profits", entry.amount, entry.date)
    account_kind = {account.id: account.kind for account in db.scalars(select(Account).where(Account.owner_id == owner.id))}
    for payment, obligation in pay_rows:
        add_series(chart_series, "received" if obligation.direction == "receivable" else "paid", payment.amount, payment.paid_on, cash_in=payment.amount if obligation.direction == "receivable" else Decimal(0), cash_out=payment.amount if obligation.direction == "payable" else Decimal(0), usd_foreign=payment.foreign_amount or Decimal(0) if payment.currency == "USD" else Decimal(0), usd_inr=payment.amount if payment.currency == "USD" else Decimal(0), inr=payment.amount if payment.currency == "INR" else Decimal(0))
    for entry in db.scalars(select(Entry).where(Entry.owner_id == owner.id)):
        if in_range(entry.entry_date) and entry.category.lower() not in {"transfer", "internal transfer"}:
            add_series(chart_series, "cash_in" if entry.amount >= 0 else "cash_out", Decimal(0), entry.entry_date)
            row = chart_series[month(entry.entry_date)]
            row["cash_in" if entry.amount >= 0 else "cash_out"] += abs(entry.amount) if entry.amount else Decimal(0)
            row["bank_in" if account_kind.get(entry.account_id) == "bank" and entry.amount >= 0 else "bank_out" if account_kind.get(entry.account_id) == "bank" else "cash_in" if entry.amount >= 0 else "cash_out"] += abs(entry.amount) if entry.amount else Decimal(0)
    for transaction in db.scalars(select(BankTransaction).where(BankTransaction.owner_id == owner.id)):
        if in_range(transaction.transaction_date):
            positive = transaction.kind in {"money_received", "interest", "transfer_in", "cash_deposit", "reconciliation_in"}
            row = chart_series.setdefault(month(transaction.transaction_date), {"receivables": Decimal(0), "payables": Decimal(0), "outstanding": Decimal(0), "trading": Decimal(0), "brokerage": Decimal(0), "jewellery": Decimal(0), "other_profits": Decimal(0), "received": Decimal(0), "paid": Decimal(0), "cash_in": Decimal(0), "cash_out": Decimal(0), "bank_in": Decimal(0), "bank_out": Decimal(0), "usd_foreign": Decimal(0), "usd_inr": Decimal(0), "inr": Decimal(0)})
            row["bank_in" if positive else "bank_out"] += transaction.amount

    def serialise(value):
        return float(value) if isinstance(value, Decimal) else value

    return {"currency": "INR", "range": {"start": start, "end": end}, "cards": {
        "brokerage": sum((d.inr_brokerage_amount for d in brokerage), Decimal(0)), "trading": trading_value, "jewellery": jewellery_value, "other_profits": other_profit, "receivables": receivables,
        "payables": payables, "outstanding": receivables + payables, "received": received, "paid": paid_out,
        "net_cash_flow": received - paid_out, "cash_balance": cash_balance, "bank_balance": bank_balance,
        "partial_obligations": sum(1 for o in obs if 0 < paid_by[o.id] < o.amount),
        "overdue_obligations": sum(1 for o in obs if o.due_date and o.due_date < date.today() and paid_by[o.id] < o.amount),
    }, "account_balances": account_balances, "currency_totals": {"INR": sum((p.amount for p, _ in pay_rows if p.currency == "INR"), Decimal(0)), "USD": sum((p.foreign_amount or 0 for p, _ in pay_rows if p.currency == "USD"), Decimal(0)), "USD_inr": sum((p.amount for p, _ in pay_rows if p.currency == "USD"), Decimal(0))}, "monthly": [{"month": k, **v} for k, v in sorted(monthly.items())], "series": [{"month": k, **{name: serialise(amount) for name, amount in values.items()}} for k, values in sorted(chart_series.items())]}
