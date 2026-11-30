"""Atomic treasury ledger for agent wallets.

Every monetary movement goes through this module. Two invariants hold:

* **Atomicity** - the balance mutation and its append-only audit entry are
  written in the *same* database transaction. If either fails, neither lands.
* **Serialisability** - the agent row is locked with ``SELECT ... FOR UPDATE``
  before the balance is read, so two concurrent debits can never both observe
  the same starting balance and jointly overdraw the wallet.

A ceiling of ``0`` means "unlimited" for the per-transaction, daily and monthly
spend limits. The database check constraints use the same convention.
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import TYPE_CHECKING, Any

from app.core.security.audit import append_audit
from app.models.agent import Agent
from app.models.enums import ActorType, AuditEventType, AuditOutcome
from sqlalchemy import select

if TYPE_CHECKING:
    from sqlalchemy.ext.asyncio import AsyncSession


class TreasuryError(Exception):
    """Base class for treasury failures."""


class AgentNotFoundError(TreasuryError):
    """Raised when the referenced agent does not exist."""

    def __init__(self, agent_id: uuid.UUID) -> None:
        self.agent_id = agent_id
        super().__init__(f"agent {agent_id} was not found")


class InvalidAmountError(TreasuryError, ValueError):
    """Raised when the requested amount is not a positive whole number."""

    def __init__(self, amount_minor: int) -> None:
        self.amount_minor = amount_minor
        super().__init__(f"amount_minor must be a positive integer, got {amount_minor}")


class InsufficientFundsError(TreasuryError):
    """Raised when the wallet cannot cover the requested debit."""

    def __init__(
        self,
        agent_id: uuid.UUID,
        requested_minor: int,
        available_minor: int,
        currency: str,
        reason: str = "insufficient_balance",
    ) -> None:
        self.agent_id = agent_id
        self.requested_minor = requested_minor
        self.available_minor = available_minor
        self.currency = currency
        self.reason = reason
        super().__init__(
            f"insufficient funds for agent {agent_id}: requested {requested_minor} "
            f"{currency}, available {available_minor} {currency} ({reason})"
        )


class BudgetLimitExceededError(TreasuryError):
    """Raised when a debit would breach a spend ceiling."""

    def __init__(
        self,
        agent_id: uuid.UUID,
        limit_type: str,
        limit_minor: int,
        would_be_minor: int,
        currency: str,
    ) -> None:
        self.agent_id = agent_id
        self.limit_type = limit_type
        self.limit_minor = limit_minor
        self.would_be_minor = would_be_minor
        self.currency = currency
        super().__init__(
            f"budget limit exceeded for agent {agent_id}: {limit_type} limit is "
            f"{limit_minor} {currency}, the debit would bring it to "
            f"{would_be_minor} {currency}"
        )


@dataclass(frozen=True, slots=True)
class BudgetState:
    """A read-only snapshot of an agent's wallet."""

    agent_id: uuid.UUID
    currency: str
    balance_minor: int
    spent_daily_minor: int
    spent_monthly_minor: int
    limit_per_tx_minor: int
    limit_daily_minor: int
    limit_monthly_minor: int
    last_reset_daily: datetime | None
    last_reset_monthly: datetime | None


@dataclass(frozen=True, slots=True)
class LedgerEntry:
    """The outcome of a debit or credit."""

    agent_id: uuid.UUID
    amount_minor: int
    balance_before_minor: int
    balance_after_minor: int
    spent_daily_minor: int
    spent_monthly_minor: int
    currency: str
    audit_log_id: uuid.UUID


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _midnight_utc(now: datetime) -> datetime:
    return now.replace(hour=0, minute=0, second=0, microsecond=0)


def _month_start_utc(now: datetime) -> datetime:
    return now.replace(day=1, hour=0, minute=0, second=0, microsecond=0)


def _as_utc(value: datetime) -> datetime:
    """Treat a naive timestamp as UTC (the database column is timestamptz)."""
    return value if value.tzinfo is not None else value.replace(tzinfo=UTC)


def _rolled_over(period_start: datetime | None, now: datetime, *, monthly: bool) -> bool:
    """True when ``now`` falls into a newer period than ``period_start``."""
    if period_start is None:
        return True
    last = _as_utc(period_start)
    if monthly:
        return (now.year, now.month) != (last.year, last.month)
    return now.date() != last.date()


