
import logging

from fastapi import FastAPI, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from sqlalchemy import text
from starlette.middleware.sessions import SessionMiddleware
from app.modules.settings.router import router as settings_router
from app.modules.settings.backup_router import router as backup_router
from app.core.config import settings
from app.db.session import engine
from app.modules.auth.router import router as auth_router
from app.modules.customers.router import router as customers_router
from app.modules.suppliers.router import router as suppliers_router
from app.modules.finance.router import router as finance_router
from app.modules.trading.router import router as trading_router
from app.modules.jewellery.router import router as jewellery_router
from app.modules.other_profits.router import router as other_profits_router
from app.modules.documents.router import router as documents_router
from app.modules.calendar.router import router as calendar_router
from app.modules.brokerage.router import router as brokerage_router
from app.platform.admin import platform_router, public_invite_router


app = FastAPI(
    title="BizFlow API",
    description="Business Management API",
    version="0.1.0",
)
logger = logging.getLogger(__name__)

app.add_middleware(
    SessionMiddleware,
    secret_key=settings.session_secret.get_secret_value(),
    session_cookie=settings.session_cookie_name,
    same_site="lax",
    https_only=settings.session_cookie_secure,
    max_age=settings.session_max_age_seconds,
)

configured_origins = [settings.frontend_url, "http://localhost:3000", "http://127.0.0.1:3000"]
if settings.cors_origins:
    configured_origins.extend(origin.strip() for origin in settings.cors_origins.split(",") if origin.strip())

app.add_middleware(
    CORSMiddleware,
    allow_origins=sorted(set(configured_origins)),
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type"],
)

app.include_router(auth_router)
app.include_router(customers_router)
app.include_router(suppliers_router)
app.include_router(finance_router)
app.include_router(trading_router)
app.include_router(jewellery_router)
app.include_router(other_profits_router)
app.include_router(documents_router)
app.include_router(calendar_router)
app.include_router(settings_router)
app.include_router(backup_router)
app.include_router(brokerage_router)
app.include_router(platform_router)
app.include_router(public_invite_router)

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
        return {"status": "online", "database": "connected"}
    except Exception as exc:
        logger.exception("Database health check failed")
        return JSONResponse(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            content={
                "status": "error",
                "database": "unavailable",
                "detail": "Database health check failed",
            },
        )


