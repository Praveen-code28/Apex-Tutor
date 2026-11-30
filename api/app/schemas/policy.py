"""Policy request/response contracts."""

from __future__ import annotations

from typing import Any
from uuid import UUID

from pydantic import Field, model_validator

from app.models.enums import PolicyEffect
from app.schemas.common import (
    APIModel,
    CurrencyCode,
    DomainName,
    NonNegativeInt,
    ORMReadModel,
    PositiveInt,
    Timestamp,
    ToolName,
)


class PolicyCreate(APIModel):
    name: str = Field(min_length=1, max_length=120)
    description: str | None = Field(default=None, max_length=1024)
    effect: PolicyEffect = PolicyEffect.ALLOW
    priority: NonNegativeInt = 100
    is_active: bool = True

    rate_limit_per_minute: PositiveInt | None = None
    rate_limit_per_day: PositiveInt | None = None

    currency: CurrencyCode = "USD"
    max_amount_per_tx_minor: NonNegativeInt = 0
    max_amount_per_day_minor: NonNegativeInt = 0
    max_amount_per_month_minor: NonNegativeInt = 0
    requires_hitl_above_minor: NonNegativeInt | None = None

    allowed_tools: list[ToolName] = Field(default_factory=list, max_length=128)
    allowed_domains: list[DomainName] = Field(default_factory=list, max_length=128)
    denied_domains: list[DomainName] = Field(default_factory=list, max_length=128)

    rules: dict[str, Any] = Field(default_factory=dict)
    effective_from: Timestamp | None = None
    effective_to: Timestamp | None = None

    @model_validator(mode="after")
    def _validate(self) -> PolicyCreate:
        if not (
            self.max_amount_per_tx_minor
            <= self.max_amount_per_day_minor
            <= self.max_amount_per_month_minor
        ):
            raise ValueError("amount ceilings must be ordered: per_tx <= per_day <= per_month")
        if self.effective_from and self.effective_to:
            if self.effective_to <= self.effective_from:
                raise ValueError("effective_to must be after effective_from")
        overlap = set(self.allowed_domains) & set(self.denied_domains)
        if overlap:
            raise ValueError(f"domains cannot be both allowed and denied: {sorted(overlap)}")
        return self


class PolicyRead(ORMReadModel):
    id: UUID
    agent_id: UUID
    created_by_id: UUID | None
    name: str
    description: str | None
    version: int
    is_active: bool
    effect: PolicyEffect
    priority: int
    rate_limit_per_minute: int | None
    rate_limit_per_day: int | None
    currency: str
    max_amount_per_tx_minor: int
    max_amount_per_day_minor: int
    max_amount_per_month_minor: int
    requires_hitl_above_minor: int | None
    allowed_tools: list[str]
    allowed_domains: list[str]
    denied_domains: list[str]
    rules: dict[str, Any]
    effective_from: Timestamp
    effective_to: Timestamp | None
    created_at: Timestamp
    updated_at: Timestamp
