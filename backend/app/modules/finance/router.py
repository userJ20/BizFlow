import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import case, func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.db.session import get_db
from app.models.customer import Customer
from app.models.owner import Owner
from app.models.supplier import Supplier
from app.modules.auth.dependencies import get_current_owner
from .models import Account, AmountChange, DueDateChange, Entry, Obligation, Payment


router = APIRouter(prefix="/api/finance", tags=["Finance"])

Direction = Literal["receivable", "payable"]
Method = Literal["cash", "bank", "upi", "cheque", "other"]
ZERO = Decimal(0)


def amount_field():
    """A fresh Field per use, so fields never share one mutable FieldInfo."""
    return Field(gt=0, max_digits=14, decimal_places=2)


class Input(BaseModel):
    # Trim first, so "   " fails min_length instead of being saved blank.
    model_config = ConfigDict(str_strip_whitespace=True)


class AccountIn(Input):
    name: str = Field(min_length=1, max_length=100)
    kind: Literal["cash", "bank"]
    opening_balance: Decimal = Field(ZERO, max_digits=14, decimal_places=2)


class ObligationIn(Input):
    direction: Direction
    source: str = Field(min_length=1, max_length=30)
    party_name: str = Field("", max_length=255)  # blank when a customer/supplier is linked
    customer_id: uuid.UUID | None = None
    supplier_id: uuid.UUID | None = None
    amount: Decimal = amount_field()
    raised_on: date | None = None
    due_date: date | None = None


class PaymentIn(Input):
    id: uuid.UUID
    account_id: uuid.UUID
    amount: Decimal = amount_field()
    paid_on: date
    method: Method
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=500)
    new_due_date: date | None = None


class DueDateIn(Input):
    new_due_date: date
    reason: str = Field("", max_length=255)


class EntryIn(Input):
    id: uuid.UUID  # client-generated: blocks duplicates
    account_id: uuid.UUID
    amount: Decimal = Field(max_digits=14, decimal_places=2)
    entry_date: date
    category: str = Field(min_length=1, max_length=50)
    description: str = Field(min_length=1, max_length=500)
    to_account_id: uuid.UUID | None = None  # set for a transfer


# ---------------------------------------------------------------- helpers


def paid_totals(db: Session, owner_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
    """Total paid per obligation, in one query."""
    rows = db.execute(
        select(Payment.obligation_id, func.sum(Payment.amount))
        .where(Payment.owner_id == owner_id)
        .group_by(Payment.obligation_id)
    )
    return {oid: total for oid, total in rows}


def reminder(due: date | None, today: date):
    if due is None:
        return None

    days = (due - today).days

    if days < 0:
        return "overdue"

    return f"due_in_{days}" if days in (10, 7, 3, 1, 0) else None


def view(obligation: Obligation, done: Decimal | None, today: date | None = None):
    done = done or ZERO
    today = today or date.today()
    left = obligation.amount - done

    payment_status = "cancelled" if obligation.cancelled_at else "paid" if left <= 0 else "partial" if done else "pending"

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
        outstanding=ZERO if obligation.cancelled_at else max(left, ZERO),
        status=payment_status,
        original_due=obligation.original_due,
        due_date=obligation.due_date,
        deal_id=obligation.deal_id,
        leg=obligation.leg,
        route=obligation.route,
        cancelled=obligation.cancelled_at is not None,
        reminder=reminder(obligation.due_date, today) if left > 0 and not obligation.cancelled_at else None,
    )


def owned_obligation(db: Session, oid: uuid.UUID, owner_id: uuid.UUID, lock: bool = False) -> Obligation:
    query = select(Obligation).where(Obligation.id == oid, Obligation.owner_id == owner_id)
    if lock:
        query = query.with_for_update()
    obligation = db.scalar(query)
    if obligation is None:
        raise HTTPException(404, "Obligation not found")
    return obligation


