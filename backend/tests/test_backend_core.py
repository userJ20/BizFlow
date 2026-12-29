import uuid
from datetime import date
from decimal import Decimal

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.db.session import get_db
from app.main import app
from app.models.owner import Owner
from app.modules.auth.dependencies import get_current_owner


@pytest.fixture()
def db_session():
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    TestingSessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = TestingSessionLocal()
    try:
        yield db
    finally:
        db.close()
        Base.metadata.drop_all(bind=engine)


@pytest.fixture()
def owners(db_session):
    owner_a = Owner(
        id=uuid.uuid4(),
        google_sub="sub-a",
        email="owner_a@example.com",
        email_verified=True,
        display_name="Owner A",
        is_active=True,
    )
    owner_b = Owner(
        id=uuid.uuid4(),
        google_sub="sub-b",
        email="owner_b@example.com",
        email_verified=True,
        display_name="Owner B",
        is_active=True,
    )
    db_session.add_all([owner_a, owner_b])
    db_session.commit()
    return owner_a, owner_b


def make_client(db_session, active_owner: Owner | None):
    def override_get_db():
        yield db_session

    app.dependency_overrides[get_db] = override_get_db
    if active_owner is not None:
        app.dependency_overrides[get_current_owner] = lambda: active_owner
    else:
        app.dependency_overrides.pop(get_current_owner, None)
    return TestClient(app)


def test_health_and_unauthenticated_access(db_session):
    client = make_client(db_session, None)
    try:
        res = client.get("/health")
        assert res.status_code == 200
        assert res.json()["status"] == "online"

        assert client.get("/api/customers").status_code == 401
        assert client.get("/api/suppliers").status_code == 401
        assert client.get("/api/finance/obligations").status_code == 401
    finally:
        app.dependency_overrides.clear()


def test_customer_and_supplier_crud_and_owner_isolation(db_session, owners):
    owner_a, owner_b = owners
    client_a = make_client(db_session, owner_a)
    try:
        # Create customer as Owner A
        c_res = client_a.post(
            "/api/customers",
            json={"name": "Mehta Jewellers", "phone": "9876543210", "notes": "VIP"},
        )
        assert c_res.status_code == 201
        cust_id = c_res.json()["id"]

        # Update customer
        u_res = client_a.put(
            f"/api/customers/{cust_id}",
            json={"name": "Mehta Jewellers LLP"},
        )
        assert u_res.status_code == 200
        assert u_res.json()["name"] == "Mehta Jewellers LLP"

        # Create supplier as Owner A
        s_res = client_a.post(
            "/api/suppliers",
            json={"name": "Shah Diamonds", "email": "shah@example.com"},
        )
        assert s_res.status_code == 201
        sup_id = s_res.json()["id"]

        # Switch to Owner B: must not see or mutate Owner A's records
        client_b = make_client(db_session, owner_b)
        assert client_b.get("/api/customers").json() == []
        assert client_b.get(f"/api/customers/{cust_id}").status_code == 404
        assert client_b.delete(f"/api/customers/{cust_id}").status_code == 404
        assert client_b.get("/api/suppliers").json() == []
        assert client_b.get(f"/api/suppliers/{sup_id}").status_code == 404

        # Switch back to Owner A and delete
        client_a = make_client(db_session, owner_a)
        assert client_a.delete(f"/api/customers/{cust_id}").status_code == 204
        assert client_a.get(f"/api/customers/{cust_id}").status_code == 404
    finally:
        app.dependency_overrides.clear()


def test_finance_obligations_and_payment_uuid_idempotency(db_session, owners):
    owner_a, _ = owners
    client = make_client(db_session, owner_a)
    try:
        # Create cash account
        acc_res = client.post(
            "/api/finance/accounts",
            json={"name": "Office Cash", "kind": "cash", "opening_balance": "1000.00"},
        )
        assert acc_res.status_code == 201
        account_id = acc_res.json()["id"]

        # Create receivable obligation
        ob_res = client.post(
            "/api/finance/obligations",
            json={
                "direction": "receivable",
                "source": "trading",
                "party_name": "Mehta Jewellers",
                "amount": "500.00",
                "due_date": str(date.today()),
            },
        )
        assert ob_res.status_code == 201
        ob_id = ob_res.json()["id"]
        assert Decimal(str(ob_res.json()["outstanding"])) == Decimal("500.00")

        # Submit partial payment with client-generated UUID
        payment_uuid = str(uuid.uuid4())
        pay_payload = {
            "id": payment_uuid,
            "account_id": account_id,
            "amount": "200.00",
            "paid_on": str(date.today()),
            "method": "cash",
            "reference": "RCPT-01",
            "notes": "First installment",
        }
        p1 = client.post(f"/api/finance/obligations/{ob_id}/payments", json=pay_payload)
        assert p1.status_code == 200
        assert Decimal(str(p1.json()["paid"])) == Decimal("200.00")
        assert Decimal(str(p1.json()["outstanding"])) == Decimal("300.00")
        assert p1.json()["status"] == "partial"

        # Retry exact same payment UUID -> idempotent, no duplicate payment
        p2 = client.post(f"/api/finance/obligations/{ob_id}/payments", json=pay_payload)
        assert p2.status_code == 200
        assert Decimal(str(p2.json()["paid"])) == Decimal("200.00")

        # Same UUID with different amount -> 409 Conflict
        bad_retry = {**pay_payload, "amount": "250.00"}
        p3 = client.post(f"/api/finance/obligations/{ob_id}/payments", json=bad_retry)
        assert p3.status_code == 409

        # Overpayment -> 422
        overpay = {
            **pay_payload,
            "id": str(uuid.uuid4()),
            "amount": "400.00",
        }
        p4 = client.post(f"/api/finance/obligations/{ob_id}/payments", json=overpay)
        assert p4.status_code == 422

        # Verify Cash Book running balance: 1000 + 200 = 1200
        book = client.get(f"/api/finance/accounts/{account_id}/book")
        assert book.status_code == 200
        assert Decimal(str(book.json()["closing"])) == Decimal("1200.00")
        assert len(book.json()["entries"]) == 1
    finally:
        app.dependency_overrides.clear()
