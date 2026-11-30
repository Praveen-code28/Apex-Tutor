"""Policy: versioned, immutable-once-active authorization rules for an Agent.

Policies are evaluated by the gateway before a tool call or a treasury debit.
Edits create a new version; the previous version is deactivated in the same
transaction, so the audit trail can always reconstruct the rule set that was in
force at the time of an intercept.
"""

from __future__ import annotations

import uuid
from datetime import datetime
from typing import TYPE_CHECKING, Any

from sqlalchemy import (
    BigInteger,
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import PolicyEffect, pg_enum

if TYPE_CHECKING:
    from app.models.agent import Agent
    from app.models.audit_log import AuditLog
    from app.models.user import User


class Policy(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "policies"

    agent_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    created_by_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )

    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1, server_default="1")
    is_active: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )
    effect: Mapped[PolicyEffect] = mapped_column(
        pg_enum(PolicyEffect, "policy_effect"),
        nullable=False,
        default=PolicyEffect.ALLOW,
        server_default=PolicyEffect.ALLOW.value,
    )
    # Lower number wins when several policies match the same request.
    priority: Mapped[int] = mapped_column(
        Integer, nullable=False, default=100, server_default="100"
    )

    # --- Rate limiting (Redis fast path, Postgres as source of truth) ------
    rate_limit_per_minute: Mapped[int | None] = mapped_column(Integer, nullable=True)
    rate_limit_per_day: Mapped[int | None] = mapped_column(Integer, nullable=True)

    # --- Spend ceilings (minor units; 0 means "no spend permitted") --------
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="USD", server_default="USD"
    )
    max_amount_per_tx_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    max_amount_per_day_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    max_amount_per_month_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    # Above this amount the call pauses for a human approval (Phase 3 HITL).
    requires_hitl_above_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)

    # --- Capability allow-lists -------------------------------------------
    allowed_tools: Mapped[list[str]] = mapped_column(
        nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    allowed_domains: Mapped[list[str]] = mapped_column(
        nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )
    denied_domains: Mapped[list[str]] = mapped_column(
        nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )

    # Machine-readable rule tree (kept opaque to the DB, validated by the
    # gateway's policy compiler before it is written).
    rules: Mapped[dict[str, Any]] = mapped_column(
        default=dict, server_default=text("'{}'::jsonb"), nullable=False
    )

    effective_from: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    effective_to: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)

    agent: Mapped[Agent] = relationship(back_populates="policies")
    created_by: Mapped[User | None] = relationship()
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="policy",
        passive_deletes=True,
    )

    __table_args__ = (
        UniqueConstraint("agent_id", "name", "version", name="agent_id_name_version"),
        CheckConstraint("version > 0", name="version_positive"),
        CheckConstraint("priority >= 0", name="priority_non_negative"),
        CheckConstraint("max_amount_per_tx_minor >= 0", name="per_tx_non_negative"),
        CheckConstraint("max_amount_per_day_minor >= 0", name="per_day_non_negative"),
        CheckConstraint("max_amount_per_month_minor >= 0", name="per_month_non_negative"),
        CheckConstraint(
            "max_amount_per_tx_minor <= max_amount_per_day_minor"
            " AND max_amount_per_day_minor <= max_amount_per_month_minor",
            name="amounts_ordered",
        ),
        CheckConstraint(
            "rate_limit_per_minute IS NULL OR rate_limit_per_minute > 0",
            name="rate_per_minute_positive",
        ),
        CheckConstraint(
            "rate_limit_per_day IS NULL OR rate_limit_per_day > 0",
            name="rate_per_day_positive",
        ),
        CheckConstraint(
            "effective_to IS NULL OR effective_to > effective_from",
            name="effective_window_ordered",
        ),
        CheckConstraint("char_length(currency) = 3", name="currency_iso4217"),
        # Exactly one active version per (agent, policy name).
        Index(
            "uq_policies_agent_id_name_active",
            "agent_id",
            "name",
            unique=True,
            postgresql_where=text("is_active"),
        ),
        Index("ix_policies_agent_id_priority", "agent_id", "priority"),
    )
