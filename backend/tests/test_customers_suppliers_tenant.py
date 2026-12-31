import uuid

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
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    return engine, Session(engine)


def make_client(db: Session, owner: Owner):
    app.dependency_overrides[get_compatible_db] = lambda: db
    app.dependency_overrides[get_current_owner] = lambda: owner
    return TestClient(app)


def test_customers_and_suppliers_are_isolated_between_tenant_databases():
    engine_r, db_r = make_tenant_db()
    engine_a, db_a = make_tenant_db()
    owner_r = Owner(id=uuid.uuid4(), google_sub="r-sub", email="r@example.com", email_verified=True, is_active=True)
    owner_a = Owner(id=uuid.uuid4(), google_sub="a-sub", email="a@example.com", email_verified=True, is_active=True)
    db_r.add(owner_r)
    db_a.add(owner_a)
    db_r.commit()
    db_a.commit()
    try:
        client_r = make_client(db_r, owner_r)
        customer = client_r.post("/api/customers", json={"name": "R Customer", "email": "r-customer@example.com"})
        supplier = client_r.post("/api/suppliers", json={"name": "R Supplier", "email": "r-supplier@example.com"})
        assert customer.status_code == 201
        assert supplier.status_code == 201
        customer_id = customer.json()["id"]
        supplier_id = supplier.json()["id"]

        client_a = make_client(db_a, owner_a)
        assert client_a.get("/api/customers").json() == []
        assert client_a.get("/api/suppliers").json() == []
        assert client_a.get(f"/api/customers/{customer_id}").status_code == 404
        assert client_a.put(f"/api/customers/{customer_id}", json={"name": "tampered"}).status_code == 404
        assert client_a.delete(f"/api/customers/{customer_id}").status_code == 404
        assert client_a.get(f"/api/suppliers/{supplier_id}").status_code == 404
        assert client_a.put(f"/api/suppliers/{supplier_id}", json={"name": "tampered"}).status_code == 404
        assert client_a.delete(f"/api/suppliers/{supplier_id}").status_code == 404

        client_r = make_client(db_r, owner_r)
        assert client_r.get("/api/customers").json()[0]["name"] == "R Customer"
        assert client_r.get("/api/suppliers").json()[0]["name"] == "R Supplier"
    finally:
        app.dependency_overrides.clear()
        db_r.close()
        db_a.close()
        Base.metadata.drop_all(engine_r)
        Base.metadata.drop_all(engine_a)
        engine_r.dispose()
        engine_a.dispose()
