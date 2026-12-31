import logging
import time
from collections import defaultdict

from fastapi import HTTPException, status

from app.core.config import settings

logger = logging.getLogger(__name__)

_FALLBACK_BUCKET: dict[str, list[float]] = defaultdict(list)
_WINDOW_SECONDS = 600
_MAX_REQUESTS = 5


def _check_in_memory(client_key: str, window_seconds: int = _WINDOW_SECONDS, max_requests: int = _MAX_REQUESTS) -> None:
    now = time.monotonic()
    history = [ts for ts in _FALLBACK_BUCKET[client_key] if now - ts < window_seconds]
    if len(history) >= max_requests:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Too many replacement requests. Please try again later.",
        )
    history.append(now)
    _FALLBACK_BUCKET[client_key] = history


def _get_redis_client():
    if not settings.redis_url:
        return None
    try:
        import redis  # type: ignore[import-untyped]
    except ImportError:
        return None
    return redis.from_url(
        settings.redis_url,
        socket_connect_timeout=1.5,
        socket_timeout=1.5,
        decode_responses=True,
    )


def check_resend_rate_limit(
    client_key: str,
    *,
    window_seconds: int = _WINDOW_SECONDS,
    max_requests: int = _MAX_REQUESTS,
    redis_client=None,
) -> None:
    client = redis_client if redis_client is not None else _get_redis_client()
    if client is not None:
        key = f"bizflow:rl:resend:{client_key}"
        try:
            count = client.incr(key)
            if count == 1:
                client.expire(key, window_seconds)
            if count > max_requests:
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail="Too many replacement requests. Please try again later.",
                )
            return
        except HTTPException:
            raise
        except Exception as exc:
            if settings.environment.lower() == "production":
                logger.error("Redis rate limiter unavailable in production: %s", exc)
                raise HTTPException(
                    status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                    detail="Rate limiting service unavailable.",
                ) from exc
            logger.warning("Redis rate limiter unavailable, falling back to in-memory: %s", exc)

    if settings.environment.lower() == "production" and client is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="Distributed rate limiting is required in production.",
        )

    _check_in_memory(client_key, window_seconds=window_seconds, max_requests=max_requests)
