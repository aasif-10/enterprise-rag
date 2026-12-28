import os
from pathlib import Path
from typing import Literal

from pydantic_settings import BaseSettings, SettingsConfigDict

BACKEND_DIR = Path(__file__).resolve().parents[2]
ENV_FILE = BACKEND_DIR / f".env.{os.getenv('ENVIRONMENT', 'development')}"


class WorkerSettings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=ENV_FILE,
        extra="ignore",
    )

    environment: str

    pinecone_api_key: str
    pinecone_index_host: str
    pinecone_ready_timeout: int = 180
    embedding_model: str

    supabase_project_url: str
    supabase_api_key: str
    supabase_bucket_name: str

    database_url: str
    redis_url: str

    rius_api_key: str = ""
    rius_service_name: str = "quarry"
    rius_disabled: bool = True
    rius_capture_content: bool = False


class Settings(WorkerSettings):
    cors_origins: list[str]

    groq_api_key: str
    groq_model: str
    cohere_api_key: str

    rius_api_key: str
    rius_service_name: str
    rius_disabled: bool
    rius_capture_content: bool

    session_secret_key: str
    session_max_age: int
    cookie_secure: bool
    cookie_samesite: Literal["lax", "strict", "none"]
    demo_email: str
    demo_password: str
    demo_user_id: str


def get_settings() -> WorkerSettings | Settings:
    if os.getenv("APP_ROLE") == "worker":
        return WorkerSettings()
    return Settings()
