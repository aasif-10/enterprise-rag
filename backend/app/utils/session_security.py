import time

import jwt

from app.core.settings import get_settings


def create_session_token(user_id: str) -> str:
    """Create a signed JWT session token containing the user ID."""
    settings = get_settings()
    if not settings.session_secret_key:
        raise RuntimeError("SESSION_SECRET_KEY is not configured.")
    payload = {
        "sub": user_id,
        "exp": int(time.time()) + settings.session_max_age,
    }
    return jwt.encode(payload, settings.session_secret_key, algorithm="HS256")


def verify_session_token(token: str) -> str | None:
    """Verify a JWT session token and return the user ID if valid."""
    secret = get_settings().session_secret_key
    if not secret:
        return None
    try:
        payload = jwt.decode(
            token,
            secret,
            algorithms=["HS256"],
        )
        return payload.get("sub")
    except jwt.PyJWTError:
        return None
