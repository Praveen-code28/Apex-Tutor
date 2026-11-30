"""Typed, fail-fast application configuration.

Every value is validated at import time by pydantic-settings. A misconfigured
process refuses to boot instead of failing halfway through a request.
"""

from __future__ import annotations

from functools import lru_cache
from typing import Annotated, Literal, cast

from pydantic import (
    Field,
    PostgresDsn,
    RedisDsn,
    SecretStr,
    field_validator,
    model_validator,
)
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict

Environment = Literal["local", "test", "staging", "production"]

_DEV_SECRET = "dev-only-insecure-secret-key-change-me"  # noqa: S105 - sentinel, not a credential


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env",),
        env_file_encoding="utf-8",
        env_prefix="AEGIS_",
        case_sensitive=False,
        extra="ignore",
    )

    # --- Application -------------------------------------------------------
    app_name: str = "AegisPass API"
    app_env: Environment = "local"
    debug: bool = False
    api_v1_prefix: str = "/api/v1"
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR", "CRITICAL"] = "INFO"

    # --- HTTP --------------------------------------------------------------
    # ``NoDecode`` keeps pydantic-settings from JSON-parsing the raw env value so
    # the comma-separated validator below can handle it.
    cors_origins: Annotated[list[str], NoDecode] = Field(
        default_factory=lambda: ["http://localhost:3000"]
    )

    # --- PostgreSQL --------------------------------------------------------
    # 127.0.0.1 rather than localhost: on Windows, "localhost" resolves to ::1
    # first and each connection stalls ~2s waiting for the IPv6 attempt.
    database_url: PostgresDsn = Field(
        default=cast(
            PostgresDsn, "postgresql+asyncpg://aegis:aegis_local_dev@127.0.0.1:5433/aegispass"
        )
    )
    db_echo: bool = False
    db_pool_size: int = Field(default=10, ge=1, le=100)
    db_max_overflow: int = Field(default=20, ge=0, le=100)
    db_pool_timeout_seconds: float = Field(default=30.0, gt=0)
    db_pool_recycle_seconds: int = Field(default=1800, ge=0)
    db_statement_timeout_ms: int = Field(default=15_000, ge=100)

    # --- Redis -------------------------------------------------------------
    redis_url: RedisDsn = Field(default=cast(RedisDsn, "redis://127.0.0.1:6379/0"))

    # --- Security ----------------------------------------------------------
    # Signs short-lived session material (WebAuthn challenges, CSRF, cookies).
    secret_key: SecretStr = SecretStr(_DEV_SECRET)
    # AES-256-GCM key-encryption key that wraps Agent Passport ed25519 private
    # keys at rest (base64, 32 bytes). Provisioned via a KMS/secret manager in
    # staging and production; required before Phase 2 key minting is enabled.
    agent_key_wrap_key: SecretStr | None = None
    agent_key_kek_id: str = "kek-local-v1"

    # --- WebAuthn (human owners) -------------------------------------------
    webauthn_rp_id: str = "localhost"
    webauthn_rp_name: str = "AegisPass"
    webauthn_origin: str = "http://localhost:3000"
    webauthn_challenge_ttl_seconds: int = Field(default=300, ge=30, le=900)

    # --- Human session -----------------------------------------------------
    session_cookie_name: str = "aegis_session"
    session_ttl_seconds: int = Field(default=28_800, ge=300, le=86_400)
    session_cookie_secure: bool = False
    session_issuer: str = "aegispass-api"
    session_audience: str = "aegispass-web"

    # --- Agent Passport (JWT) ---------------------------------------------
    passport_issuer: str = "aegispass-api"
    passport_audience: str = "aegispass-gateway"
    passport_ttl_seconds: int = Field(default=300, ge=30, le=900)
    passport_clock_skew_seconds: int = Field(default=30, ge=0, le=300)

    # --- RFC 9421 HTTP Message Signatures ---------------------------------
    http_signature_max_age_seconds: int = Field(default=300, ge=30, le=900)

    @field_validator("database_url", mode="before")
    @classmethod
    def _force_asyncpg_driver(cls, value: object) -> object:
        """Accept a plain ``postgresql://`` URL but always use asyncpg."""
        if isinstance(value, str) and value.startswith("postgresql://"):
            return value.replace("postgresql://", "postgresql+asyncpg://", 1)
        return value

    @field_validator("cors_origins", mode="before")
    @classmethod
    def _split_origins(cls, value: object) -> object:
        """Allow ``AEGIS_CORS_ORIGINS=http://a:3000,http://b:3000``."""
        if isinstance(value, str):
            return [origin.strip() for origin in value.split(",") if origin.strip()]
        return value

    @model_validator(mode="after")
    def _guard_production(self) -> Settings:
        if self.app_env == "production":
            if self.secret_key.get_secret_value() == _DEV_SECRET:
                raise ValueError("AEGIS_SECRET_KEY must be set in production")
            if self.agent_key_wrap_key is None:
                raise ValueError("AEGIS_AGENT_KEY_WRAP_KEY must be set in production")
            if self.debug:
                raise ValueError("AEGIS_DEBUG must be false in production")
            if not self.webauthn_origin.startswith("https://"):
                raise ValueError("AEGIS_WEBAUTHN_ORIGIN must be https in production")
            if not self.session_cookie_secure:
                raise ValueError("AEGIS_SESSION_COOKIE_SECURE must be true in production")
        return self

    @property
    def database_dsn(self) -> str:
        return str(self.database_url)

    @property
    def is_production(self) -> bool:
        return self.app_env == "production"


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
