"""Agent Passport request/response contracts.

The read models deliberately never expose ``private_key_ciphertext``,
``private_key_nonce`` or ``private_key_kek_id``. Public keys are safe to
publish: they are the verification half of the passport.
"""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import Field, model_validator

from app.models.enums import AgentStatus
from app.schemas.common import (
    APIModel,
    CurrencyCode,
    KeyId,
    NonNegativeInt,
    ORMReadModel,
    PageMeta,
    PositiveInt,
    ScopeName,
    Timestamp,
)


class AgentCreate(APIModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1024)
    scopes: list[ScopeName] = Field(default_factory=list, max_length=32)
    currency: CurrencyCode = "USD"
    spend_limit_per_tx_minor: NonNegativeInt = 0
    spend_limit_daily_minor: NonNegativeInt = 0
    spend_limit_monthly_minor: NonNegativeInt = 0
    requires_hitl: bool = True

    @model_validator(mode="after")
    def _limits_ordered(self) -> AgentCreate:
        if not (
            self.spend_limit_per_tx_minor
            <= self.spend_limit_daily_minor
            <= self.spend_limit_monthly_minor
        ):
            raise ValueError(
                "spend limits must be ordered: per_tx <= daily <= monthly (minor units)"
            )
        return self


class AgentRead(ORMReadModel):
    id: UUID
    owner_id: UUID
    name: str
    description: str | None
    status: AgentStatus

    key_algorithm: str
    key_id: KeyId
    key_fingerprint: str
    public_key_jwk: dict[str, Any]
    passport_version: str
    passport_issued_at: Timestamp
    key_created_at: Timestamp
    key_rotated_at: Timestamp | None
    key_expires_at: Timestamp | None
    revoked_at: Timestamp | None

    scopes: list[str]
    currency: str
    spend_limit_per_tx_minor: int
    spend_limit_daily_minor: int
    spend_limit_monthly_minor: int
    requires_hitl: bool

    # --- Treasury wallet (Phase 4) -------------------------------------------
    budget_balance_minor: int
    budget_spent_daily_minor: int
    budget_spent_monthly_minor: int
    budget_last_reset_daily: Timestamp | None
    budget_last_reset_monthly: Timestamp | None

    created_at: Timestamp
    updated_at: Timestamp


class WalletRead(APIModel):
    """The spendable balance of an agent wallet."""

    agent_id: UUID
    currency: str
    balance_minor: int
    spent_daily_minor: int
    spent_monthly_minor: int
    limit_per_tx_minor: int
    limit_daily_minor: int
    limit_monthly_minor: int
    last_reset_daily: Timestamp | None
    last_reset_monthly: Timestamp | None


class WalletCreditRequest(APIModel):
    """Top up an agent wallet."""

    amount_minor: PositiveInt
    reason: str | None = Field(default=None, max_length=255)


class AgentPublicKey(ORMReadModel):
    """JWKS-shaped verification material for offline gateway checks."""

    key_id: KeyId
    key_algorithm: str
    public_key_jwk: dict[str, Any]
    key_fingerprint: str
    revoked_at: Timestamp | None


class AgentKeyRotate(APIModel):
    reason: str | None = Field(default=None, max_length=255)


class AgentRevokeRequest(APIModel):
    reason: str | None = Field(default=None, max_length=255)


class AgentListResponse(APIModel):
    items: list[AgentRead]
    page: PageMeta
