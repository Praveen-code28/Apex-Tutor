from __future__ import annotations

from functools import cached_property
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

PROJECT_ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    """Environment-driven configuration. No secrets have defaults."""

    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
    )

    app_env: str = "development"
    api_prefix: str = "/api/v1"
    api_port: int = 8000
    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"

    database_url: str = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
    auto_migrate: bool = True
    auto_seed: bool = True

    # Local Ollama inference. No API keys are used for chat, critic, or embeddings.
    ollama_base_url: str = "http://localhost:11434"
    primary_local_model: str = "qwen3.5:9b"
    # Optional smaller model for the critic. Empty reuses the primary model.
    ollama_critic_model: str = ""
    ollama_embedding_model: str = "nomic-embed-text"
    embedding_dim: int = 768
    # Thinking models can spend the token budget reasoning and return empty content.
    ollama_think: bool = False

    allow_hash_embeddings: bool = True

    # Sarvam AI (optional)
    sarvam_api_key: str = ""
    sarvam_stt_model: str = "saaras:v4"
    sarvam_tts_model: str = "bulbul:v4-flash"
    sarvam_default_speaker: str = "simran_en_customer"

    migrations_dir: Path = PROJECT_ROOT / "supabase" / "migrations"
    seed_file: Path = PROJECT_ROOT / "supabase" / "seed.sql"

    @cached_property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def is_production(self) -> bool:
        return self.app_env.lower() in {"production", "prod"}

    def require(self, value: str, name: str) -> str:
        if not value:
            raise RuntimeError(f"{name} is required for this operation")
        return value
