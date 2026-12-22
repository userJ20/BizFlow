
from decimal import Decimal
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


def setup_client(monkeypatch):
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
        google_sub=f"trading-test-{owner_id}",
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

    return TestClient(app), owner_id, engine


def test_own_stock_batch_sale_and_reconciliation(monkeypatch):
    client, _, _ = setup_client(monkeypatch)

    created = client.post(
        "/api/trading/batches",
        json={
            "id": str(uuid.uuid4()),
            "batch_no": "BATCH-001",
            "supplier": "Supplier A",
            "original_carats": "100.000",
        },
    )
    assert created.status_code == 201
    batch = created.json()
    batch_id = batch["id"]

    assert float(batch["available_carats"]) == 100
    assert batch["weight_loss"] is None
    assert batch["discrepancy_status"] == "not_reconciled"

    sale_id = str(uuid.uuid4())
    sale = client.post(
        f"/api/trading/batches/{batch_id}/sales",
        json={
            "id": sale_id,
            "customer": "Customer A",
            "carats": "30.000",
        },
    )
    assert sale.status_code == 201
    assert float(sale.json()["available_carats"]) == 70
    assert len(sale.json()["sales"]) == 1

    replay = client.post(
        f"/api/trading/batches/{batch_id}/sales",
        json={
            "id": sale_id,
            "customer": "Customer A",
            "carats": "30.000",
        },
    )
    assert replay.status_code == 201
    assert len(replay.json()["sales"]) == 1

    reconciliation = client.post(
        f"/api/trading/batches/{batch_id}/reconcile",
        json={"physical_carats": "65.000"},
    )
    assert reconciliation.status_code == 200
    assert float(reconciliation.json()["available_carats"]) == 65
    assert float(reconciliation.json()["weight_loss"]) == 5
    assert float(reconciliation.json()["reconciliation_weight_loss"]) == 5

    next_sale = client.post(
        f"/api/trading/batches/{batch_id}/sales",
        json={
            "id": str(uuid.uuid4()),
            "customer": "Customer B",
            "carats": "10.000",
        },
    )
    assert next_sale.status_code == 201
    assert float(next_sale.json()["available_carats"]) == 55
    assert float(next_sale.json()["weight_loss"]) == 5


def test_sale_cannot_exceed_available_stock(monkeypatch):
    client, _, _ = setup_client(monkeypatch)

    batch = client.post(
        "/api/trading/batches",
        json={
            "batch_no": "BATCH-002",
            "supplier": "Supplier B",
            "original_carats": "50.000",
        },
    ).json()

    response = client.post(
        f"/api/trading/batches/{batch['id']}/sales",
        json={
            "customer": "Customer A",
            "carats": "51.000",
        },
    )

    assert response.status_code == 422


def test_duplicate_batch_number_is_rejected(monkeypatch):
    client, _, _ = setup_client(monkeypatch)

    payload = {
        "batch_no": "BATCH-DUP",
        "supplier": "Supplier A",
        "original_carats": "20.000",
    }

    assert client.post("/api/trading/batches", json=payload).status_code == 201
    assert client.post("/api/trading/batches", json=payload).status_code == 409


def test_owner_cannot_access_another_owners_batch(monkeypatch):
    client, owner_id, engine = setup_client(monkeypatch)

    other_owner_id = uuid.uuid4()
    other_batch_id = uuid.uuid4()

    with Session(engine) as session:
        session.add(
            Owner(
                id=other_owner_id,
                google_sub=f"other-owner-{other_owner_id}",
                email="other@example.com",
            )
        )
        session.commit()

    from app.modules.trading.models import StockBatch

    with Session(engine) as session:
        session.add(
            StockBatch(
                id=other_batch_id,
                owner_id=other_owner_id,
                batch_no="OTHER-001",
                supplier="Other Supplier",
                original_carats="40.000",
            )
        )
        session.commit()

    response = client.post(
        f"/api/trading/batches/{other_batch_id}/sales",
        json={
            "customer": "Customer A",
            "carats": "5.000",
        },
    )

    assert response.status_code == 404

    listing = client.get("/api/trading/batches")
    assert listing.status_code == 200
    assert all(batch["id"] != str(other_batch_id) for batch in listing.json())

def test_dynamic_cp_weight_loss_and_immutable_rate(monkeypatch):
    client, _, _ = setup_client(monkeypatch)
    # Purchase 500 CTS at 100
    b = client.post(
        "/api/trading/batches",
        json={
            "batch_no": "B-001",
            "supplier": "Shah Diamonds",
            "original_carats": "500.000",
            "purchase_rate": "100.00",
            "desired_additional_profit_per_carat": "10.00",
        },
    )
    assert b.status_code == 201
    batch_id = b.json()["id"]

    # Sell 300 CTS at 125 -> profit 7500, remaining 200, revised CP 62.50, suggested 72.50
    s1 = client.post(
        f"/api/trading/batches/{batch_id}/sales",
        json={"customer": "Mehta Jewellers", "carats": "300.000", "selling_rate": "125.00"},
    )
    assert s1.status_code == 201
    data = s1.json()
    assert Decimal(str(data["remaining_carats"])) == Decimal("200.000")
    assert Decimal(str(data["cumulative_profit"])) == Decimal("7500.00")
    assert Decimal(str(data["revised_cost_price_per_carat"])) == Decimal("62.50")
    assert Decimal(str(data["suggested_selling_rate"])) == Decimal("72.50")

    # Original purchase rate cannot be overwritten after first sale
    patch = client.patch(f"/api/trading/batches/{batch_id}", json={"purchase_rate": "110.00"})
    assert patch.status_code == 409

    # Reconcile physical remaining = 195.000 -> weight loss = 200 - 195 = 5.000 (1.00%)
    rec = client.post(
        f"/api/trading/batches/{batch_id}/reconcile",
        json={"physical_carats": "195.000"},
    )
    assert rec.status_code == 200
    assert Decimal(str(rec.json()["weight_loss"])) == Decimal("5.000")
    assert Decimal(str(rec.json()["weight_loss_percentage"])) == Decimal("1.00")
    # Weight loss must not be double-deducted from Dynamic CP
    assert Decimal(str(rec.json()["revised_cost_price_per_carat"])) == Decimal("62.50")
