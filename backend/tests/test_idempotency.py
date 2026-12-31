from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

from app.db.base import Base
from app.db.idempotency import (
    IdempotencyRecord,
    get_idempotent_response,
    save_idempotent_response,
)


def test_idempotency_replay_and_owner_isolation():
    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False})
    Base.metadata.create_all(engine, tables=[IdempotencyRecord.__table__])
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with SessionLocal() as db:
        key = "idem-key-123"
        assert get_idempotent_response(db, owner_id="owner-a", method="POST", path="/api/trading/batches", idempotency_key=key) is None

        save_idempotent_response(
            db,
            owner_id="owner-a",
            method="POST",
            path="/api/trading/batches",
            idempotency_key=key,
            status_code=201,
            response_body={"id": "batch-1", "amount": "100.00"},
        )
        db.commit()

        # Retry for owner-a returns original response
        cached = get_idempotent_response(db, owner_id="owner-a", method="POST", path="/api/trading/batches", idempotency_key=key)
        assert cached == (201, {"id": "batch-1", "amount": "100.00"})

        # owner-b with the same key does not collide or see owner-a's response
        assert get_idempotent_response(db, owner_id="owner-b", method="POST", path="/api/trading/batches", idempotency_key=key) is None


def test_accounts_endpoint_idempotency_replay():
    from fastapi.testclient import TestClient
    from app.main import app
    from app.models.owner import Owner
    from app.modules.finance.router import get_compatible_db, get_current_owner
    from app.models import Account
    from sqlalchemy import func, select
    from sqlalchemy.pool import StaticPool

    engine = create_engine("sqlite:///:memory:", connect_args={"check_same_thread": False}, poolclass=StaticPool)
    Base.metadata.create_all(engine)
    SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)

    with SessionLocal() as db:
        owner = Owner(google_sub="sub-idem", email="idem@test.local", display_name="Idem Owner")
        db.add(owner)
        db.commit()
        db.refresh(owner)

        def _override_db():
            yield db

        def _override_owner():
            return owner

        app.dependency_overrides[get_compatible_db] = _override_db
        app.dependency_overrides[get_current_owner] = _override_owner
        try:
            client = TestClient(app)
            headers = {"X-Idempotency-Key": "acct-key-001"}
            r1 = client.post("/api/finance/accounts", json={"name": "HDFC Bank", "kind": "bank", "opening_balance": "0"}, headers=headers)
            r2 = client.post("/api/finance/accounts", json={"name": "HDFC Bank", "kind": "bank", "opening_balance": "0"}, headers=headers)
            assert r1.status_code == 201
            assert r2.status_code == 201
            assert r1.json() == r2.json()
            assert db.scalar(select(func.count(Account.id))) == 1
        finally:
            app.dependency_overrides.clear()
