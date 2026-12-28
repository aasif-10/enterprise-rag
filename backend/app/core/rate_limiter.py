from fastapi import HTTPException, Request, status
from redis.asyncio import Redis
from redis.exceptions import ConnectionError as RedisConnectionError
from redis.exceptions import TimeoutError as RedisTimeoutError

from app.core.settings import get_settings

_rate_limit_redis: Redis | None = None


def get_rate_limit_redis() -> Redis:
    """Create and return the shared async Redis client used for rate limiting."""
    global _rate_limit_redis
    if _rate_limit_redis is None:
        settings = get_settings()
        _rate_limit_redis = Redis.from_url(
            settings.redis_url,
            decode_responses=True,
            health_check_interval=30,
            socket_keepalive=True,
            retry_on_timeout=True,
            retry_on_error=[RedisConnectionError, RedisTimeoutError],
        )
    return _rate_limit_redis


async def close_rate_limit_redis() -> None:
    """Close the async Redis rate-limiter client on shutdown."""
    global _rate_limit_redis
    if _rate_limit_redis is not None:
        await _rate_limit_redis.aclose()
        _rate_limit_redis = None


def rate_limit(max_requests: int, window_seconds: int):
    """FastAPI dependency enforcing an async fixed-window Redis rate limit."""

    async def dependency(request: Request) -> None:
        user_id = getattr(request.state, "user_id", None)
        if user_id:
            identifier = f"user:{user_id}"
        else:
            forwarded = request.headers.get("x-forwarded-for")
            ip = (
                forwarded.split(",")[0].strip()
                if forwarded
                else (request.client.host if request.client else "unknown")
            )
            identifier = f"ip:{ip}"

        key = f"rl:{request.url.path}:{identifier}"
        redis = get_rate_limit_redis()

        async with redis.pipeline() as pipe:
            pipe.incr(key)
            pipe.ttl(key)
            count, ttl = await pipe.execute()

        if count == 1 or ttl == -1:
            await redis.expire(key, window_seconds)

        if count > max_requests:
            raise HTTPException(
                status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                detail="Too many requests. Please try again later.",
            )

    return dependency
