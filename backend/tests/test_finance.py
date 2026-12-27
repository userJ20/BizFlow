
import os
import uuid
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
    engine = create_engine(
        "sqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)

    def db():
        with Session(engine) as session:
            yield session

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

    client = TestClient(app)
    url = "/api/finance"

    account_response = client.post(
        url + "/accounts",
        json={"name": "Cash", "kind": "cash"},
    )
    assert account_response.status_code == 201
    account_id = account_response.json()["id"]

    deal_response = client.post(
        url + "/brokerage",
        json={
            "buyer": "A",
            "seller": "B",
            "deal_value": "100000",
            "percent": "1",
            "payer": "buyer",
            "deal_date": "2026-01-01",
            "terms_days": 30,
        },
    )
    assert deal_response.status_code == 201

    deal = deal_response.json()
    assert deal["due_date"] == "2026-01-31"

    payment = {
        "id": str(uuid.uuid4()),
        "account_id": account_id,
        "amount": "400",
        "paid_on": "2026-01-10",
        "method": "cash",
    }

    payment_path = f"{url}/obligations/{deal['id']}/payments"

    for _ in range(2):
        response = client.post(payment_path, json=payment)
        assert response.status_code == 200
        assert float(response.json()["outstanding"]) == 600

    overpayment = client.post(
        payment_path,
        json={
            **payment,
            "id": str(uuid.uuid4()),
            "amount": "601",
        },
    )
    assert overpayment.status_code == 422

    book = client.get(f"{url}/accounts/{account_id}/book")
    assert book.status_code == 200
    assert float(book.json()["closing"]) == 400

    # Test paired account transfers and reversals.
    bank_response = client.post(
        url + "/accounts",
        json={"name": "Bank", "kind": "bank"},
    )
    assert bank_response.status_code == 201
    bank_id = bank_response.json()["id"]

    move = {
        "id": str(uuid.uuid4()),
        "account_id": account_id,
        "to_account_id": bank_id,
        "amount": "150",
        "entry_date": "2026-01-11",
        "category": "Transfer",
        "description": "Deposit",
    }

    for _ in range(2):
        assert client.post(url + "/entries", json=move).status_code == 201

    def closing(account):
        response = client.get(f"{url}/accounts/{account}/book")
        assert response.status_code == 200
        return float(response.json()["closing"])

    assert (closing(account_id), closing(bank_id)) == (250, 150)

    assert client.post(
        f"{url}/entries/{move['id']}/reverse"
    ).status_code == 201

    assert (closing(account_id), closing(bank_id)) == (400, 0)

    assert client.post(
        f"{url}/entries/{move['id']}/reverse"
    ).status_code == 409

    app.dependency_overrides.clear()


def test_ledger_links_and_balances(monkeypatch):
    from app.models.customer import Customer

    engine = create_engine(
        "sqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    Base.metadata.create_all(engine)

    owner_id = uuid.uuid4()
    customer_id = uuid.uuid4()

    with Session(engine) as session:
        session.add(
            Owner(
                id=owner_id,
                google_sub="p2",
                email="p2@example.com",
            )
        )
        session.add(
            Customer(
                id=customer_id,
                owner_id=owner_id,
                name="Ramesh",
            )
        )
        session.commit()

    def db():
        with Session(engine) as session:
            yield session

    monkeypatch.setitem(app.dependency_overrides, get_db, db)
    monkeypatch.setitem(
        app.dependency_overrides,
        get_current_owner,
        lambda: SimpleNamespace(id=owner_id),
    )

    client = TestClient(app)
    url = "/api/finance"

    account_response = client.post(
        url + "/accounts",
        json={"name": "Cash", "kind": "cash"},
    )
    assert account_response.status_code == 201
    account_id = account_response.json()["id"]

    obligation_response = client.post(
        url + "/obligations",
        json={
            "direction": "receivable",
            "source": "trading",
            "customer_id": str(customer_id),
            "amount": "1000",
            "raised_on": "2026-01-01",
        },
    )
    assert obligation_response.status_code == 201

    obligation = obligation_response.json()
    assert obligation["party_name"] == "Ramesh"

    payment_response = client.post(
        f"{url}/obligations/{obligation['id']}/payments",
        json={
            "id": str(uuid.uuid4()),
            "account_id": account_id,
            "amount": "300",
            "paid_on": "2026-01-05",
            "method": "cash",
        },
    )
    assert payment_response.status_code == 200

    balances = client.get(f"{url}/balances")
    assert balances.status_code == 200
    assert float(balances.json()[0]["net"]) == 700

    ledger = client.get(
        f"{url}/ledger/customer/{customer_id}"
    )
    assert ledger.status_code == 200
    assert [
        float(entry["balance"])
        for entry in ledger.json()["entries"]
    ] == [1000, 700]

    app.dependency_overrides.clear()
