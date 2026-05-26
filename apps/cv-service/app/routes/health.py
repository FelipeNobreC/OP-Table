from datetime import datetime, timezone
from fastapi import APIRouter
from sqlalchemy import text
import redis as redis_client

from app.config import settings
from app.database import engine

router = APIRouter()


@router.get("/health")
async def health_check():
    checks: dict[str, str] = {
        "api": "ok",
        "database": "ok",
        "redis": "ok",
    }

    # Check PostgreSQL
    try:
        with engine.connect() as conn:
            conn.execute(text("SELECT 1"))
    except Exception:
        checks["database"] = "error"

    # Check Redis
    try:
        r = redis_client.from_url(settings.redis_url)
        r.ping()
    except Exception:
        checks["redis"] = "error"

    all_healthy = all(v == "ok" for v in checks.values())

    return {
        "status": "healthy" if all_healthy else "degraded",
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "version": "0.0.1",
        "checks": checks,
    }
