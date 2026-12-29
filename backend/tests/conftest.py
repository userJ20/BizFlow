import uuid
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker
from sqlalchemy.pool import StaticPool

from app.db.base import Base
from app.main import app
from app.db.session import get_db
from app.modules.auth.dependencies import get_current_owner
from app.models.owner import Owner


@pytest.fixture
def world():
    engine = create_engine(
        "sqlite://",
        connect_args={"check_same_thread": False},
        poolclass=StaticPool,
    )

    Base.metadata.create_all(bind=engine)

    TestingSessionLocal = sessionmaker(
        bind=engine,
        autoflush=False,
        autocommit=False,
    )

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db

    client = TestClient(app)

    def add_owner(label="test"):
        with TestingSessionLocal() as db:
            owner = Owner(
                google_sub=f"test-{label}-{uuid.uuid4()}",
                email=f"{label}-{uuid.uuid4()}@example.com",
                email_verified=True,
                display_name=f"Test Owner {label}",
                is_active=True,
            )
            db.add(owner)
            db.commit()
            db.refresh(owner)
            return owner

    def sign_in(owner):
        app.dependency_overrides[get_current_owner] = lambda: owner

    world = SimpleNamespace(
        engine=engine,
        client=client,
        add_owner=add_owner,
        sign_in=sign_in,
    )

    try:
        owner = add_owner("primary")
        sign_in(owner)
        yield world
    finally:
        client.close()
        app.dependency_overrides.clear()
        Base.metadata.drop_all(bind=engine)
        engine.dispose()
