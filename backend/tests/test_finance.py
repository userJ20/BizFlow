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
