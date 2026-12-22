import uuid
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
from app.modules.calendar.models import Notification
import app.modules.documents.router as documents_router


@pytest.fixture
def setup_client(tmp_path, monkeypatch):
    engine = create_engine(
        "sqlite:///:memory:",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )
    Base.metadata.create_all(bind=engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
    db = SessionLocal()

    owner_a = Owner(
        id=uuid.uuid4(), google_sub="new-a",
        email="new_a@example.com", email_verified=True,
        display_name="Owner A", is_active=True,
    )
    owner_b = Owner(
        id=uuid.uuid4(), google_sub="new-b",
        email="new_b@example.com", email_verified=True,
        display_name="Owner B", is_active=True,
    )
    db.add_all([owner_a, owner_b])
    db.commit()

    monkeypatch.setattr(
        documents_router, "STORAGE_ROOT", tmp_path / "documents"
    )

    def override_db():
        yield db

    app.dependency_overrides[get_db] = override_db
    app.dependency_overrides[get_current_owner] = lambda: owner_a

    try:
        yield TestClient(app), db, owner_a, owner_b
    finally:
        app.dependency_overrides.clear()
        db.close()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()


def test_jewellery_purchase_product_sale_and_duplicate_protection(setup_client):
    client, _, _, _ = setup_client

    purchase = client.post("/api/jewellery/purchases", json={
        "purchase_type": "Gold",
        "date": "2026-12-20",
        "supplier": "Gold Supplier",
        "quantity": "10.000",
        "rate": "5000.00",
        "quality": "22K",
    })
    assert purchase.status_code == 201
    assert Decimal(str(purchase.json()["total"])) == Decimal("50000.00")

    product = client.post("/api/jewellery/products", json={
        "name": "Diamond Ring",
        "description": "Test ring",
        "date": "2026-12-20",
        "diamond_cost": "20000.00",
        "gold_cost": "10000.00",
        "labour_cost": "2000.00",
        "additional_charges": "500.00",
    })
    assert product.status_code == 201
    product_id = product.json()["id"]
    assert Decimal(str(product.json()["total_cost"])) == Decimal("32500.00")

    sale_payload = {
        "product_id": product_id,
        "customer": "Test Customer",
        "selling_price": "40000.00",
        "sale_date": "2026-12-20",
    }
    sale = client.post("/api/jewellery/sales", json=sale_payload)
    assert sale.status_code == 201

    duplicate = client.post("/api/jewellery/sales", json=sale_payload)
    assert duplicate.status_code == 409

    assert client.get("/api/jewellery/products").json()[0]["sold"] is True


def test_other_profits_principal_and_profit_calculation(setup_client):
    client, _, _, owner_b = setup_client

    investment = client.post("/api/other-profits/investments", json={
        "name": "Test Investment",
        "category": "Shares",
        "principal": "10000.00",
        "date": "2026-12-20",
    })
    assert investment.status_code == 201
    investment_id = investment.json()["id"]

    returned = client.post(
        f"/api/other-profits/investments/{investment_id}/entries",
        json={
            "date": "2026-12-20",
            "entry_type": "Principal Returned",
            "amount": "2000.00",
        },
    )
    assert returned.status_code == 201
    assert Decimal(str(returned.json()["active_principal"])) == Decimal("8000.00")

    profit = client.post(
        f"/api/other-profits/investments/{investment_id}/entries",
        json={
            "date": "2026-12-20",
            "entry_type": "Profit",
            "amount": "500.00",
        },
    )
    assert profit.status_code == 201
    assert Decimal(str(profit.json()["total_profit"])) == Decimal("500.00")

    app.dependency_overrides[get_current_owner] = lambda: owner_b
    assert client.get("/api/other-profits/investments").json() == []
    assert client.post(
        f"/api/other-profits/investments/{investment_id}/entries",
        json={
            "date": "2026-12-20",
            "entry_type": "Profit",
            "amount": "100.00",
        },
    ).status_code == 404


def test_calendar_events_notifications_and_owner_isolation(setup_client):
    client, db, owner_a, owner_b = setup_client

    event = client.post("/api/calendar/events", json={
        "title": "Payment follow-up",
        "date": "2026-12-25",
        "time": "10:00",
        "event_type": "Payment",
        "related_party": "Test Customer",
    })
    assert event.status_code == 201
    event_id = event.json()["id"]
    assert event.json()["completed"] is False

    toggled = client.patch(f"/api/calendar/events/{event_id}/toggle")
    assert toggled.status_code == 200
    assert toggled.json()["completed"] is True

    notification = Notification(
        owner_id=owner_a.id,
        title="Test notification",
        message="Test message",
        source="test",
    )
    db.add(notification)
    db.commit()
    db.refresh(notification)

    notifications = client.get("/api/calendar/notifications")
    assert notifications.status_code == 200
    assert len(notifications.json()) == 1

    read = client.patch(
        f"/api/calendar/notifications/{notification.id}/read"
    )
    assert read.status_code == 200
    assert read.json()["is_read"] is True

    app.dependency_overrides[get_current_owner] = lambda: owner_b
    assert client.get("/api/calendar/events").json() == []
    assert client.patch(
        f"/api/calendar/events/{event_id}/toggle"
    ).status_code == 404
    assert client.get("/api/calendar/notifications").json() == []


def test_document_upload_download_delete_and_owner_isolation(setup_client):
    client, _, _, owner_b = setup_client

    upload = client.post(
        "/api/documents",
        data={
            "category": "Invoice",
            "module": "Trading",
            "reference": "INV-001",
            "party": "Test Customer",
            "notes": "Test document",
        },
        files={"file": ("invoice.txt", b"Test invoice content", "text/plain")},
    )
    assert upload.status_code == 201
    document_id = upload.json()["id"]

    download = client.get(f"/api/documents/{document_id}/download")
    assert download.status_code == 200
    assert download.content == b"Test invoice content"

    listing = client.get("/api/documents")
    assert listing.status_code == 200
    assert len(listing.json()) == 1

    app.dependency_overrides[get_current_owner] = lambda: owner_b
    assert client.get("/api/documents").json() == []
    assert client.get(
        f"/api/documents/{document_id}/download"
    ).status_code == 404
    assert client.delete(f"/api/documents/{document_id}").status_code == 404

    app.dependency_overrides[get_current_owner] = lambda: setup_client[2]
    deleted = client.delete(f"/api/documents/{document_id}")
    assert deleted.status_code == 204
