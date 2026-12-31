from datetime import date, timedelta
from decimal import Decimal
import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.db.session import get_db
from app.modules.auth.dependencies import get_current_owner
from app.modules.finance.models import Obligation
from tests.test_backend_core import db_session, owners  # noqa: F401


def make_client(db_session, owner):
    app.dependency_overrides[get_db] = lambda: db_session
    app.dependency_overrides[get_current_owner] = lambda: owner
    return TestClient(app)


def test_brokerage_usd_collaboration_and_edit_no_duplicate(db_session, owners):
    owner_a, owner_b = owners
    client_a = make_client(db_session, owner_a)
    try:
        res = client_a.post(
            "/api/brokerage",
            json={
                "buyer_name": "Kiran Gems",
                "seller_name": "Surat Diamonds",
                "currency": "USD",
                "exchange_rate": "80.00",
                "total_carats": "10.000",
                "rate_per_carat": "100.00",
                "discount_type": "percent",
                "discount_value": "10",
                "brokerage_percent": "2",
                "brokerage_payer": "seller",
                "is_collaboration": True,
                "collaborator_name": "Partner Broker",
                "collaborator_split_type": "percent",
                "collaborator_split_value": "25",
                "payment_terms_days": 7,
            },
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert Decimal(data["gross_amount"]) == Decimal("1000.00")
        assert Decimal(data["discount_amount"]) == Decimal("100.00")
        assert Decimal(data["final_amount"]) == Decimal("900.00")
        assert Decimal(data["inr_final_amount"]) == Decimal("72000.00")
        assert Decimal(data["brokerage_amount"]) == Decimal("18.00")
        assert Decimal(data["inr_brokerage_amount"]) == Decimal("1440.00")
        assert Decimal(data["collaborator_share"]) == Decimal("4.50")
        assert Decimal(data["primary_broker_share"]) == Decimal("13.50")
        assert data["due_date"] == str(date.today() + timedelta(days=7))

        # Edit deal and verify obligations are updated, not duplicated
        deal_id = data["id"]
        upd = client_a.put(
            f"/api/brokerage/{deal_id}",
            json={
                "buyer_name": "Kiran Gems",
                "seller_name": "Surat Diamonds",
                "currency": "USD",
                "exchange_rate": "80.00",
                "total_carats": "20.000",
                "rate_per_carat": "100.00",
                "discount_type": "fixed",
                "discount_value": "200.00",
                "brokerage_percent": "2",
                "brokerage_payer": "buyer",
                "is_collaboration": True,
                "collaborator_name": "Partner Broker",
                "collaborator_split_type": "fixed",
                "collaborator_split_value": "6.00",
                "payment_terms_days": 7,
            },
        )
        assert upd.status_code == 200, upd.text
        obs = db_session.query(Obligation).filter(Obligation.owner_id == owner_a.id).all()
        assert len(obs) == 2  # 1 primary receivable + 1 collaborator payable

        # Owner isolation
        client_b = make_client(db_session, owner_b)
        assert client_b.get("/api/brokerage").json() == []
    finally:
        app.dependency_overrides.clear()


def test_direct_trading_broker_and_no_duplicate(db_session, owners):
    owner_a, _ = owners
    client = make_client(db_session, owner_a)
    try:
        deal_res = client.post(
            "/api/trading/direct-deals",
            json={"deal_ref": "DT-101", "supplier": "Supp A", "customer": "Cust B"},
        )
        assert deal_res.status_code == 201
        deal_id = deal_res.json()["id"]

        p_res = client.post(
            f"/api/trading/direct-deals/{deal_id}/purchase",
            json={
                "pieces": 5,
                "carats": "10.000",
                "rate": "1000.00",
                "date": str(date.today()),
                "has_broker": True,
                "broker_name": "Purchase Broker",
                "broker_percent": "1",
            },
        )
        assert p_res.status_code == 200
        # Edit purchase
        p_res2 = client.post(
            f"/api/trading/direct-deals/{deal_id}/purchase",
            json={
                "pieces": 5,
                "carats": "20.000",
                "rate": "1000.00",
                "date": str(date.today()),
                "has_broker": True,
                "broker_name": "Purchase Broker",
                "broker_percent": "1",
            },
        )
        assert p_res2.status_code == 200
        obs = (
            db_session.query(Obligation)
            .filter(Obligation.owner_id == owner_a.id, Obligation.source == "trading_brokerage")
            .all()
        )
        assert len(obs) == 1
        assert Decimal(obs[0].amount) == Decimal("200.00")
    finally:
        app.dependency_overrides.clear()


def test_gold_quality_presets_and_custom_persistence(db_session, owners):
    owner_a, owner_b = owners
    client_a = make_client(db_session, owner_a)
    try:
        res = client_a.get("/api/jewellery/gold-qualities")
        assert res.status_code == 200
        names = [r["name"] for r in res.json()]
        assert "24K (999)" in names
        assert "22K (916)" in names

        c_res = client_a.post("/api/jewellery/gold-qualities", json={"name": "21K (875)"})
        assert c_res.status_code == 201
        assert c_res.json()["name"] == "21K (875)"

        dup_res = client_a.post("/api/jewellery/gold-qualities", json={"name": "21k (875)"})
        assert dup_res.status_code == 409

        # Owner B does not see Owner A's custom quality
        client_b = make_client(db_session, owner_b)
        b_names = [r["name"] for r in client_b.get("/api/jewellery/gold-qualities").json()]
        assert "21K (875)" not in b_names
    finally:
        app.dependency_overrides.clear()


def test_stock_batch_certified_usd_persistence_and_retrieval(db_session, owners):
    owner_a, _ = owners
    client = make_client(db_session, owner_a)
    try:
        items_json = '[{"ref":"GIA-101","size":"1.5ct","carats":"3.000","rate":"500.00"}]'
        res = client.post(
            "/api/trading/batches",
            json={
                "batch_no": "CERT-USD-01",
                "supplier": "Antwerp Gems",
                "original_carats": "3.000",
                "purchase_rate": "40000.00",
                "stone_category": "certified",
                "entry_mode": "detailed",
                "currency": "USD",
                "exchange_rate": "80.00",
                "foreign_amount": "1500.00",
                "deal_date": str(date.today()),
                "payment_terms_days": 7,
                "due_date": str(date.today() + timedelta(days=7)),
                "stone_items_json": items_json,
            },
        )
        assert res.status_code == 201, res.text
        data = res.json()
        assert data["stone_category"] == "certified"
        assert data["currency"] == "USD"
        assert Decimal(data["exchange_rate"]) == Decimal("80.00")
        assert Decimal(data["foreign_amount"]) == Decimal("1500.00")
        assert data["stone_items_json"] == items_json

        # Retrieve via GET /api/trading/batches
        batches = client.get("/api/trading/batches").json()
        found = [b for b in batches if b["batch_no"] == "CERT-USD-01"]
        assert len(found) == 1
        assert found[0]["stone_items_json"] == items_json
    finally:
        app.dependency_overrides.clear()


def test_brokerage_under_negotiation_and_cancel_no_obligation(db_session, owners):
    owner_a, _ = owners
    client = make_client(db_session, owner_a)
    try:
        # Save Under Negotiation without final carats/rate
        neg = client.post(
            "/api/brokerage",
            json={
                "status": "under_negotiation",
                "buyer_name": "Buyer X",
                "seller_name": "Seller Y",
                "currency": "INR",
                "brokerage_percent": "1",
                "negotiation_notes": "Target ~5000/ct",
            },
        )
        assert neg.status_code == 201, neg.text
        deal_id = neg.json()["id"]
        assert neg.json()["status"] == "under_negotiation"
        assert db_session.query(Obligation).filter(Obligation.owner_id == owner_a.id).count() == 0

        # Complete Negotiation -> Confirmed
        conf = client.put(
            f"/api/brokerage/{deal_id}",
            json={
                "status": "confirmed",
                "buyer_name": "Buyer X",
                "seller_name": "Seller Y",
                "currency": "INR",
                "total_carats": "10.000",
                "rate_per_carat": "5000.00",
                "brokerage_percent": "1",
                "negotiation_notes": "Target ~5000/ct",
            },
        )
        assert conf.status_code == 200, conf.text
        assert conf.json()["status"] == "confirmed"
        assert conf.json()["negotiation_notes"] == "Target ~5000/ct"
        assert db_session.query(Obligation).filter(Obligation.owner_id == owner_a.id).count() == 1

        # Cancelled deal creates no obligation
        canc = client.post(
            "/api/brokerage",
            json={
                "status": "cancelled",
                "buyer_name": "Buyer Z",
                "seller_name": "Seller W",
                "currency": "INR",
                "total_carats": "5.000",
                "rate_per_carat": "1000.00",
                "brokerage_percent": "1",
            },
        )
        assert canc.status_code == 201
        assert db_session.query(Obligation).filter(Obligation.owner_id == owner_a.id).count() == 1
    finally:
        app.dependency_overrides.clear()
