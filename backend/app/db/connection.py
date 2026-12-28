import logging
from contextlib import asynccontextmanager, contextmanager
from pathlib import Path

from psycopg.rows import dict_row
from psycopg_pool import AsyncConnectionPool, ConnectionPool

from app.core.settings import get_settings

logger = logging.getLogger(__name__)
_pool: ConnectionPool | None = None
_async_pool: AsyncConnectionPool | None = None


def init_pool() -> ConnectionPool:
    """Create (or return) the shared sync PostgreSQL connection pool for workers."""
    global _pool
    if _pool is None:
        settings = get_settings()
        if not settings.database_url:
            raise RuntimeError("DATABASE_URL is missing from .env")

        _pool = ConnectionPool(
            conninfo=settings.database_url,
            min_size=1,
            max_size=5,
            timeout=10.0,
            max_idle=300,
            max_lifetime=1800,
            check=ConnectionPool.check_connection,
            kwargs={"row_factory": dict_row, "connect_timeout": 10},
            open=True,
        )
    return _pool


def close_pool() -> None:
    """Close all pooled sync database connections on worker shutdown."""
    global _pool
    if _pool is not None:
        _pool.close()
        _pool = None
        logger.info("Sync database connection pool closed")


@contextmanager
def connection():
    """Borrow a pooled sync PostgreSQL connection and return it on exit."""
    with init_pool().connection() as conn:
        yield conn


async def init_async_pool() -> AsyncConnectionPool:
    """Create (or return) the shared async PostgreSQL connection pool for FastAPI."""
    global _async_pool
    if _async_pool is None:
        settings = get_settings()
        if not settings.database_url:
            raise RuntimeError("DATABASE_URL is missing from .env")

        _async_pool = AsyncConnectionPool(
            conninfo=settings.database_url,
            min_size=1,
            max_size=5,
            timeout=10.0,
            max_idle=300,
            max_lifetime=1800,
            check=AsyncConnectionPool.check_connection,
            kwargs={"row_factory": dict_row, "connect_timeout": 10},
            open=False,
        )
        await _async_pool.open()
    return _async_pool


async def close_async_pool() -> None:
    """Close all pooled async database connections on FastAPI shutdown."""
    global _async_pool
    if _async_pool is not None:
        await _async_pool.close()
        _async_pool = None
        logger.info("Async database connection pool closed")


@asynccontextmanager
async def async_connection():
    """Borrow an async pooled PostgreSQL connection and return it on exit."""
    pool = await init_async_pool()
    async with pool.connection() as conn:
        yield conn


async def initialize_database() -> None:
    """Run schema.sql statements to ensure required database tables exist."""
    schema_path = Path(__file__).parent / "schema.sql"
    schema = schema_path.read_text(encoding="utf-8")

    async with async_connection() as conn:
        await conn.execute(schema)

    logger.info("Database schema initialized successfully")
