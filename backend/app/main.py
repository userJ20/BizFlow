from fastapi import FastAPI

app = FastAPI(
    title="BizFlow API",
    description="Business Management API",
    version="0.1.0",
)

@app.get("/health")
def health_check():
    return {"status": "online", "application": "BizFlow API"}

from app.modules.finance.router import router as finance_router
app.include_router(finance_router)
