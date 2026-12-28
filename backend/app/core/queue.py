from functools import lru_cache

from redis import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError
from rq import Queue

from app.core.settings import get_settings


@lru_cache(maxsize=1)
def get_redis_connection() -> Redis:
    """Create and cache a binary-safe Redis client for RQ."""
    settings = get_settings()
    return Redis.from_url(
        settings.redis_url,
        health_check_interval=30,
        socket_keepalive=True,
        retry_on_timeout=True,
        retry_on_error=[RedisConnectionError, RedisTimeoutError],
    )


def get_ingestion_queue() -> Queue:
    """Return the Redis-backed RQ queue for document ingestion."""
    return Queue(
        "document-ingestion",
        connection=get_redis_connection(),
        default_timeout=900,
    )