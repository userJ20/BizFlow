from collections.abc import Generator
from functools import lru_cache

from fastapi import HTTPException, status
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings


def create_platform_engine(database_url: str) -> Engine:
    """Create an isolated platform engine; never reuse the business engine."""
    return create_engine(database_url, pool_pre_ping=True, pool_size=3, max_overflow=5, echo=False)


@lru_cache(maxsize=2)
def _cached_platform_session_factory(database_url: str):
    return sessionmaker(bind=create_platform_engine(database_url), autoflush=False, autocommit=False)


def get_platform_session_factory(database_url: str | None = None):
    url = database_url or settings.platform_database_url
    if not url:
        raise RuntimeError("PLATFORM_DATABASE_URL is not configured")
    return _cached_platform_session_factory(url)


def get_platform_db() -> Generator[Session, None, None]:
    try:
        factory = get_platform_session_factory()
    except RuntimeError as exc:
        raise HTTPException(status_code=status.HTTP_503_SERVICE_UNAVAILABLE, detail="Platform database is not configured") from exc
    db = factory()
    try:
        yield db
    finally:
        db.close()
