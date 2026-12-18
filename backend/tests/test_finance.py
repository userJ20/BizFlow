import os, uuid
from types import SimpleNamespace

os.environ.update(
    POSTGRES_DB="t",
    POSTGRES_USER="t",
    POSTGRES_PASSWORD="t",
    OWNER_EMAIL="pytest@example.com",
)
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool
from app.db.base import Base
from app.main import app
from app.models import Owner
from app.modules.auth.dependencies import get_current_owner
from app.modules.finance.router import get_db


def test_partial_payment_duplicate_and_overpayment(monkeypatch):
    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)

    def db():
        with Session(engine) as s: yield s

    owner_id = uuid.uuid4()
    owner = Owner(
        id=owner_id,
        google_sub="pytest-owner",
        email="pytest@example.com",
    )
    with Session(engine) as session:
        session.add(owner)
        session.commit()

    monkeypatch.setitem(app.dependency_overrides, get_db, db)
    monkeypatch.setitem(
        app.dependency_overrides,
        get_current_owner,
        lambda: SimpleNamespace(id=owner_id),
    )

    c = TestClient(app); url = "/api/finance"
    acc = c.post(url + "/accounts", json={"name": "Cash", "kind": "cash"}).json()["id"]
    deal = c.post(url + "/brokerage", json={"buyer": "A", "seller": "B", "deal_value": "100000", "percent": "1", "payer": "buyer", "deal_date": "2026-01-01", "terms_days": 30}).json()
    assert deal["due_date"] == "2026-01-31"
    pay = {"id": str(uuid.uuid4()), "account_id": acc, "amount": "400", "paid_on": "2026-01-10", "method": "cash"}
    path = f"{url}/obligations/{deal['id']}/payments"
    for _ in range(2):
        assert float(c.post(path, json=pay).json()["outstanding"]) == 600
    assert c.post(path, json={**pay, "id": str(uuid.uuid4()), "amount": "601"}).status_code == 422
    assert float(c.get(f"{url}/accounts/{acc}/book").json()["closing"]) == 400

    bank = c.post(url + "/accounts", json={"name": "Bank", "kind": "bank"}).json()["id"]
    move = {"id": str(uuid.uuid4()), "account_id": acc, "to_account_id": bank, "amount": "150",
            "entry_date": "2026-01-11", "category": "Transfer", "description": "Deposit"}
    for _ in range(2):
        assert c.post(url + "/entries", json=move).status_code == 201
    closing = lambda a: float(c.get(f"{url}/accounts/{a}/book").json()["closing"])
    assert (closing(acc), closing(bank)) == (250, 150)
    assert c.post(f"{url}/entries/{move['id']}/reverse").status_code == 201
    assert (closing(acc), closing(bank)) == (400, 0)
    assert c.post(f"{url}/entries/{move['id']}/reverse").status_code == 409


def test_ledger_links_and_balances(monkeypatch):
    from app.models.customer import Customer

    engine = create_engine("sqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine)
    owner_id, cust = uuid.uuid4(), uuid.uuid4()
    with Session(engine) as s:
        s.add(Owner(id=owner_id, google_sub="p2", email="p2@example.com"))
        s.add(Customer(id=cust, owner_id=owner_id, name="Ramesh"))
        s.commit()

    def db():
        with Session(engine) as s: yield s

    monkeypatch.setitem(app.dependency_overrides, get_db, db)
    monkeypatch.setitem(app.dependency_overrides, get_current_owner, lambda: SimpleNamespace(id=owner_id))
    c, url = TestClient(app), "/api/finance"
    acc = c.post(url + "/accounts", json={"name": "Cash", "kind": "cash"}).json()["id"]
    o = c.post(url + "/obligations", json={"direction": "receivable", "source": "trading", "customer_id": str(cust),
                                           "amount": "1000", "raised_on": "2026-01-01"}).json()
    assert o["party_name"] == "Ramesh"
    c.post(f"{url}/obligations/{o['id']}/payments", json={"id": str(uuid.uuid4()), "account_id": acc,
           "amount": "300", "paid_on": "2026-01-05", "method": "cash"})
    assert float(c.get(f"{url}/balances").json()[0]["net"]) == 700
    ledger = c.get(f"{url}/ledger/customer/{cust}").json()
    assert [float(e["balance"]) for e in ledger["entries"]] == [1000, 700]
