"""Enumerations shared by the ORM models and the Pydantic schemas."""

from __future__ import annotations

from enum import StrEnum

from sqlalchemy import Enum as SAEnum


def pg_enum(enum_cls: type[StrEnum], name: str) -> SAEnum:
    """Native Postgres enum that stores lower-case values, not member names."""
    return SAEnum(
        enum_cls,
        name=name,
        native_enum=True,
        values_callable=lambda members: [member.value for member in members],
        validate_strings=True,
    )


class UserStatus(StrEnum):
    PENDING = "pending"
    ACTIVE = "active"
    SUSPENDED = "suspended"
    DEACTIVATED = "deactivated"


class AgentStatus(StrEnum):
    ACTIVE = "active"
    SUSPENDED = "suspended"
    REVOKED = "revoked"


class PolicyEffect(StrEnum):
    ALLOW = "allow"
    DENY = "deny"
    REQUIRE_APPROVAL = "require_approval"


class AuditOutcome(StrEnum):
    ALLOW = "allow"
    DENY = "deny"
    ERROR = "error"


class ActorType(StrEnum):
    USER = "user"
    AGENT = "agent"
    SYSTEM = "system"


class AuditEventType(StrEnum):
    """Registry of auditable events.

    Persisted as text (not a native enum) because the taxonomy grows with every
    new gateway capability; a native enum would force a migration per value.
    """

    # Identity layer (Phase 2)
    PASSPORT_ISSUED = "passport.issued"
    PASSPORT_VERIFIED = "passport.verified"
    PASSPORT_VERIFICATION_FAILED = "passport.verification_failed"
    PASSPORT_REVOKED = "passport.revoked"
    WEBAUTHN_REGISTERED = "webauthn.registered"
    WEBAUTHN_ASSERTION_FAILED = "webauthn.assertion_failed"
    SESSION_CREATED = "session.created"
    SESSION_REVOKED = "session.revoked"

    # Gateway intercepts (Phase 2/4)
    GATEWAY_INTERCEPT = "gateway.intercept"
    GATEWAY_RATE_LIMITED = "gateway.rate_limited"
    POLICY_EVALUATED = "policy.evaluated"
    POLICY_VIOLATION = "policy.violation"
    TOOL_EXECUTION_STARTED = "tool.execution_started"
    TOOL_EXECUTION_COMPLETED = "tool.execution_completed"
    TOOL_EXECUTION_FAILED = "tool.execution_failed"

    # Treasury (Phase 4)
    TREASURY_DEDUCTION = "treasury.deduction"
    TREASURY_REFUND = "treasury.refund"
    TREASURY_INSUFFICIENT_FUNDS = "treasury.insufficient_funds"
    TREASURY_HOLD_CREATED = "treasury.hold_created"
    TREASURY_HOLD_RELEASED = "treasury.hold_released"

    # Administration
    AGENT_CREATED = "agent.created"
    AGENT_SUSPENDED = "agent.suspended"
    POLICY_CREATED = "policy.created"
    POLICY_UPDATED = "policy.updated"
    ADMIN_ACTION = "admin.action"