def _reset_period_counters(agent: Agent, now: datetime) -> tuple[int, int]:
    """Apply day/month rollover to the spent counters.

    Returns the effective ``(spent_daily, spent_monthly)`` amounts. The agent
    row is mutated in place; the caller owns the transaction.
    """
    daily_spent = agent.budget_spent_daily_minor
    monthly_spent = agent.budget_spent_monthly_minor

    if _rolled_over(agent.budget_last_reset_daily, now, monthly=False):
        daily_spent = 0
        agent.budget_last_reset_daily = _midnight_utc(now)
    if _rolled_over(agent.budget_last_reset_monthly, now, monthly=True):
        monthly_spent = 0
        agent.budget_last_reset_monthly = _month_start_utc(now)

    return daily_spent, monthly_spent


async def _lock_agent(session: AsyncSession, agent_id: uuid.UUID) -> Agent:
    """Load an agent under a row-level write lock."""
    agent = await session.scalar(
        select(Agent).where(Agent.id == agent_id).with_for_update()
    )
    if agent is None:
        raise AgentNotFoundError(agent_id)
    return agent


async def get_budget_state(
    session: AsyncSession,
    agent_id: uuid.UUID,
    *,
    lock: bool = False,
) -> BudgetState:
    """Return a snapshot of the agent's wallet.

    Args:
        session: Database session.
        agent_id: Agent to inspect.
        lock: Acquire ``SELECT ... FOR UPDATE`` before reading.
    """
    stmt = select(Agent).where(Agent.id == agent_id)
    if lock:
        stmt = stmt.with_for_update()
    agent = await session.scalar(stmt)
    if agent is None:
        raise AgentNotFoundError(agent_id)

    now = _utcnow()
    daily_spent, monthly_spent = _reset_period_counters(agent, now)

    return BudgetState(
        agent_id=agent.id,
        currency=agent.currency,
        balance_minor=agent.budget_balance_minor,
        spent_daily_minor=daily_spent,
        spent_monthly_minor=monthly_spent,
        limit_per_tx_minor=agent.spend_limit_per_tx_minor,
        limit_daily_minor=agent.spend_limit_daily_minor,
        limit_monthly_minor=agent.spend_limit_monthly_minor,
        last_reset_daily=agent.budget_last_reset_daily,
        last_reset_monthly=agent.budget_last_reset_monthly,
    )


