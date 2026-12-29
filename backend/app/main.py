
import logging

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.middleware.sessions import SessionMiddleware

from app.core.config import settings
from app.db.session import engine

from app.modules.auth.router import router as auth_router
from app.modules.customers.router import router as customers_router
from app.modules.suppliers.router import router as suppliers_router

from app.modules.finance.router import router as finance_router
from app.modules.finance.brokerage import router as finance_brokerage_router


from app.modules.trading.router import router as trading_router
from app.modules.brokerage.router import router as brokerage_router
from app.modules.jewellery.router import router as jewellery_router
from app.modules.other_profits.router import router as other_profits_router
from app.modules.documents.router import router as documents_router
from app.modules.calendar.router import router as calendar_router

from app.modules.settings.router import router as settings_router
from app.modules.settings.backup_router import router as backup_router


logger = logging.getLogger("bizflow")

if (
    settings.session_secret.get_secret_value().startswith(
        "bizflow-local-development"
    )
    or len(settings.session_secret.get_secret_value()) < 32
):
    logger.warning(
        "SESSION_SECRET is weak or still the default. "
        "Set a long random value in backend/.env "
        '(python -c "import secrets; print(secrets.token_urlsafe(48))").'
    )


app = FastAPI(
    title="BizFlow API",
    description="Business Management API",
    version="0.1.0",
)


# Session security
app.add_middleware(
    SessionMiddleware,
    secret_key=settings.session_secret.get_secret_value(),
    session_cookie=settings.session_cookie_name,
    same_site="lax",
    https_only=settings.session_cookie_secure,
)


# CORS configuration
app.add_middleware(
    CORSMiddleware,
    allow_origins=[settings.frontend_url],
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)


# Core application routes
app.include_router(auth_router)
app.include_router(customers_router)
app.include_router(suppliers_router)

# Finance
app.include_router(finance_router)
app.include_router(finance_brokerage_router)


# Business modules
app.include_router(trading_router)
app.include_router(brokerage_router)
app.include_router(jewellery_router)
app.include_router(other_profits_router)

# Supporting modules
app.include_router(documents_router)
app.include_router(calendar_router)
app.include_router(settings_router)
app.include_router(backup_router)


@app.get("/health")
def health_check():
    return {
        "status": "online",
        "application": "BizFlow API",
    }


@app.get("/health/db")
def database_health_check():
    try:
        with engine.connect() as connection:
            connection.execute(text("SELECT 1"))

        return {
            "status": "online",
            "database": "connected",
        }

    except Exception:
        logger.exception("Database health check failed")

        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "error",
                "database": "unavailable",
                "detail": "Database connection failed",
            },
        )

