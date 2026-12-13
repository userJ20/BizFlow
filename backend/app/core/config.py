
from pydantic import SecretStr
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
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

    # Application URLs
    frontend_url: str = "http://localhost:3000"
    backend_url: str = "http://localhost:8000"

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )


settings = Settings()
