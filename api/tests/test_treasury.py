"""Tests for the atomic treasury ledger.

The invariants under test:

* a debit moves the balance and appends exactly one audit entry;
* a debit that cannot be covered changes nothing and appends nothing;
* concurrent debits cannot jointly overdraw the wallet;
* spend ceilings are enforced before the balance is touched.
"""

from __future__ import annotations

import asyncio
import os
import uuid

import pytest
from app.db.session import SessionFactory
from app.models.agent import Agent
from app.models.audit_log import AuditLog
from app.models.user import User
from app.services.treasury import (
    AgentNotFoundError,
    BudgetLimitExceededError,
    InsufficientFundsError,
    InvalidAmountError,
    authorize_and_deduct,
    credit,
    get_budget_state,
)
from sqlalchemy import delete, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import make_agent, make_user


async def _audit_count(session: AsyncSession, agent_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.agent_id == agent_id, AuditLog.event_type == "treasury.deduction")
        )
        or 0
    )


async def test_deduct_moves_balance_and_writes_one_audit_entry(
    session: AsyncSession,
) -> None:
    """A successful debit changes the balance and appends one ledger row."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(user, budget_balance_minor=10_000)
    session.add(agent)
    await session.flush()

    result = await authorize_and_deduct(
        agent_id=agent.id,
        amount_minor=500,
        session=session,
    )
    await session.commit()

    assert result.amount_minor == 500
    assert result.balance_before_minor == 10_000
    assert result.balance_after_minor == 9_500
    assert result.currency == "USD"

    refreshed = await session.get(Agent, agent.id)
    assert refreshed is not None
    assert refreshed.budget_balance_minor == 9_500
    assert refreshed.budget_spent_daily_minor == 500
    assert refreshed.budget_spent_monthly_minor == 500

    assert await _audit_count(session, agent.id) == 1

    entry = await session.scalar(
        select(AuditLog).where(AuditLog.id == result.audit_log_id)
    )
    assert entry is not None
    assert entry.event_type == "treasury.deduction"
    assert entry.amount_minor == 500
    assert entry.balance_before_minor == 10_000
    assert entry.balance_after_minor == 9_500
    assert entry.entry_hash


async def test_overdraft_raises_and_writes_no_logs(session: AsyncSession) -> None:
    """A debit larger than the balance changes nothing at all."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(user, budget_balance_minor=100)
    session.add(agent)
    await session.flush()
    agent_id = agent.id

    with pytest.raises(InsufficientFundsError) as caught:
        await authorize_and_deduct(
            agent_id=agent_id,
            amount_minor=500,
            session=session,
        )

    assert caught.value.requested_minor == 500
    assert caught.value.available_minor == 100

    # The service refused before it touched the balance, so there is nothing
    # to roll back: re-read the row from the database and prove it is intact.
    await session.refresh(agent)
    assert agent.budget_balance_minor == 100
    assert agent.budget_spent_daily_minor == 0
    assert await _audit_count(session, agent_id) == 0


async def test_non_positive_amount_is_rejected(session: AsyncSession) -> None:
    """Zero and negative amounts are refused before any lock is taken."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(user, budget_balance_minor=10_000)
    session.add(agent)
    await session.flush()

    for amount in (0, -1):
        with pytest.raises(InvalidAmountError):
            await authorize_and_deduct(
                agent_id=agent.id,
                amount_minor=amount,
                session=session,
            )

    assert await _audit_count(session, agent.id) == 0


async def test_per_transaction_ceiling_is_enforced(session: AsyncSession) -> None:
    """A debit above the per-transaction ceiling is refused."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(
        user,
        budget_balance_minor=100_000,
        spend_limit_per_tx_minor=100,
        spend_limit_daily_minor=10_000,
        spend_limit_monthly_minor=100_000,
    )
    session.add(agent)
    await session.flush()
    agent_id = agent.id

    with pytest.raises(BudgetLimitExceededError) as caught:
        await authorize_and_deduct(
            agent_id=agent_id,
            amount_minor=500,
            session=session,
        )

    assert caught.value.limit_type == "per_transaction"
    assert await _audit_count(session, agent_id) == 0


async def test_daily_ceiling_is_enforced(session: AsyncSession) -> None:
    """The daily ceiling is checked against the running total."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(
        user,
        budget_balance_minor=100_000,
        spend_limit_per_tx_minor=1_000,
        spend_limit_daily_minor=1_000,
        spend_limit_monthly_minor=100_000,
    )
    session.add(agent)
    await session.flush()
    agent_id = agent.id

    await authorize_and_deduct(
        agent_id=agent_id,
        amount_minor=800,
        session=session,
    )
    await session.commit()

    with pytest.raises(BudgetLimitExceededError) as caught:
        await authorize_and_deduct(
            agent_id=agent_id,
            amount_minor=500,
            session=session,
        )

    assert caught.value.limit_type == "daily"
    assert caught.value.would_be_minor == 1_300
    assert await _audit_count(session, agent_id) == 1


async def test_unlimited_ceilings_allow_any_spend(session: AsyncSession) -> None:
    """A ceiling of zero means unlimited and must not trip the DB guard."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(
        user,
        budget_balance_minor=100_000,
        spend_limit_per_tx_minor=0,
        spend_limit_daily_minor=0,
        spend_limit_monthly_minor=0,
    )
    session.add(agent)
    await session.flush()
    agent_id = agent.id

    result = await authorize_and_deduct(
        agent_id=agent_id,
        amount_minor=4_321,
        session=session,
    )
    await session.commit()

    assert result.balance_after_minor == 100_000 - 4_321
    assert await _audit_count(session, agent_id) == 1


