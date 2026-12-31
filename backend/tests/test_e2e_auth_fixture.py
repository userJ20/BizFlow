from fastapi.testclient import TestClient
from pydantic import SecretStr

from app.core.config import settings
from app.main import app


def test_fixture_rejected_outside_test_environment(monkeypatch):
    client = TestClient(app)
    for env in ("development", "staging", "production"):
        monkeypatch.setattr(settings, "environment", env)
        monkeypatch.setattr(settings, "e2e_test_secret", SecretStr("super-secret-value"))
        res = client.post("/auth/test-session", headers={"X-E2E-Test-Secret": "super-secret-value"})
        assert res.status_code == 404


def test_fixture_rejects_wrong_secret_in_test_environment(monkeypatch):
    client = TestClient(app)
    monkeypatch.setattr(settings, "environment", "test")
    monkeypatch.setattr(settings, "e2e_test_secret", SecretStr("super-secret-value"))
    res = client.post("/auth/test-session", headers={"X-E2E-Test-Secret": "wrong"})
    assert res.status_code == 403
