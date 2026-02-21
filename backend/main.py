"""
Nexora API — Main Entry Point

FastAPI application with lifespan management for the database pool.

WHY FASTAPI OVER EXPRESS (Node.js):
1. Python's async/await ecosystem is mature for I/O-heavy workloads
2. Pydantic gives us automatic request validation and OpenAPI docs for free
3. The OpenAI Python SDK is the reference implementation — no wrapper awkwardness
4. asyncpg is faster than any Node PostgreSQL driver for raw throughput
5. Easier to add ML/data processing later (scipy, numpy, etc.) if needed

The performance tradeoff: FastAPI cold starts on serverless are slower than
Express (~800ms vs ~200ms). For Vercel, pin to a persistent server (Railway,
Render, or Vercel Fluid Compute) once you're past MVP.

To run locally:
    cd backend
    cp .env.example .env  # fill in your values
    pip install -r requirements.txt
    uvicorn main:app --reload --port 8000
"""

import logging
import logging.config
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse
from pydantic import ValidationError

from app.config import get_settings
from app.database import init_db, close_db
from app.routers import compare, health

# ─── Logging Setup ────────────────────────────────────────────────────────────

settings = get_settings()

logging.basicConfig(
    level=getattr(logging, settings.log_level.upper(), logging.INFO),
    format="%(asctime)s | %(levelname)-8s | %(name)s | %(message)s",
    datefmt="%Y-%m-%d %H:%M:%S",
)

logger = logging.getLogger(__name__)

# ─── Application Lifespan ─────────────────────────────────────────────────────

@asynccontextmanager
async def lifespan(app: FastAPI):
    """
    Manages startup and shutdown resources.

    On startup:
    - Create the database connection pool
    - Verify connectivity

    On shutdown:
    - Gracefully close all pool connections

    This pattern ensures no connections leak between restarts.
    """
    logger.info("Starting Nexora API", extra={"environment": settings.environment})

    await init_db()
    logger.info("Database pool ready")

    yield  # Application runs here

    logger.info("Shutting down Nexora API")
    await close_db()


# ─── FastAPI App ──────────────────────────────────────────────────────────────

app = FastAPI(
    title="Nexora Procurement Intelligence API",
    description="Real-time product price comparison for procurement teams",
    version="1.0.0",
    docs_url="/docs" if not settings.is_production else None,   # Hide docs in production
    redoc_url="/redoc" if not settings.is_production else None,
    lifespan=lifespan,
)

# ─── CORS ─────────────────────────────────────────────────────────────────────
# Allow the Chrome extension and your frontend dashboard to call the API.
# In production, replace "*" with your actual extension ID and dashboard URL.

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.origins_list if settings.is_production else ["*"],
    allow_credentials=True,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-Extension-Version"],
)

# ─── Error Handlers ───────────────────────────────────────────────────────────

@app.exception_handler(ValidationError)
async def validation_error_handler(request: Request, exc: ValidationError):
    """Return clean validation errors instead of 500s for bad input."""
    return JSONResponse(
        status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
        content={"detail": exc.errors()},
    )


@app.exception_handler(Exception)
async def generic_error_handler(request: Request, exc: Exception):
    """Catch-all handler. Log the error but don't leak internals to clients."""
    logger.error("Unhandled exception", exc_info=exc, extra={"path": request.url.path})
    return JSONResponse(
        status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
        content={"detail": "An internal error occurred. Our team has been notified."},
    )

# ─── Routers ──────────────────────────────────────────────────────────────────

app.include_router(health.router)
app.include_router(compare.router)


@app.get("/", include_in_schema=False)
async def root():
    return {"service": "Nexora API", "version": "1.0.0", "status": "running"}