async def test_credit_increases_balance_and_is_audited(session: AsyncSession) -> None:
    """A top-up moves the balance up and is recorded in the ledger."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(user, budget_balance_minor=1_000)
    session.add(agent)
    await session.flush()

    result = await credit(
        agent_id=agent.id,
        amount_minor=2_500,
        session=session,
        reason_code="top_up",
    )
    await session.commit()

    assert result.balance_before_minor == 1_000
    assert result.balance_after_minor == 3_500

    refreshed = await session.get(Agent, agent.id)
    assert refreshed is not None
    assert refreshed.budget_balance_minor == 3_500

    entry = await session.scalar(select(AuditLog).where(AuditLog.id == result.audit_log_id))
    assert entry is not None
    assert entry.event_type == "treasury.refund"
    assert entry.amount_minor == 2_500
    assert entry.balance_after_minor == 3_500


async def test_unknown_agent_is_reported(session: AsyncSession) -> None:
    """A debit against an unknown agent fails cleanly."""
    with pytest.raises(AgentNotFoundError):
        await authorize_and_deduct(
            agent_id=uuid.uuid4(),
            amount_minor=100,
            session=session,
        )


async def test_budget_state_reports_counters(session: AsyncSession) -> None:
    """The read model reflects the balance and the running spend."""
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(
        user,
        budget_balance_minor=5_000,
        spend_limit_per_tx_minor=2_000,
        spend_limit_daily_minor=10_000,
        spend_limit_monthly_minor=100_000,
    )
    session.add(agent)
    await session.flush()
    agent_id = agent.id

    await authorize_and_deduct(
        agent_id=agent_id,
        amount_minor=1_200,
        session=session,
    )
    await session.commit()

    state = await get_budget_state(session, agent_id)
    assert state.balance_minor == 3_800
    assert state.spent_daily_minor == 1_200
    assert state.spent_monthly_minor == 1_200
    assert state.limit_per_tx_minor == 2_000


async def test_concurrent_debits_cannot_overdraw() -> None:
    """Two simultaneous debits must not both succeed against one balance.

    The test uses its own committed rows (the shared fixture transaction is
    invisible to other connections), then removes them afterwards.
    """
    owner_id = uuid.uuid4()
    agent_id = uuid.uuid4()
    user = User(
        id=owner_id,
        email=f"treasury-{owner_id.hex}@example.com",
        display_name="Treasury Tester",
        status="active",
        webauthn_user_handle=os.urandom(32),
    )
    agent = Agent(
        id=agent_id,
        owner_id=owner_id,
        name=f"concurrent-{agent_id.hex[:8]}",
        key_id=f"ap_{agent_id.hex}",
        public_key=b"\x01" * 32,
        public_key_jwk={"kty": "OKP", "crv": "Ed25519", "x": "01" * 32},
        key_fingerprint=uuid.uuid4().hex + uuid.uuid4().hex,
        scopes=["treasury:debit"],
        currency="USD",
        spend_limit_per_tx_minor=800,
        spend_limit_daily_minor=10_000,
        spend_limit_monthly_minor=100_000,
        budget_balance_minor=800,
    )

    async with SessionFactory() as setup:
        setup.add(user)
        setup.add(agent)
        await setup.commit()

    async def debit(amount: int) -> bool:
        async with SessionFactory() as worker:
            try:
                await authorize_and_deduct(
                    agent_id=agent_id,
                    amount_minor=amount,
                    session=worker,
                )
                await worker.commit()
                return True
            except (InsufficientFundsError, BudgetLimitExceededError):
                await worker.rollback()
                return False

    try:
        results = await asyncio.gather(debit(500), debit(500))
        assert results.count(True) == 1, "only one debit may succeed"

        async with SessionFactory() as check:
            refreshed = await check.get(Agent, agent_id)
            assert refreshed is not None
            assert refreshed.budget_balance_minor == 300
            assert refreshed.budget_spent_daily_minor == 500

            entries = await check.scalar(
                select(func.count())
                .select_from(AuditLog)
                .where(AuditLog.agent_id == agent_id, AuditLog.event_type == "treasury.deduction")
            )
            assert int(entries or 0) == 1
    finally:
        # The ledger is append-only by design, so the trigger has to be
        # suspended for the cleanup. Disabling and re-enabling it inside a
        # single transaction is atomic: if anything fails, the rollback
        # restores the trigger.
        async with SessionFactory() as cleanup:
            await cleanup.execute(
                text("ALTER TABLE audit_logs DISABLE TRIGGER audit_logs_append_only")
            )
            await cleanup.execute(delete(AuditLog).where(AuditLog.agent_id == agent_id))
            await cleanup.execute(delete(Agent).where(Agent.id == agent_id))
            await cleanup.execute(delete(User).where(User.id == owner_id))
            await cleanup.execute(
                text("ALTER TABLE audit_logs ENABLE TRIGGER audit_logs_append_only")
            )
            await cleanup.commit()
