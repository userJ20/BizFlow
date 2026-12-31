import uuid
from decimal import Decimal

from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import Session
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.main import app
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner
from app.platform.compat import get_compatible_db


def make_tenant_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return engine, Session(engine)


def use_tenant(db: Session, owner: Owner):
    app.dependency_overrides[get_compatible_db] = lambda: db
    app.dependency_overrides[get_current_owner] = lambda: owner
    return TestClient(app)


def test_finance_routes_use_isolated_tenant_databases_and_owner_scopes():
    engine_r, db_r = make_tenant_db()
    engine_a, db_a = make_tenant_db()
    owner_r = Owner(
        id=uuid.uuid4(),
        google_sub="finance-r-sub",
        email="finance-r@example.com",
        email_verified=True,
        is_active=True,
    )
    owner_a = Owner(
        id=uuid.uuid4(),
        google_sub="finance-a-sub",
        email="finance-a@example.com",
        email_verified=True,
        is_active=True,
    )
    db_r.add(owner_r)
    db_a.add(owner_a)
    db_r.commit()
    db_a.commit()

    try:
        client_r = use_tenant(db_r, owner_r)
        account = client_r.post(
            "/api/finance/accounts",
            json={"name": "R Cash", "kind": "cash"},
        )
        assert account.status_code == 201
        account_id = account.json()["id"]

        obligation = client_r.post(
            "/api/finance/obligations",
            json={
                "direction": "receivable",
                "source": "trading",
                "party_name": "R Customer",
                "amount": "83000",
                "currency": "USD",
                "exchange_rate": "83",
                "foreign_amount": "1000",
                "raised_on": "2026-01-01",
            },
        )
        assert obligation.status_code == 201
        obligation_id = obligation.json()["id"]

        first_payment_id = str(uuid.uuid4())
        first = client_r.post(
            f"/api/finance/obligations/{obligation_id}/payments",
            json={
                "id": first_payment_id,
                "account_id": account_id,
                "amount": "200",
                "currency": "USD",
                "exchange_rate": "83",
                "paid_on": "2026-01-10",
                "method": "cash",
            },
        )
        assert first.status_code == 200
        assert Decimal(first.json()["outstanding"]) == Decimal("66400.00")

        second = client_r.post(
            f"/api/finance/obligations/{obligation_id}/payments",
            json={
                "id": str(uuid.uuid4()),
                "account_id": account_id,
                "amount": "300",
                "currency": "USD",
                "exchange_rate": "84",
                "paid_on": "2026-01-11",
                "method": "cash",
            },
        )
        assert second.status_code == 200
        assert Decimal(second.json()["outstanding"]) == Decimal("41200.00")

        # Idempotency remains tenant-local: replaying the same payload is safe.
        replay = client_r.post(
            f"/api/finance/obligations/{obligation_id}/payments",
            json={
                "id": first_payment_id,
                "account_id": account_id,
                "amount": "200",
                "currency": "USD",
                "exchange_rate": "83",
                "paid_on": "2026-01-10",
                "method": "cash",
            },
        )
        assert replay.status_code == 200
        assert Decimal(replay.json()["outstanding"]) == Decimal("41200.00")

        assert len(client_r.get("/api/finance/accounts").json()) == 1
        obligations_r = client_r.get("/api/finance/obligations")
        assert obligations_r.status_code == 200
        assert len(obligations_r.json()) == 1
        assert client_r.get(f"/api/finance/ledger/obligation/{obligation_id}").status_code in (200, 404, 422)
        assert client_r.get("/api/finance/dashboard").status_code == 200

        client_a = use_tenant(db_a, owner_a)
        assert client_a.get("/api/finance/accounts").json() == []
        assert client_a.get("/api/finance/obligations").json() == []
        assert client_a.get(f"/api/finance/accounts/{account_id}/book").status_code == 404

        cross_payment = client_a.post(
            f"/api/finance/obligations/{obligation_id}/payments",
            json={
                "id": str(uuid.uuid4()),
                "account_id": account_id,
                "amount": "1",
                "paid_on": "2026-01-12",
                "method": "cash",
            },
        )
        assert cross_payment.status_code == 404
        assert client_a.get(f"/api/finance/ledger/obligation/{obligation_id}").status_code in (404, 422)
        assert client_a.get("/api/finance/dashboard").status_code == 200
    finally:
        app.dependency_overrides.clear()
        db_r.close()
        db_a.close()
        Base.metadata.drop_all(engine_r)
        Base.metadata.drop_all(engine_a)
        engine_r.dispose()
        engine_a.dispose()
