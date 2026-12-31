import pytest

from app.core.config import settings


@pytest.fixture(autouse=True)
def _isolate_tenancy_mode(monkeypatch):
    """Default tests to single-tenant mode so .env does not leak database_per_tenant into legacy tests."""
    monkeypatch.setattr(settings, "tenancy_mode", "single")
