
from cryptography.fernet import Fernet
from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    environment: str = "development"

    # PostgreSQL
    postgres_db: str
    postgres_user: str
    postgres_password: SecretStr

    postgres_host: str = "127.0.0.1"
    postgres_port: int = 5433

    # Google OAuth
    google_client_id: str | None = None
    google_client_secret: SecretStr | None = None
    google_redirect_uri: str = "http://localhost:8000/auth/google/callback"

    # Authorized BizFlow owner
    owner_email: str | None = None

    # Session security
    session_secret: SecretStr = SecretStr(
        "bizflow-local-development-secret-change-before-deployment"
    )
    session_cookie_name: str = "bizflow_session"
    session_cookie_secure: bool = False
    session_max_age_seconds: int = 28800

    # Application URLs
    frontend_url: str = "http://localhost:3000"
    cors_origins: str | None = None
    backend_url: str = "http://localhost:8000"

    # Phase 1 platform registry. Single-database mode remains the default.
    tenancy_mode: str = "single"
    platform_database_url: str | None = None
    platform_admin_emails: str | None = None
    tenant_credential_encryption_key: SecretStr | None = None

    # Email delivery
    email_provider: str = "log"
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: SecretStr | None = None
    smtp_from_email: str = "noreply@bizflow.local"
    smtp_use_tls: bool = True

    # Distributed rate limiting
    redis_url: str | None = None

    # Isolated E2E test fixture (only active when ENVIRONMENT=test)
    e2e_test_secret: SecretStr | None = None
    e2e_test_owner_email: str | None = None
    e2e_test_owner_b_email: str | None = None

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    @model_validator(mode="after")
    def validate_tenant_credential_encryption(self) -> "Settings":
        if self.environment == "production" and self.tenancy_mode == "database_per_tenant":
            key = self.tenant_credential_encryption_key
            if key is None or not key.get_secret_value().strip():
                raise ValueError(
                    "TENANT_CREDENTIAL_ENCRYPTION_KEY must be configured in production database_per_tenant mode"
                )
            try:
                Fernet(key.get_secret_value().encode("utf-8"))
            except Exception as exc:
                raise ValueError(
                    "TENANT_CREDENTIAL_ENCRYPTION_KEY must be a valid Fernet key"
                ) from exc
        return self


settings = Settings()
