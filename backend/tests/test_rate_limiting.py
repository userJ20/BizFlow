import pytest
from fastapi import HTTPException

from app.platform.rate_limit import _FALLBACK_BUCKET, check_resend_rate_limit


class _FakeRedis:
    def __init__(self):
        self.counts = {}
        self.expiries = {}

    def incr(self, key: str) -> int:
        self.counts[key] = self.counts.get(key, 0) + 1
        return self.counts[key]

    def expire(self, key: str, seconds: int) -> None:
        self.expiries[key] = seconds


class _BrokenRedis:
    def incr(self, key: str) -> int:
        raise ConnectionError("Redis unavailable")


def test_distributed_redis_rate_limiting():
    redis = _FakeRedis()
    for _ in range(5):
        check_resend_rate_limit("203.0.113.10", max_requests=5, redis_client=redis)

    with pytest.raises(HTTPException) as exc_info:
        check_resend_rate_limit("203.0.113.10", max_requests=5, redis_client=redis)
    assert exc_info.value.status_code == 429
    assert redis.expiries["bizflow:rl:resend:203.0.113.10"] == 600


def test_redis_outage_falls_back_to_in_memory():
    _FALLBACK_BUCKET.clear()
    broken = _BrokenRedis()
    for _ in range(3):
        check_resend_rate_limit("198.51.100.5", max_requests=3, redis_client=broken)

    with pytest.raises(HTTPException) as exc_info:
        check_resend_rate_limit("198.51.100.5", max_requests=3, redis_client=broken)
    assert exc_info.value.status_code == 429
