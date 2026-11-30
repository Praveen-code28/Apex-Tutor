"""Agent: a non-human principal holding an ed25519 Agent Passport.

Private key material is never stored in the clear. The API wraps the ed25519
seed with AES-256-GCM under a key-encryption key (``AEGIS_AGENT_KEY_WRAP_KEY``)
and persists only ciphertext, nonce and the KEK version used, so rotation is a
re-wrap operation rather than a re-issue of every passport.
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
    LargeBinary,
    String,
    UniqueConstraint,
    text,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin
from app.models.enums import AgentStatus, pg_enum

if TYPE_CHECKING:
    from app.models.audit_log import AuditLog
    from app.models.policy import Policy
    from app.models.user import User


class Agent(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "agents"

    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    description: Mapped[str | None] = mapped_column(String(1024), nullable=True)
    status: Mapped[AgentStatus] = mapped_column(
        pg_enum(AgentStatus, "agent_status"),
        nullable=False,
        default=AgentStatus.ACTIVE,
        server_default=AgentStatus.ACTIVE.value,
    )

    # --- Agent Passport: identity -----------------------------------------
    key_algorithm: Mapped[str] = mapped_column(
        String(32), nullable=False, default="Ed25519", server_default="Ed25519"
    )
    # JOSE key id (``kid``) referenced by the agent-passport+jwt header.
    key_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    # Raw 32-byte ed25519 public key + canonical JWK for offline verification.
    public_key: Mapped[bytes] = mapped_column(LargeBinary(32), nullable=False)
    public_key_jwk: Mapped[dict[str, Any]] = mapped_column(nullable=False)
    # SHA-256 hex digest of the public key: cheap lookup and revocation handle.
    key_fingerprint: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)

    # --- Agent Passport: wrapped private key (server-side signing) ---------
    private_key_ciphertext: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    private_key_nonce: Mapped[bytes | None] = mapped_column(LargeBinary(12), nullable=True)
    private_key_kek_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    key_created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    key_rotated_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    key_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revocation_reason: Mapped[str | None] = mapped_column(String(255), nullable=True)

    # --- Agent Passport: claims -------------------------------------------
    passport_version: Mapped[str] = mapped_column(
        String(16), nullable=False, default="1.0", server_default="1.0"
    )
    passport_issued_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), nullable=False, server_default=text("now()")
    )
    # Capability scopes, e.g. ``treasury:debit``, ``tools:e2b:execute``.
    scopes: Mapped[list[str]] = mapped_column(
        nullable=False, default=list, server_default=text("'{}'::varchar[]")
    )

    # --- Treasury guardrails (denormalised fast path) ----------------------
    currency: Mapped[str] = mapped_column(
        String(3), nullable=False, default="USD", server_default="USD"
    )
    spend_limit_per_tx_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    spend_limit_daily_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    spend_limit_monthly_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    requires_hitl: Mapped[bool] = mapped_column(
        Boolean, nullable=False, default=True, server_default="true"
    )

    # --- Treasury budget tracking (Phase 4) ---------------------------------
    # Current available balance (credits - debits). Updated transactionally.
    budget_balance_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    # Amount spent in the current day (resets at midnight UTC).
    budget_spent_daily_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    # Amount spent in the current month (resets on 1st of month UTC).
    budget_spent_monthly_minor: Mapped[int] = mapped_column(
        BigInteger, nullable=False, default=0, server_default="0"
    )
    # Timestamp of last daily reset (used to detect day rollover).
    budget_last_reset_daily: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )
    # Timestamp of last monthly reset (used to detect month rollover).
    budget_last_reset_monthly: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), nullable=True
    )

    attributes: Mapped[dict[str, Any]] = mapped_column(
        default=dict, server_default=text("'{}'::jsonb"), nullable=False
    )

    owner: Mapped[User] = relationship(back_populates="agents")
    policies: Mapped[list[Policy]] = relationship(
        back_populates="agent",
        cascade="all, delete-orphan",
        passive_deletes=True,
        order_by="Policy.priority",
    )
    audit_logs: Mapped[list[AuditLog]] = relationship(
        back_populates="agent",
        passive_deletes=True,
    )

    __table_args__ = (
        UniqueConstraint("owner_id", "name", name="owner_id_name"),
        CheckConstraint("octet_length(public_key) = 32", name="ed25519_public_key_len"),
        CheckConstraint(
            "private_key_ciphertext IS NULL OR octet_length(private_key_nonce) = 12",
            name="gcm_nonce_len",
        ),
        CheckConstraint(
            "status <> 'revoked' OR revoked_at IS NOT NULL",
            name="revoked_requires_timestamp",
        ),
        CheckConstraint("spend_limit_per_tx_minor >= 0", name="per_tx_limit_non_negative"),
        CheckConstraint("spend_limit_daily_minor >= 0", name="daily_limit_non_negative"),
        CheckConstraint("spend_limit_monthly_minor >= 0", name="monthly_limit_non_negative"),
        CheckConstraint(
            "spend_limit_per_tx_minor <= spend_limit_daily_minor"
            " AND spend_limit_daily_minor <= spend_limit_monthly_minor",
            name="spend_limits_ordered",
        ),
        # Budget tracking constraints
        CheckConstraint(
            "budget_balance_minor >= 0", name="budget_balance_non_negative"
        ),
        CheckConstraint(
            "budget_spent_daily_minor >= 0", name="budget_spent_daily_non_negative"
        ),
        CheckConstraint(
            "budget_spent_monthly_minor >= 0", name="budget_spent_monthly_non_negative"
        ),
        # A ceiling of 0 means "unlimited" (the same convention the treasury
        # service uses), so the guard must not reject spend when the ceiling
        # is unset.
        CheckConstraint(
            "spend_limit_daily_minor = 0"
            " OR budget_spent_daily_minor <= spend_limit_daily_minor",
            name="daily_spent_within_limit",
        ),
        CheckConstraint(
            "spend_limit_monthly_minor = 0"
            " OR budget_spent_monthly_minor <= spend_limit_monthly_minor",
            name="monthly_spent_within_limit",
        ),
        CheckConstraint("char_length(currency) = 3", name="currency_iso4217"),
        Index("ix_agents_owner_status", "owner_id", "status"),
    )
