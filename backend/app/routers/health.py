"""
Health Check Router

Used by:
  - Load balancers (Vercel, Railway) to verify the service is alive
  - Uptime monitoring (e.g., Better Uptime, Cronitor)
  - The extension itself can ping this on install to verify connectivity
"""

import logging
from fastapi import APIRouter
from app.schemas.compare import HealthResponse
from app.database import get_pool

logger = logging.getLogger(__name__)
router = APIRouter(tags=["health"])


@router.get("/health", response_model=HealthResponse)
async def health_check() -> HealthResponse:
    """
    Shallow health check — returns 200 if the process is alive.
    Does NOT check external dependencies (use /health/deep for that).
    """
    return HealthResponse(status="ok", database="not_checked")


@router.get("/health/deep", response_model=HealthResponse)
async def deep_health_check() -> HealthResponse:
    """
    Deep health check — verifies database connectivity.
    Don't use this for load balancer health checks (it adds DB load).
    Use it for your monitoring service at low frequency (every 5 minutes).
    """
    try:
        pool = await get_pool()
        async with pool.acquire() as conn:
            await conn.fetchval("SELECT 1")
        db_status = "connected"
    except Exception as e:
        logger.error("Database health check failed", extra={"error": str(e)})
        db_status = f"error: {str(e)[:100]}"

    return HealthResponse(
        status="ok" if db_status == "connected" else "degraded",
        database=db_status,
    )
