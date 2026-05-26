from contextlib import asynccontextmanager
from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
import structlog

from app.config import settings
from app.database import SessionLocal
from app.routes.health import router as health_router
from app.routes.scan import router as scan_router
from app.services.phash_index import get_index

log = structlog.get_logger()


@asynccontextmanager
async def lifespan(app: FastAPI):
    # ── Startup: load pHash index from DB ────────────────────────────────────
    log.info("cv_service_starting", host=settings.host, port=settings.port)
    try:
        db = SessionLocal()
        try:
            count = get_index().load(db)
            log.info("phash_index_ready", cards=count)
        finally:
            db.close()
    except Exception as exc:
        # Non-fatal — index can be rebuilt via POST /scan/rebuild-index
        log.warning(
            "phash_index_load_failed",
            error=str(exc),
            hint="Run POST /scan/rebuild-index once the DB is populated",
        )

    yield

    # ── Shutdown ──────────────────────────────────────────────────────────────
    log.info("cv_service_stopping")


app = FastAPI(
    title=settings.app_name,
    version="0.1.0",
    debug=settings.debug,
    lifespan=lifespan,
)

# ─── CORS ─────────────────────────────────────────────────────────────────────
# Only the API backend should call this service; restrict origins accordingly.
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3001"],
    allow_methods=["POST", "GET"],
    allow_headers=["*"],
)

# ─── Routes ───────────────────────────────────────────────────────────────────
app.include_router(health_router)
app.include_router(scan_router)
