"""Phase 1 schema tests: models, constraints, enum storage and append-only audit."""

from __future__ import annotations

import hashlib
import os

import pytest
from app.models import (
    Agent,
    AgentStatus,
    AuditEventType,
    AuditLog,
    AuditOutcome,
    Policy,
    PolicyEffect,
    User,
    UserStatus,
)
from app.schemas.agent import AgentRead
from app.schemas.policy import PolicyCreate
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.exc import DBAPIError, IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import make_agent, make_user


async def test_user_agent_policy_round_trip(session: AsyncSession) -> None:
    user = make_user()
    session.add(user)
    await session.flush()

    agent = make_agent(user, scopes=["treasury:debit", "tools:e2b:execute"])
    session.add(agent)
    await session.flush()

    policy = Policy(
        agent_id=agent.id,
        created_by_id=user.id,
        name="default-deny-large-spend",
        effect=PolicyEffect.REQUIRE_APPROVAL,
        max_amount_per_tx_minor=500,
        max_amount_per_day_minor=10_000,
        max_amount_per_month_minor=100_000,
        requires_hitl_above_minor=250,
        allowed_tools=["stripe.issuing.authorize"],
        allowed_domains=["api.stripe.com"],
    )
    session.add(policy)
    await session.flush()
    await session.refresh(user)

    assert user.status is UserStatus.PENDING
    assert agent.status is AgentStatus.ACTIVE
    assert policy.effect is PolicyEffect.REQUIRE_APPROVAL
    assert agent.public_key is not None and len(agent.public_key) == 32
    assert agent.spend_limit_per_tx_minor <= agent.spend_limit_daily_minor

    stored_status = await session.scalar(
        text("SELECT status::text FROM users WHERE id = :id"), {"id": user.id}
    )
    assert stored_status == "pending"


async def test_audit_log_records_intercept_and_deduction(session: AsyncSession) -> None:
    user = make_user()
    session.add(user)
    await session.flush()
    agent = make_agent(user)
    session.add(agent)
    await session.flush()

    entry = AuditLog(
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.ALLOW,
        agent_id=agent.id,
        passport_key_id=agent.key_id,
        signature_verified=True,
        trace_id="4bf92f3577b34da6a3ce929d0e0e4736",
        request_id="req_01",
        idempotency_key="idem_01",
        http_method="POST",
        path="/v1/tools/execute",
        route="/v1/tools/{tool}",
        status_code=200,
        latency_ms=142,
        source_ip="203.0.113.7",
        tool_name="e2b.run_code",
        tool_provider="e2b",
        amount_minor=250,
        currency="USD",
        balance_before_minor=10_000,
        balance_after_minor=9_750,
        payment_status="captured",
        request_payload={"tool": "e2b.run_code", "args": {"lang": "python"}},
        prev_hash=None,
        entry_hash=hashlib.sha256(os.urandom(16)).digest(),
    )
    session.add(entry)
    await session.flush()

    assert entry.sequence > 0
    assert entry.amount_minor == 250
    assert entry.balance_before_minor is not None
    assert entry.balance_after_minor is not None
    assert entry.balance_before_minor - entry.balance_after_minor == entry.amount_minor


async def test_audit_logs_are_append_only(session: AsyncSession) -> None:
    user = make_user()
    session.add(user)
    await session.flush()
    agent = make_agent(user)
    session.add(agent)
    await session.flush()

    entry = AuditLog(
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.DENY,
        agent_id=agent.id,
        entry_hash=hashlib.sha256(os.urandom(16)).digest(),
    )
    session.add(entry)
    await session.flush()

    with pytest.raises(DBAPIError, match="append-only"):
        await session.execute(
            text("UPDATE audit_logs SET reason_code = 'tampered' WHERE id = :id"),
            {"id": entry.id},
        )
    await session.rollback()


async def test_spend_limit_ordering_is_enforced_by_the_database(session: AsyncSession) -> None:
    user = make_user()
    session.add(user)
    await session.flush()

    bad_agent = make_agent(
        user,
        spend_limit_per_tx_minor=10_000,
        spend_limit_daily_minor=500,
        spend_limit_monthly_minor=100_000,
    )
    with pytest.raises(IntegrityError):
        async with session.begin_nested():
            session.add(bad_agent)
            await session.flush()


async def test_treasury_deduction_requires_an_amount(session: AsyncSession) -> None:
    user = make_user()
    session.add(user)
    await session.flush()

    with pytest.raises(IntegrityError):
        async with session.begin_nested():
            session.add(
                AuditLog(
                    event_type=AuditEventType.TREASURY_DEDUCTION.value,
                    outcome=AuditOutcome.ALLOW,
                    entry_hash=hashlib.sha256(os.urandom(16)).digest(),
                )
            )
            await session.flush()


def test_agent_read_schema_never_exposes_private_key_material() -> None:
    for field in (
        "private_key_ciphertext",
        "private_key_nonce",
        "private_key_kek_id",
    ):
        assert field not in AgentRead.model_fields


def test_strict_validation_rejects_coercion_and_unknown_fields() -> None:
    with pytest.raises(ValidationError):
        PolicyCreate(name="p", max_amount_per_tx_minor="500")  # type: ignore[arg-type]

    with pytest.raises(ValidationError):
        PolicyCreate(name="p", unexpected=True)  # type: ignore[call-arg]

    with pytest.raises(ValidationError):
        PolicyCreate(name="p", allowed_domains=["not a domain"])


def test_policy_requires_ordered_ceilings() -> None:
    with pytest.raises(ValidationError, match="ordered"):
        PolicyCreate(
            name="p",
            max_amount_per_tx_minor=1_000,
            max_amount_per_day_minor=100,
            max_amount_per_month_minor=100,
        )


def test_orm_metadata_covers_every_table() -> None:
    assert set(User.metadata.tables) == {
        "users",
        "agents",
        "policies",
        "audit_logs",
        "webauthn_credentials",
        "workflow_sessions",
    }
    assert Agent.__tablename__ == "agents"
    assert select(User).compile() is not None
