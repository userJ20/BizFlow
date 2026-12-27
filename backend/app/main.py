
import logging

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from starlette.middleware.sessions import SessionMiddleware

from app.core.config import settings
from app.modules.auth.router import router as auth_router
from app.modules.customers.router import router as customers_router
from app.modules.suppliers.router import router as suppliers_router
from app.modules.finance.brokerage import router as brokerage_router
from app.modules.finance.router import router as finance_router
from app.modules.trading.router import router as trading_router


logger = logging.getLogger("bizflow")

if settings.session_secret.get_secret_value().startswith("bizflow-local-development") or \
        len(settings.session_secret.get_secret_value()) < 32:
    logger.warning(
        "SESSION_SECRET is weak or still the default. Set a long random value in backend/.env "
        "(python -c \"import secrets; print(secrets.token_urlsafe(48))\")."
    )

app = FastAPI(
    title="BizFlow API",
    description="Business Management API",
    version="0.1.0",
)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.session_secret.get_secret_value(),
    session_cookie=settings.session_cookie_name,
    same_site="lax",
    https_only=settings.session_cookie_secure,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)

app.include_router(auth_router)
app.include_router(customers_router)
app.include_router(suppliers_router)
app.include_router(finance_router)
app.include_router(brokerage_router)
app.include_router(trading_router)


@app.get("/health")
def health_check():
    return {
        "status": "online",
        "application": "BizFlow API",
    }