async def authorize_and_deduct(
    agent_id: uuid.UUID,
    amount_minor: int,
    session: AsyncSession,
    *,
    event_type: str = AuditEventType.TREASURY_DEDUCTION.value,
    reason_code: str = "tool_execution",
    tool_name: str | None = None,
    request_payload: dict[str, Any] | None = None,
    idempotency_key: str | None = None,
    trace_id: str | None = None,
    request_id: str | None = None,
) -> LedgerEntry:
    """Atomically authorise and debit an agent's wallet.

    The agent row is locked with ``SELECT ... FOR UPDATE`` for the duration of
    the call, so concurrent debits serialise instead of racing. The balance
    mutation and the append-only audit entry are written in the same
    transaction: the caller owns the transaction boundary, and a failure
    anywhere leaves both the balance and the ledger untouched.

    Args:
        agent_id: Agent to debit.
        amount_minor: Amount in minor units (e.g. cents). Must be positive.
        session: Database session; the caller owns the transaction.
        event_type: Audit event type recorded alongside the debit.
        reason_code: Why the debit happened.
        request_payload: Optional redacted payload stored on the audit row.
        idempotency_key: Optional idempotency key.
        trace_id: Optional trace correlation id.
        request_id: Optional request correlation id.

    Returns:
        The resulting ledger entry.

    Raises:
        InvalidAmountError: ``amount_minor`` is not positive.
        AgentNotFoundError: No such agent.
        BudgetLimitExceededError: A spend ceiling would be breached.
        InsufficientFundsError: The balance cannot cover the debit.
    """
    if amount_minor <= 0:
        raise InvalidAmountError(amount_minor)

    agent = await _lock_agent(session, agent_id)
    now = _utcnow()
    daily_spent, monthly_spent = _reset_period_counters(agent, now)

    if agent.spend_limit_per_tx_minor > 0 and amount_minor > agent.spend_limit_per_tx_minor:
        raise BudgetLimitExceededError(
            agent_id=agent_id,
            limit_type="per_transaction",
            limit_minor=agent.spend_limit_per_tx_minor,
            would_be_minor=amount_minor,
            currency=agent.currency,
        )

    if agent.spend_limit_daily_minor > 0:
        would_be_daily = daily_spent + amount_minor
        if would_be_daily > agent.spend_limit_daily_minor:
            raise BudgetLimitExceededError(
                agent_id=agent_id,
                limit_type="daily",
                limit_minor=agent.spend_limit_daily_minor,
                would_be_minor=would_be_daily,
                currency=agent.currency,
            )

    if agent.spend_limit_monthly_minor > 0:
        would_be_monthly = monthly_spent + amount_minor
        if would_be_monthly > agent.spend_limit_monthly_minor:
            raise BudgetLimitExceededError(
                agent_id=agent_id,
                limit_type="monthly",
                limit_minor=agent.spend_limit_monthly_minor,
                would_be_minor=would_be_monthly,
                currency=agent.currency,
            )

    balance_before = agent.budget_balance_minor
    if balance_before < amount_minor:
        raise InsufficientFundsError(
            agent_id=agent_id,
            requested_minor=amount_minor,
            available_minor=balance_before,
            currency=agent.currency,
        )

    # --- Mutate the balance --------------------------------------------------
    agent.budget_balance_minor = balance_before - amount_minor
    agent.budget_spent_daily_minor = daily_spent + amount_minor
    agent.budget_spent_monthly_minor = monthly_spent + amount_minor
    agent.budget_last_reset_daily = _midnight_utc(now)
    agent.budget_last_reset_monthly = _month_start_utc(now)

    balance_after = agent.budget_balance_minor

    # --- Append the audit entry in the same transaction ----------------------
    entry = await append_audit(
        session,
        event_type=event_type,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.AGENT,
        agent_id=agent.id,
        reason_code=reason_code,
        tool_name=tool_name,
        amount_minor=amount_minor,
        currency=agent.currency,
        balance_before_minor=balance_before,
        balance_after_minor=balance_after,
        idempotency_key=idempotency_key,
        trace_id=trace_id,
        request_id=request_id,
        request_payload=request_payload,
        http_method="INTERNAL",
        path="/internal/treasury/deduct",
        status_code=200,
        source_ip=None,
        user_agent="aegispass-treasury/1.0",
    )
    await session.flush()

    return LedgerEntry(
        agent_id=agent.id,
        amount_minor=amount_minor,
        balance_before_minor=balance_before,
        balance_after_minor=balance_after,
        spent_daily_minor=agent.budget_spent_daily_minor,
        spent_monthly_minor=agent.budget_spent_monthly_minor,
        currency=agent.currency,
        audit_log_id=entry.id,
    )


async def credit(
    agent_id: uuid.UUID,
    amount_minor: int,
    session: AsyncSession,
    *,
    event_type: str = AuditEventType.TREASURY_REFUND.value,
    reason_code: str = "top_up",
    request_payload: dict[str, Any] | None = None,
    idempotency_key: str | None = None,
    trace_id: str | None = None,
    request_id: str | None = None,
) -> LedgerEntry:
    """Atomically credit an agent's wallet.

    Used for top-ups and refunds. Credits are not spends, so they do not
    consume the daily/monthly ceilings - only the balance moves.

    Raises:
        InvalidAmountError: ``amount_minor`` is not positive.
        AgentNotFoundError: No such agent.
    """
    if amount_minor <= 0:
        raise InvalidAmountError(amount_minor)

    agent = await _lock_agent(session, agent_id)

    balance_before = agent.budget_balance_minor
    agent.budget_balance_minor = balance_before + amount_minor
    balance_after = agent.budget_balance_minor

    entry = await append_audit(
        session,
        event_type=event_type,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.AGENT,
        agent_id=agent.id,
        reason_code=reason_code,
        amount_minor=amount_minor,
        currency=agent.currency,
        balance_before_minor=balance_before,
        balance_after_minor=balance_after,
        idempotency_key=idempotency_key,
        trace_id=trace_id,
        request_id=request_id,
        request_payload=request_payload,
        http_method="INTERNAL",
        path="/internal/treasury/credit",
        status_code=200,
        source_ip=None,
        user_agent="aegispass-treasury/1.0",
    )
    await session.flush()

    return LedgerEntry(
        agent_id=agent.id,
        amount_minor=amount_minor,
        balance_before_minor=balance_before,
        balance_after_minor=balance_after,
        spent_daily_minor=agent.budget_spent_daily_minor,
        spent_monthly_minor=agent.budget_spent_monthly_minor,
        currency=agent.currency,
        audit_log_id=entry.id,
    )