def open_obligation(db: Session, oid: uuid.UUID, owner_id: uuid.UUID) -> Obligation:
    """Locked obligation that is still live (not cancelled)."""
    obligation = owned_obligation(db, oid, owner_id, lock=True)
    if obligation.cancelled_at is not None:
        raise HTTPException(409, "This item was cancelled")
    return obligation


def owned_account(db: Session, aid: uuid.UUID, owner_id: uuid.UUID) -> Account:
    account = db.scalar(select(Account).where(Account.id == aid, Account.owner_id == owner_id))
    if account is None:
        raise HTTPException(404, "Account not found")
    return account


def account_balances(db: Session, owner_id: uuid.UUID) -> dict[uuid.UUID, Decimal]:
    """Current balance of every account: opening + entries + signed payments."""
    balances = {
        a.id: a.opening_balance
        for a in db.scalars(select(Account).where(Account.owner_id == owner_id))
    }
    for aid, total in db.execute(
        select(Entry.account_id, func.sum(Entry.amount))
        .where(Entry.owner_id == owner_id)
        .group_by(Entry.account_id)
    ):
        balances[aid] += total
    signed = case((Obligation.direction == "receivable", Payment.amount), else_=-Payment.amount)
    for aid, total in db.execute(
        select(Payment.account_id, func.sum(signed))
        .join(Obligation, Obligation.id == Payment.obligation_id)
        .where(Payment.owner_id == owner_id)
        .group_by(Payment.account_id)
    ):
        balances[aid] += total
    return balances


def add_obligation(
    db: Session,
    body: ObligationIn,
    owner: Owner,
) -> Obligation:
    """Create an obligation inside the caller's transaction without committing."""
    if body.customer_id and body.supplier_id:
        raise HTTPException(422, "Link a customer or a supplier, not both")

    linked = None
    for model, pid in ((Customer, body.customer_id), (Supplier, body.supplier_id)):
        if pid:
            linked = db.scalar(
                select(model).where(model.id == pid, model.owner_id == owner.id)
            )
            if linked is None:
                raise HTTPException(404, f"{model.__name__} not found")

    name = linked.name if linked else body.party_name
    if not name:
        raise HTTPException(422, "Give a party name or link a customer or supplier")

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


def create_obligation(db: Session, body: ObligationIn, owner: Owner):
    """Create and commit an obligation for standalone API requests."""
    row = add_obligation(db, body, owner)
    db.commit()
    db.refresh(row)
    return view(row, ZERO)



# --------------------------------------------------------------- accounts


