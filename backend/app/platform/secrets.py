"""Server-side secret provider abstractions.

Only references are stored in the platform registry. Providers resolve values at
runtime and must never return them through an API response or log them.
"""

from collections.abc import Mapping
from typing import Protocol

from .tenant_db import TenantDatabaseError


class SecretProvider(Protocol):
    def resolve(self, reference: str) -> str:
        ...


class SecretProviderRegistry:
    def __init__(self, providers: Mapping[str, SecretProvider] | None = None):
        self._providers = dict(providers or {})

    def register(self, name: str, provider: SecretProvider) -> None:
        if not name or ":" in name:
            raise ValueError("Invalid secret provider name")
        self._providers[name] = provider

    def resolve(self, reference: str) -> str:
        provider_name, separator, provider_reference = reference.partition(":")
        provider = self._providers.get(provider_name) if separator else None
        if provider is None or not provider_reference:
            raise TenantDatabaseError("Tenant database credential is unavailable")
        return provider.resolve(provider_reference)
