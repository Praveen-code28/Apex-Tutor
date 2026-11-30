"""Tests for the E2B sandbox tool.

The contract under test is the order of operations, not the sandbox itself:

* the wallet is debited **before** the microVM is started;
* if the wallet cannot cover the execution, the microVM is never started;
* if the sandbox fails, the debit still stands.

The network call to E2B is mocked; only the ordering is under test.
"""

from __future__ import annotations

import json
import uuid
from typing import Any

import pytest
from app.models.agent import Agent
from app.models.audit_log import AuditLog
from app.orchestration.tools import e2b_sandbox
from app.orchestration.tools.e2b_sandbox import (
    E2BToolError,
    bind_tool_context,
    e2b_code_executor,
    run_e2b_code_executor,
)
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import make_agent, make_user


class _RecordingSandbox:
    """Captures the calls that the tool made to the sandbox."""

    def __init__(self, stdout: str = "hello\n", stderr: str = "") -> None:
        self.calls: list[str] = []
        self.stdout = stdout
        self.stderr = stderr
        self.raises: Exception | None = None

    async def __call__(self, code: str, timeout_seconds: int) -> tuple[str, str, int]:
        self.calls.append(code)
        if self.raises is not None:
            raise self.raises
        return self.stdout, self.stderr, 42


@pytest.fixture
def sandbox(monkeypatch: pytest.MonkeyPatch) -> _RecordingSandbox:
    recorder = _RecordingSandbox()
    monkeypatch.setattr(e2b_sandbox, "_execute_in_sandbox", recorder)
    return recorder


async def _agent(session: AsyncSession, balance_minor: int) -> Agent:
    user = make_user(status="active")
    session.add(user)
    await session.flush()
    agent = make_agent(
        user,
        budget_balance_minor=balance_minor,
        spend_limit_per_tx_minor=5_000,
        spend_limit_daily_minor=50_000,
        spend_limit_monthly_minor=500_000,
    )
    session.add(agent)
    await session.flush()
    return agent


async def _deduction_count(session: AsyncSession, agent_id: uuid.UUID) -> int:
    return int(
        await session.scalar(
            select(func.count())
            .select_from(AuditLog)
            .where(AuditLog.agent_id == agent_id, AuditLog.event_type == "treasury.deduction")
        )
        or 0
    )


async def test_execution_debits_the_wallet_first(
    session: AsyncSession,
    sandbox: _RecordingSandbox,
) -> None:
    """A successful execution debits exactly the configured price."""
    agent = await _agent(session, 10_000)
    cost = e2b_sandbox.sandbox_cost_minor()

    result = await run_e2b_code_executor(
        code="print('hi')",
        timeout_seconds=5,
        session=session,
        agent_id=agent.id,
    )
    await session.commit()

    assert result.success is True
    assert result.stdout == "hello\n"
    assert result.deducted_minor == cost
    assert result.balance_before_minor == 10_000
    assert result.balance_after_minor == 10_000 - cost

    refreshed = await session.get(Agent, agent.id)
    assert refreshed is not None
    assert refreshed.budget_balance_minor == 10_000 - cost
    assert await _deduction_count(session, agent.id) == 1
    assert sandbox.calls == ["print('hi')"]


async def test_insufficient_funds_never_start_the_sandbox(
    session: AsyncSession,
    sandbox: _RecordingSandbox,
) -> None:
    """A wallet that cannot pay means the code never runs."""
    agent = await _agent(session, 10)

    with pytest.raises(E2BToolError) as caught:
        await run_e2b_code_executor(
            code="print('should never run')",
            timeout_seconds=5,
            session=session,
            agent_id=agent.id,
        )

    assert "insufficient funds" in str(caught.value)
    assert sandbox.calls == [], "the sandbox must not be started"

    # The treasury refused before it moved the balance, so there is nothing
    # to roll back: re-read the row and prove the wallet is untouched.
    await session.refresh(agent)
    assert agent.budget_balance_minor == 10
    assert await _deduction_count(session, agent.id) == 0


async def test_sandbox_failure_still_keeps_the_debit(
    session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    """The wallet is charged for the attempt even when the sandbox dies."""
    recorder = _RecordingSandbox()
    recorder.raises = RuntimeError("microVM died")
    monkeypatch.setattr(e2b_sandbox, "_execute_in_sandbox", recorder)

    agent = await _agent(session, 10_000)
    cost = e2b_sandbox.sandbox_cost_minor()

    result = await run_e2b_code_executor(
        code="print('boom')",
        timeout_seconds=5,
        session=session,
        agent_id=agent.id,
    )
    await session.commit()

    assert result.success is False
    assert result.error is not None
    assert "microVM died" in result.error
    assert result.deducted_minor == cost
    assert result.balance_after_minor == 10_000 - cost

    refreshed = await session.get(Agent, agent.id)
    assert refreshed is not None
    assert refreshed.budget_balance_minor == 10_000 - cost
    assert await _deduction_count(session, agent.id) == 1


async def test_tool_requires_a_bound_context(
    session: AsyncSession,
    sandbox: _RecordingSandbox,
) -> None:
    """The model cannot supply its own session or paying agent."""
    with pytest.raises(E2BToolError) as caught:
        await e2b_code_executor.ainvoke({"code": "print('x')"})

    assert "bound database session" in str(caught.value)
    assert sandbox.calls == []


async def test_bound_context_supplies_the_paying_agent(
    session: AsyncSession,
    sandbox: _RecordingSandbox,
) -> None:
    """The bound agent is the one that pays, not one the model names."""
    agent = await _agent(session, 10_000)

    with bind_tool_context(session, agent.id):
        raw = await e2b_code_executor.ainvoke({"code": "print('bound')"})

    await session.commit()
    payload: dict[str, Any] = json.loads(raw)

    assert payload["success"] is True
    assert payload["deducted_minor"] == e2b_sandbox.sandbox_cost_minor()
    assert payload["balance_after_minor"] == 10_000 - e2b_sandbox.sandbox_cost_minor()
    assert sandbox.calls == ["print('bound')"]


async def test_timeout_beyond_the_policy_is_rejected(
    session: AsyncSession,
    sandbox: _RecordingSandbox,
) -> None:
    """An absurd timeout cannot extend the sandbox lifetime."""
    agent = await _agent(session, 10_000)

    with bind_tool_context(session, agent.id):
        with pytest.raises(ValidationError):
            await e2b_code_executor.ainvoke(
                {"code": "print('x')", "timeout_seconds": 30_000}
            )

    assert sandbox.calls == []
    await session.refresh(agent)
    assert agent.budget_balance_minor == 10_000
