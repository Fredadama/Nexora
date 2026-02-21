"""
Database connection pool using asyncpg.

WHY ASYNCPG OVER SQLALCHEMY:
- asyncpg is a native async PostgreSQL driver — no sync wrappers
- 2-3x faster than psycopg2 for I/O-bound queries
- Direct SQL gives you full control and predictable query plans
- For MVP simplicity, raw SQL is easier to reason about than ORM magic

The pool is created on application startup and shared across all requests.
This avoids the overhead of creating a new connection for each request —
connections are expensive (SSL handshake, auth, etc.).
"""

import asyncpg
import logging
from app.config import get_settings

logger = logging.getLogger(__name__)

# Module-level pool — initialized once at startup
_pool: asyncpg.Pool | None = None


async def create_pool() -> asyncpg.Pool:
    """Create and return the connection pool. Called once at startup."""
    settings = get_settings()

    pool = await asyncpg.create_pool(
        dsn=settings.database_url,
        min_size=settings.db_pool_min_size,
        max_size=settings.db_pool_max_size,
        command_timeout=10,  # Kill queries that take more than 10s
        server_settings={
            "application_name": "nexora-api",
            "jit": "off",  # JIT warmup adds latency for short queries
        },
    )

    logger.info(
        "Database pool created",
        extra={"min_size": settings.db_pool_min_size, "max_size": settings.db_pool_max_size},
    )

    return pool


async def get_pool() -> asyncpg.Pool:
    """Get the global pool. Raises if not initialized."""
    if _pool is None:
        raise RuntimeError("Database pool not initialized. Call init_db() at startup.")
    return _pool


async def init_db():
    """Initialize the database pool. Called from FastAPI lifespan."""
    global _pool
    _pool = await create_pool()


async def close_db():
    """Close all pool connections. Called from FastAPI lifespan on shutdown."""
    global _pool
    if _pool:
        await _pool.close()
        _pool = None
        logger.info("Database pool closed")
