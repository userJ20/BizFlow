from __future__ import annotations

import os
import threading
from collections import OrderedDict
from collections.abc import Callable, Generator
from contextlib import contextmanager

from sqlalchemy import create_engine
from sqlalchemy.engine import Engine
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import settings
from .resolution import TenantContext
from .secrets import TenantCredentialError, decrypt_tenant_credential


class TenantDatabaseError(RuntimeError):
    """Safe public error for missing or unavailable tenant databases."""


class EnvironmentSecretResolver:
    """Resolve references such as ``env:BIZFLOW_TENANT_DB_URL_R`` at runtime."""

    def resolve(self, secret_ref: str) -> str:
        if not secret_ref.startswith("env:"):
            raise TenantDatabaseError("Unsupported tenant database secret provider")
        variable = secret_ref[4:].strip()
        if not variable or not variable.replace("_", "").isalnum():
            raise TenantDatabaseError("Invalid tenant database secret reference")
        value = os.environ.get(variable)
        if not value:
            raise TenantDatabaseError("Tenant database credential is unavailable")
        return value


class TenantEngineManager:
    """Bounded tenant engine cache; it has no mutable current-tenant state."""

    def __init__(self, secret_resolver=None, max_engines: int = 8, engine_factory: Callable[..., Engine] = create_engine):
        self.secret_resolver = secret_resolver or EnvironmentSecretResolver()
        self.max_engines = max(1, max_engines)
        self.engine_factory = engine_factory
        self._engines: OrderedDict[str, Engine] = OrderedDict()
        self._factories: dict[str, sessionmaker] = {}
        self._active_sessions: dict[str, int] = {}
        self._retired: set[str] = set()
        self._lock = threading.RLock()

    def _evict_idle_locked(self) -> None:
        while len(self._engines) > self.max_engines:
            evicted_id = next((key for key in self._engines if self._active_sessions.get(key, 0) == 0), None)
            if evicted_id is None:
                # All cached engines have checked-out sessions. Defer eviction
                # until a lease is released; never dispose an active pool.
                return
            engine = self._engines.pop(evicted_id)
            self._factories.pop(evicted_id, None)
            self._active_sessions.pop(evicted_id, None)
            self._retired.discard(evicted_id)
            engine.dispose()

    def _acquire(self, context: TenantContext) -> sessionmaker:
        with self._lock:
            if context.tenant_id in self._retired:
                raise TenantDatabaseError("Tenant database engine is being retired")
            if context.tenant_id in self._factories:
                self._engines.move_to_end(context.tenant_id)
                self._active_sessions[context.tenant_id] += 1
                return self._factories[context.tenant_id]
            try:
                if context.encrypted_connection_url:
                    try:
                        database_url = decrypt_tenant_credential(
                            context.encrypted_connection_url
                        )
                    except TenantCredentialError as exc:
                        raise TenantDatabaseError(
                            "Tenant database credential is unavailable"
                        ) from exc
                elif (
                    settings.environment == "production"
                    and settings.tenancy_mode == "database_per_tenant"
                ) or context.provider == "postgres":
                    raise TenantDatabaseError(
                        "Tenant database credential is unavailable"
                    )
                else:
                    database_url = self.secret_resolver.resolve(context.secret_ref)
                engine = self.engine_factory(database_url, pool_pre_ping=True, pool_size=5, max_overflow=10, echo=False)
                # Opening a connection here turns bad credentials/unreachable DBs
                # into a controlled error before a request enters business code.
                with engine.connect():
                    pass
            except Exception as exc:
                raise TenantDatabaseError("Tenant database is unavailable") from exc
            self._engines[context.tenant_id] = engine
            self._factories[context.tenant_id] = sessionmaker(bind=engine, autoflush=False, autocommit=False)
            self._active_sessions[context.tenant_id] = 1
            self._engines.move_to_end(context.tenant_id)
            self._evict_idle_locked()
            return self._factories[context.tenant_id]

    def _release(self, tenant_id: str) -> None:
        with self._lock:
            active = self._active_sessions.get(tenant_id, 0)
            if active <= 1:
                self._active_sessions[tenant_id] = 0
            else:
                self._active_sessions[tenant_id] = active - 1
            if tenant_id in self._retired and self._active_sessions[tenant_id] == 0:
                engine = self._engines.pop(tenant_id, None)
                self._factories.pop(tenant_id, None)
                self._active_sessions.pop(tenant_id, None)
                self._retired.discard(tenant_id)
                if engine is not None:
                    engine.dispose()
            else:
                self._evict_idle_locked()

    @contextmanager
    def session(self, context: TenantContext) -> Generator[Session, None, None]:
        factory = self._acquire(context)
        try:
            db = factory()
        except Exception:
            self._release(context.tenant_id)
            raise
        try:
            yield db
        finally:
            db.close()
            self._release(context.tenant_id)

    def dispose_tenant(self, tenant_id: str) -> None:
        with self._lock:
            if self._active_sessions.get(tenant_id, 0):
                self._retired.add(tenant_id)
                return
            self._retired.discard(tenant_id)
            self._factories.pop(tenant_id, None)
            self._active_sessions.pop(tenant_id, None)
            engine = self._engines.pop(tenant_id, None)
            if engine is not None:
                engine.dispose()

    def dispose_all(self) -> None:
        with self._lock:
            for tenant_id in list(self._engines):
                if self._active_sessions.get(tenant_id, 0):
                    self._retired.add(tenant_id)
                    continue
                engine = self._engines.pop(tenant_id)
                self._factories.pop(tenant_id, None)
                self._active_sessions.pop(tenant_id, None)
                engine.dispose()


tenant_engine_manager = TenantEngineManager()
