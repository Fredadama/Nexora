"""
Application configuration.

Uses pydantic-settings to load from environment variables.
All settings have sensible defaults for development.

WHY PYDANTIC-SETTINGS:
It validates your config at startup and gives you a clear error if a required
variable is missing — instead of a cryptic KeyError at runtime.
"""

from pydantic_settings import BaseSettings, SettingsConfigDict
from functools import lru_cache


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    # ── Database ────────────────────────────────────────────────────────
    database_url: str = "postgresql://postgres:postgres@localhost:5432/nexora"

    # Connection pool sizing:
    # min_size=2 keeps warm connections ready; max_size=10 prevents overloading DB
    db_pool_min_size: int = 2
    db_pool_max_size: int = 10

    # ── OpenAI ─────────────────────────────────────────────────────────
    openai_api_key: str = ""
    openai_model: str = "gpt-4o-mini"  # Cheap, fast, sufficient for classification

    # ── App ─────────────────────────────────────────────────────────────
    environment: str = "development"
    log_level: str = "INFO"
    allowed_origins: str = "*"  # Restrict to extension ID in production

    # Response SLA target in ms (used for logging slow requests)
    response_time_sla_ms: int = 2000

    @property
    def is_production(self) -> bool:
        return self.environment.lower() == "production"

    @property
    def origins_list(self) -> list[str]:
        return [o.strip() for o in self.allowed_origins.split(",")]


@lru_cache
def get_settings() -> Settings:
    """
    Cached settings instance. lru_cache means this is created once and reused.
    Call get_settings() anywhere you need config — it won't re-read the file.
    """
    return Settings()
