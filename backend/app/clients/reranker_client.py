from functools import lru_cache

import cohere

from app.core.settings import get_settings


@lru_cache(maxsize=1)
def get_reranker_client() -> cohere.AsyncClientV2:
    """Initialize and return the cached async Cohere v2 client for reranking."""
    settings = get_settings()
    if not settings.cohere_api_key:
        raise RuntimeError("COHERE_API_KEY is not configured.")
    return cohere.AsyncClientV2(api_key=settings.cohere_api_key)