@router.post("/accounts", status_code=status.HTTP_201_CREATED)
def add_account(
    body: AccountIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    row = Account(
        owner_id=owner.id,
        name=body.name,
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
    balances = account_balances(db, owner.id)
    rows = db.scalars(select(Account).where(Account.owner_id == owner.id).order_by(Account.name))
    return [
        dict(id=a.id, name=a.name, kind=a.kind, balance=balances.get(a.id, a.opening_balance))
        for a in rows
    ]


@router.get("/accounts/{aid}/book")
def book(
    aid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Cash Book or Bank Book, depending on the account kind."""

    account = owned_account(db, aid, owner.id)

    moves = [
        dict(entry_id=None, date=p.paid_on, party=o.party_name, source=o.source,
             amount=p.amount if o.direction == "receivable" else -p.amount,
             reference=p.reference)
        for p, o in db.execute(
            select(Payment, Obligation)
            .join(Obligation, Obligation.id == Payment.obligation_id)
            .where(Payment.account_id == aid, Payment.owner_id == owner.id)
            .order_by(Payment.paid_on, Payment.id)
        )
    ]
    entries = db.scalars(
        select(Entry)
        .where(Entry.account_id == aid, Entry.owner_id == owner.id)
        .order_by(Entry.entry_date, Entry.created_at, Entry.id)
    )
    reversed_ids = set(db.scalars(select(Entry.reverses_id).where(
        Entry.owner_id == owner.id, Entry.reverses_id.is_not(None))))
    moves += [
        dict(entry_id=e.id, date=e.entry_date, party=e.description, source=e.category,
             amount=e.amount, reference="",
             reversible=e.reverses_id is None and e.id not in reversed_ids)
        for e in entries
    ]

    moves.sort(key=lambda m: m["date"])  # stable: same-day rows keep their order
    balance = account.opening_balance
    for row in moves:
        balance += row["amount"]
        row["balance"] = balance

    return dict(
        account=account.name,
        kind=account.kind,
        opening=account.opening_balance,
        closing=balance,
        entries=moves,
    )


# ---------------------------------------------------------------- entries


@router.post("/entries", status_code=status.HTTP_201_CREATED)
def add_entry(
    body: EntryIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    def same_as_saved(old: Entry) -> bool:
        return (old.owner_id == owner.id and old.account_id == body.account_id
                and abs(old.amount) == abs(body.amount))

    old = db.get(Entry, body.id)
    if old is not None:
        if not same_as_saved(old):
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
    try:
        db.commit()
    except IntegrityError:
        # A parallel request with the same ID won the race: treat it as a retry.
        db.rollback()
        old = db.get(Entry, body.id)
        if old is not None and same_as_saved(old):
            return {"id": old.id}
        raise HTTPException(409, "Entry ID already used")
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


# ------------------------------------------------------------ obligations


@router.post("/obligations", status_code=status.HTTP_201_CREATED)
def add_obligation_endpoint(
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
    open_only: bool = False,
    include_cancelled: bool = False,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Obligation)
        .where(Obligation.owner_id == owner.id)
        .order_by(Obligation.due_date.asc().nulls_last(), Obligation.raised_on, Obligation.id)
    )

    if not include_cancelled:
        query = query.where(Obligation.cancelled_at.is_(None))
    if direction:
        query = query.where(Obligation.direction == direction)
    if source:
        query = query.where(Obligation.source == source)
    if customer_id:
        query = query.where(Obligation.customer_id == customer_id)
    if supplier_id:
        query = query.where(Obligation.supplier_id == supplier_id)

    done, today = paid_totals(db, owner.id), date.today()
    result = [view(o, done.get(o.id), today) for o in db.scalars(query)]
    return [r for r in result if r["outstanding"] > 0] if open_only else result


@router.post("/obligations/{oid}/payments")
def pay(
    oid: uuid.UUID,
    body: PaymentIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    # The row lock makes two simultaneous payments on one obligation take turns,
    # so they can never add up to more than the amount owed.
    obligation = open_obligation(db, oid, owner.id)

    # The payment ID is globally unique and client-generated.
    old_payment = db.get(Payment, body.id)

    if old_payment is not None:
        if (
            old_payment.owner_id != owner.id
            or old_payment.obligation_id != oid
            or old_payment.amount != body.amount
            or old_payment.account_id != body.account_id
        ):
            raise HTTPException(409, "Payment ID already used")
        return view(obligation, paid_totals(db, owner.id).get(oid))

    account = owned_account(db, body.account_id, owner.id)

    if (body.method == "cash") != (account.kind == "cash"):
        raise HTTPException(422, "Cash payments use a cash account; other methods use a bank account")

    done = paid_totals(db, owner.id).get(oid, ZERO)

    if body.amount > obligation.amount - done:
        raise HTTPException(422, "Exceeds outstanding amount")

    db.add(Payment(
        id=body.id,
        owner_id=owner.id,
        obligation_id=oid,
        account_id=body.account_id,
        amount=body.amount,
        paid_on=body.paid_on,
        method=body.method,
        reference=body.reference,
        notes=body.notes,
    ))

    if body.new_due_date and body.new_due_date != obligation.due_date:
        db.add(DueDateChange(
            obligation_id=oid,
            old_date=obligation.due_date,
            new_date=body.new_due_date,
            reason="Revised with a payment",
            changed_at=datetime.now(),
        ))
        obligation.due_date = body.new_due_date

    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "Payment ID already used")
    db.refresh(obligation)

    return view(obligation, done + body.amount)


@router.post("/obligations/{oid}/due-date")
def revise_due_date(
    oid: uuid.UUID,
    body: DueDateIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Move a due date without a payment. The old date stays in the history."""
    obligation = open_obligation(db, oid, owner.id)
    done = paid_totals(db, owner.id).get(oid, ZERO)

    if obligation.amount - done <= 0:
        raise HTTPException(422, "A fully paid item has no due date to revise")
    if body.new_due_date == obligation.due_date:
        raise HTTPException(422, "That is already the due date")

    db.add(DueDateChange(
        obligation_id=oid,
        old_date=obligation.due_date,
        new_date=body.new_due_date,
        reason=body.reason or None,
        changed_at=datetime.now(),
    ))
    obligation.due_date = body.new_due_date
    db.commit()
    db.refresh(obligation)

    return view(obligation, done)


class AmountIn(Input):
    new_amount: Decimal = amount_field()
    reason: str = Field(min_length=1, max_length=255)


@router.post("/obligations/{oid}/amount")
def adjust_amount(
    oid: uuid.UUID,
    body: AmountIn,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Correct or waive part of an amount. It can never drop below what is already paid."""
    obligation = open_obligation(db, oid, owner.id)
    done = paid_totals(db, owner.id).get(oid, ZERO)

    if body.new_amount == obligation.amount:
        raise HTTPException(422, "That is already the amount")
    if body.new_amount < done:
        raise HTTPException(422, "The amount cannot be less than what has already been paid")

    db.add(AmountChange(
        obligation_id=oid,
        old_amount=obligation.amount,
        new_amount=body.new_amount,
        reason=body.reason,
        changed_at=datetime.now(),
    ))
    obligation.amount = body.new_amount
    db.commit()
    db.refresh(obligation)

    return view(obligation, done)


@router.get("/obligations/{oid}/history")
def obligation_history(
    oid: uuid.UUID,
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    obligation = owned_obligation(db, oid, owner.id)
    pairs = list(db.execute(
        select(Payment, Account.name)
        .join(Account, Account.id == Payment.account_id)
        .where(Payment.obligation_id == oid, Payment.owner_id == owner.id)
        .order_by(Payment.paid_on, Payment.id)
    ))
    changes = db.scalars(
        select(DueDateChange)
        .where(DueDateChange.obligation_id == oid)
        .order_by(DueDateChange.changed_at, DueDateChange.id)
    )
    amount_changes = db.scalars(
        select(AmountChange)
        .where(AmountChange.obligation_id == oid)
        .order_by(AmountChange.changed_at, AmountChange.id)
    )
    paid_so_far = sum((p.amount for p, _ in pairs), ZERO)
    return dict(
        obligation=view(obligation, paid_so_far),
        payments=[
            dict(id=p.id, paid_on=p.paid_on, amount=p.amount, method=p.method,
                 account=name, reference=p.reference, notes=p.notes)
            for p, name in pairs
        ],
        due_date_changes=[
            dict(old_date=c.old_date, new_date=c.new_date, reason=c.reason, changed_at=c.changed_at)
            for c in changes
        ],
        amount_changes=[
            dict(old_amount=a.old_amount, new_amount=a.new_amount, reason=a.reason, changed_at=a.changed_at)
            for a in amount_changes
        ],
    )


@router.get("/payments")
def history(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    query = (
        select(Payment, Obligation)
        .join(Obligation, Obligation.id == Payment.obligation_id)
        .where(Payment.owner_id == owner.id, Obligation.owner_id == owner.id)
        .order_by(Payment.paid_on.desc(), Payment.id)
    )

    return [
        dict(
            id=payment.id,
            obligation_id=obligation.id,
            account_id=payment.account_id,
            paid_on=payment.paid_on,
            party_name=obligation.party_name,
            direction=obligation.direction,
            source=obligation.source,
            amount=payment.amount,
            method=payment.method,
            reference=payment.reference,
        )
        for payment, obligation in db.execute(query)
    ]


# ------------------------------------------------------ summary, balances, ledger

# Balance sign: positive means the party owes you; negative means you owe them.
SIGN = {"receivable": 1, "payable": -1}
Kind = Literal["customer", "supplier"]


@router.get("/summary")
def summary(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    """Headline figures for the Dashboard and Financial Reports."""
    today, done = date.today(), paid_totals(db, owner.id)
    out = {d: dict(outstanding=ZERO, overdue=ZERO, open_count=0, overdue_count=0)
           for d in ("receivable", "payable")}
    brokerage_total = dict(earned=ZERO, received=ZERO)

    for o in db.scalars(select(Obligation).where(
        Obligation.owner_id == owner.id, Obligation.cancelled_at.is_(None))):
        paid_amount = done.get(o.id, ZERO)
        left = o.amount - paid_amount
        if o.source == "brokerage" and o.direction == "receivable":
            brokerage_total["earned"] += o.amount
            brokerage_total["received"] += paid_amount
        if left <= 0:
            continue
        bucket = out[o.direction]
        bucket["outstanding"] += left
        bucket["open_count"] += 1
        if o.due_date and o.due_date < today:
            bucket["overdue"] += left
            bucket["overdue_count"] += 1

    balances = account_balances(db, owner.id)
    accounts_list = [
        dict(id=a.id, name=a.name, kind=a.kind, balance=balances[a.id])
        for a in db.scalars(select(Account).where(Account.owner_id == owner.id).order_by(Account.name))
    ]
    return dict(
        as_of=today,
        receivable=out["receivable"],
        payable=out["payable"],
        brokerage=dict(
            earned=brokerage_total["earned"],
            received=brokerage_total["received"],
            outstanding=brokerage_total["earned"] - brokerage_total["received"],
        ),
        cash_total=sum((a["balance"] for a in accounts_list if a["kind"] == "cash"), ZERO),
        bank_total=sum((a["balance"] for a in accounts_list if a["kind"] == "bank"), ZERO),
        accounts=accounts_list,
    )


@router.get("/balances")
def balances(
    db: Session = Depends(get_db),
    owner: Owner = Depends(get_current_owner),
):
    done = paid_totals(db, owner.id)
    totals: dict[tuple[str, uuid.UUID], dict] = {}
    for o in db.scalars(select(Obligation).where(
        Obligation.owner_id == owner.id,
        Obligation.cancelled_at.is_(None),
        (Obligation.customer_id.is_not(None)) | (Obligation.supplier_id.is_not(None)),
    )):
        kind, pid = ("customer", o.customer_id) if o.customer_id else ("supplier", o.supplier_id)
        row = totals.setdefault((kind, pid), dict(kind=kind, id=pid, receivable=ZERO, payable=ZERO))
        row[o.direction] += o.amount - done.get(o.id, ZERO)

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

    items = db.scalars(select(Obligation).where(
        Obligation.owner_id == owner.id, column == pid, Obligation.cancelled_at.is_(None))).all()
    by_id = {o.id: o for o in items}
    payments = db.scalars(
        select(Payment).where(Payment.owner_id == owner.id, Payment.obligation_id.in_(list(by_id)))
    ).all() if by_id else []

    lines = []
    for o in items:
        sign = SIGN[o.direction]
        lines.append((o.raised_on, 0, str(o.id), dict(
            date=o.raised_on, type=o.direction, source=o.source,
            description=f"{o.direction.title()} ({o.source})", amount=sign * o.amount)))
    for p in payments:
        sign = SIGN[by_id[p.obligation_id].direction]
        lines.append((p.paid_on, 1, str(p.id), dict(
            date=p.paid_on, type="payment", source=p.method,
            description=f"Payment ({p.method})" + (f" {p.reference}" if p.reference else ""),
            amount=-sign * p.amount)))

    balance, rows = ZERO, []
    for _, _, _, line in sorted(lines, key=lambda x: x[:3]):
        balance += line["amount"]
        rows.append(line | dict(balance=balance))
    return dict(kind=kind, id=pid, name=party.name, balance=balance, entries=rows)

