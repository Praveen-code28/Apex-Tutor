"""AuditLog: append-only, hash-chained record of every gateway decision.

One row per intercept. Treasury debits, policy verdicts and passport
verification results are recorded on the same row as the request they belong
to, so a single ordered read reconstructs exactly what the gateway saw, what it
decided, and what it moved.

Immutability is enforced twice:
  * the ORM exposes no update/delete helpers and the API never exposes writes;
  * a Postgres trigger rejects UPDATE/DELETE at the storage layer (installed by
    the initial Alembic migration).

``entry_hash`` is SHA-256 over the canonical row payload plus ``prev_hash``,
forming a tamper-evident chain per tenant. A nightly verifier can walk the
chain and pinpoint the first rewritten row.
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
    Identity,
    Index,
    Integer,
    LargeBinary,
    String,
    func,
    text,
)
from sqlalchemy.dialects.postgresql import INET
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, UUIDPrimaryKeyMixin
from app.models.enums import ActorType, AuditOutcome, pg_enum

if TYPE_CHECKING:
    from app.models.agent import Agent
    from app.models.policy import Policy
    from app.models.user import User


class AuditLog(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "audit_logs"

    # Monotonic insert order. Identity columns are gap-tolerant but never
    # reorder, which is exactly what the hash chain needs.
    sequence: Mapped[int] = mapped_column(
        BigInteger, Identity(always=True), nullable=False, unique=True
    )

    # --- What happened -----------------------------------------------------
    event_type: Mapped[str] = mapped_column(String(64), nullable=False, index=True)
    outcome: Mapped[AuditOutcome] = mapped_column(
        pg_enum(AuditOutcome, "audit_outcome"), nullable=False
    )
    reason_code: Mapped[str | None] = mapped_column(String(64), nullable=True)
    actor_type: Mapped[ActorType] = mapped_column(
        pg_enum(ActorType, "actor_type"),
        nullable=False,
        default=ActorType.AGENT,
        server_default=ActorType.AGENT.value,
    )

    # --- Who ---------------------------------------------------------------
    agent_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("agents.id", ondelete="SET NULL"), nullable=True, index=True
    )
    actor_user_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("users.id", ondelete="SET NULL"), nullable=True
    )
    # ``kid`` from the verified agent-passport+jwt, retained even after the
    # agent is deleted so historical signatures remain attributable.
    passport_key_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    signature_verified: Mapped[bool | None] = mapped_column(Boolean, nullable=True)

    # --- Correlation -------------------------------------------------------
    trace_id: Mapped[str | None] = mapped_column(String(64), nullable=True, index=True)
    request_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    idempotency_key: Mapped[str | None] = mapped_column(String(128), nullable=True, index=True)

    # --- Gateway intercept ------------------------------------------------
    http_method: Mapped[str | None] = mapped_column(String(16), nullable=True)
    path: Mapped[str | None] = mapped_column(String(2048), nullable=True)
    route: Mapped[str | None] = mapped_column(String(255), nullable=True)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    latency_ms: Mapped[int | None] = mapped_column(Integer, nullable=True)
    source_ip: Mapped[str | None] = mapped_column(INET, nullable=True)
    user_agent: Mapped[str | None] = mapped_column(String(512), nullable=True)

    # --- Policy verdict ----------------------------------------------------
    policy_id: Mapped[uuid.UUID | None] = mapped_column(
        ForeignKey("policies.id", ondelete="SET NULL"), nullable=True
    )
    policy_version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    tool_name: Mapped[str | None] = mapped_column(String(128), nullable=True)
    tool_provider: Mapped[str | None] = mapped_column(String(64), nullable=True)

    # --- Treasury deduction ------------------------------------------------
    amount_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    currency: Mapped[str | None] = mapped_column(String(3), nullable=True)
    balance_before_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    balance_after_minor: Mapped[int | None] = mapped_column(BigInteger, nullable=True)
    # Links to the Phase 4 double-entry ledger row that settled this debit.
    ledger_entry_id: Mapped[uuid.UUID | None] = mapped_column(nullable=True)
    stripe_authorization_id: Mapped[str | None] = mapped_column(String(64), nullable=True)
    payment_status: Mapped[str | None] = mapped_column(String(32), nullable=True)

    # --- Redacted payloads -------------------------------------------------
    request_payload: Mapped[dict[str, Any] | None] = mapped_column(nullable=True)
    response_summary: Mapped[dict[str, Any] | None] = mapped_column(nullable=True)

    # --- Tamper evidence ---------------------------------------------------
    prev_hash: Mapped[bytes | None] = mapped_column(LargeBinary(32), nullable=True)
    entry_hash: Mapped[bytes] = mapped_column(LargeBinary(32), nullable=False, unique=True)

    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True),
        nullable=False,
        server_default=func.now(),
        index=True,
    )

    agent: Mapped[Agent | None] = relationship(back_populates="audit_logs")
    actor_user: Mapped[User | None] = relationship(back_populates="audit_logs")
    policy: Mapped[Policy | None] = relationship(back_populates="audit_logs")

    __table_args__ = (
        CheckConstraint("amount_minor IS NULL OR amount_minor >= 0", name="amount_non_negative"),
        # A debit may only move the balance down. Credits legitimately move it
        # up, so the guard is scoped to ``treasury.deduction`` rows.
        CheckConstraint(
            "event_type <> 'treasury.deduction'"
            " OR balance_after_minor IS NULL"
            " OR balance_before_minor IS NULL"
            " OR balance_after_minor <= balance_before_minor",
            name="balance_monotonic",
        ),
        CheckConstraint("currency IS NULL OR char_length(currency) = 3", name="currency_iso4217"),
        CheckConstraint(
            "event_type <> 'treasury.deduction' OR amount_minor IS NOT NULL",
            name="deduction_requires_amount",
        ),
        CheckConstraint(
            "status_code IS NULL OR (status_code >= 100 AND status_code <= 599)",
            name="status_code_range",
        ),
        CheckConstraint("latency_ms IS NULL OR latency_ms >= 0", name="latency_non_negative"),
        # The interceptor hot path: "last N events for this agent, newest first".
        Index("ix_audit_logs_agent_id_sequence", "agent_id", "sequence"),
        Index("ix_audit_logs_event_type_sequence", "event_type", "sequence"),
        Index(
            "ix_audit_logs_treasury",
            "agent_id",
            "created_at",
            postgresql_where=text("event_type LIKE 'treasury.%'"),
        ),
        # Time-range scans / retention jobs.
        Index(
            "ix_audit_logs_created_at_brin",
            "created_at",
            postgresql_using="brin",
        ),
        {
            "comment": (
                "Append-only intercept log. Hash-chained via prev_hash -> entry_hash; "
                "UPDATE/DELETE blocked by trigger audit_logs_append_only."
            )
        },
    )
