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


def tenant_db():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(engine)
    return engine, Session(engine)


def client_for(db: Session, owner: Owner):
    app.dependency_overrides[get_compatible_db] = lambda: db
    app.dependency_overrides[get_current_owner] = lambda: owner
    return TestClient(app)


def test_remaining_business_and_calendar_routes_are_tenant_isolated():
    engine_r, db_r = tenant_db()
    engine_a, db_a = tenant_db()
    owner_r = Owner(id=uuid.uuid4(), google_sub="r-modules", email="r-modules@example.com", email_verified=True)
    owner_a = Owner(id=uuid.uuid4(), google_sub="a-modules", email="a-modules@example.com", email_verified=True)
    db_r.add(owner_r)
    db_a.add(owner_a)
    db_r.commit()
    db_a.commit()

    try:
        r = client_for(db_r, owner_r)
        assert r.post("/api/trading/direct-deals", json={"deal_ref": "R-1", "supplier": "R Supplier", "customer": "R Customer"}).status_code == 201
        assert r.post("/api/brokerage", json={"status": "under_negotiation", "buyer_name": "R Buyer", "seller_name": "R Seller", "currency": "INR", "brokerage_percent": "1"}).status_code == 201
        assert r.post("/api/jewellery/purchases", json={"purchase_type": "Gold", "date": "2026-12-01", "supplier": "R Gold", "quantity": "1", "rate": "5000"}).status_code == 201
        assert r.post("/api/other-profits/investments", json={"name": "R Fund", "category": "Shares", "principal": "1000", "date": "2026-12-01"}).status_code == 201
        assert r.post("/api/calendar/events", json={"title": "R Event", "date": "2026-12-01"}).status_code == 201

        a = client_for(db_a, owner_a)
        assert a.get("/api/trading/direct-deals").json() == []
        assert a.get("/api/brokerage").json() == []
        assert a.get("/api/jewellery/purchases").json() == []
        assert a.get("/api/other-profits/investments").json() == []
        assert a.get("/api/calendar/events").json() == []
    finally:
        app.dependency_overrides.clear()
        db_r.close()
        db_a.close()
        Base.metadata.drop_all(engine_r)
        Base.metadata.drop_all(engine_a)
        engine_r.dispose()
        engine_a.dispose()
