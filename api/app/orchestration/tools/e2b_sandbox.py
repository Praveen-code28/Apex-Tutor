"""E2B sandboxed code execution tool.

Agent-generated Python runs inside an E2B microVM. The tool enforces the
project's hard rule: **the wallet is debited before the sandbox is touched**.

The debit is not something the model can influence. The paying agent id and
the database session are bound by trusted orchestration code through
:func:`bind_tool_context`; the model's tool arguments are limited to the code
itself and the timeout. A model cannot redirect a debit to another wallet.

Configuration (environment or ``.env``):

* ``E2B_API_KEY`` - API key for E2B (required in production).
* ``E2B_SANDBOX_TIMEOUT_SECONDS`` - hard execution timeout (default 30).
* ``E2B_SANDBOX_COST_MINOR`` - price of one execution (default 500).
"""

from __future__ import annotations

import os
import time
from contextlib import contextmanager
from contextvars import ContextVar
from typing import TYPE_CHECKING, Any

from langchain_core.tools import BaseTool, tool
from pydantic import BaseModel, ConfigDict, Field

from app.services.treasury import (
    BudgetLimitExceededError,
    InsufficientFundsError,
    TreasuryError,
    authorize_and_deduct,
)

if TYPE_CHECKING:
    from collections.abc import Iterator
    from uuid import UUID

    from sqlalchemy.ext.asyncio import AsyncSession

# --- Constants ---------------------------------------------------------------

DEFAULT_E2B_COST_MINOR = 500
DEFAULT_TIMEOUT_SECONDS = 30
MAX_TIMEOUT_SECONDS = 300
MAX_CODE_LENGTH = 50_000

E2B_COST_MINOR = int(os.getenv("E2B_SANDBOX_COST_MINOR", str(DEFAULT_E2B_COST_MINOR)))
E2B_TIMEOUT = int(os.getenv("E2B_SANDBOX_TIMEOUT_SECONDS", str(DEFAULT_TIMEOUT_SECONDS)))

TOOL_NAME = "e2b_code_executor"


# --- Schemas -----------------------------------------------------------------


class E2BExecutionInput(BaseModel):
    """Arguments the model is allowed to supply."""

    model_config = ConfigDict(extra="forbid", strict=True)

    code: str = Field(
        ...,
        min_length=1,
        max_length=MAX_CODE_LENGTH,
        description="Python source to execute inside the E2B microVM.",
    )
    timeout_seconds: int | None = Field(
        default=None,
        ge=1,
        le=MAX_TIMEOUT_SECONDS,
        description="Execution timeout in seconds (1-300). Defaults to the server policy.",
    )


class E2BExecutionOutput(BaseModel):
    """Result of one sandboxed execution."""

    model_config = ConfigDict(extra="forbid", strict=True)

    success: bool
    stdout: str = ""
    stderr: str = ""
    error: str | None = None
    execution_time_ms: int = 0
    deducted_minor: int = 0
    balance_before_minor: int = 0
    balance_after_minor: int = 0
    currency: str = "USD"


class E2BToolError(Exception):
    """Raised when a sandboxed execution cannot be completed."""

    def __init__(
        self,
        message: str,
        *,
        deducted: bool = False,
        balance_after_minor: int = 0,
    ) -> None:
        self.deducted = deducted
        self.balance_after_minor = balance_after_minor
        super().__init__(message)


# --- Trusted tool context ----------------------------------------------------
#
# The session and the paying agent are supplied by orchestration code, never by
# the model. A context variable keeps them out of the tool's argument schema,
# so there is no argument the model can forge.

_tool_session: ContextVar[AsyncSession | None] = ContextVar(
    "aegis_e2b_session", default=None
)
_tool_agent_id: ContextVar[UUID | None] = ContextVar(
    "aegis_e2b_agent_id", default=None
)


@contextmanager
def bind_tool_context(session: AsyncSession, agent_id: UUID) -> Iterator[None]:
    """Bind the trusted session and paying agent for the duration of a block."""
    session_token = _tool_session.set(session)
    agent_token = _tool_agent_id.set(agent_id)
    try:
        yield
    finally:
        _tool_agent_id.reset(agent_token)
        _tool_session.reset(session_token)


def _bound_context() -> tuple[AsyncSession, UUID]:
    session = _tool_session.get()
    agent_id = _tool_agent_id.get()
    if session is None or agent_id is None:
        raise E2BToolError(
            "the sandbox tool was invoked without a bound database session; "
            "orchestration code must wrap the call in bind_tool_context()"
        )
    return session, agent_id


# --- Sandbox execution -------------------------------------------------------


async def _execute_in_sandbox(code: str, timeout_seconds: int) -> tuple[str, str, int]:
    """Run ``code`` in an E2B microVM and return ``(stdout, stderr, elapsed_ms)``.

    The sandbox is created with the configured timeout so a runaway process is
    killed by E2B rather than by the caller.
    """
    from e2b_code_interpreter import AsyncSandbox  # type: ignore[import-untyped]

    api_key = os.getenv("E2B_API_KEY")
    started = time.monotonic()
    sandbox = await AsyncSandbox.create(timeout=timeout_seconds, api_key=api_key)
    try:
        execution = await sandbox.run_code(code)
        stdout = "\n".join(execution.logs.stdout or [])
        stderr = "\n".join(execution.logs.stderr or [])
        elapsed_ms = int((time.monotonic() - started) * 1000)
        return stdout, stderr, elapsed_ms
    finally:
        try:
            await sandbox.kill()
        except Exception as exc:  # pragma: no cover - best-effort cleanup
            _ = exc


# --- The tool ----------------------------------------------------------------


async def run_e2b_code_executor(
    code: str,
    timeout_seconds: int | None = None,
    *,
    session: AsyncSession,
    agent_id: UUID,
) -> E2BExecutionOutput:
    """Deduct the execution price, then run ``code`` in an E2B microVM.

    The debit and the execution are strictly ordered: if the treasury refuses
    the debit, the sandbox is never created and no code runs.

    Raises:
        E2BToolError: The debit was refused or the sandbox failed.
    """
    cost = E2B_COST_MINOR
    timeout = timeout_seconds or E2B_TIMEOUT
    timeout = max(1, min(timeout, MAX_TIMEOUT_SECONDS))

    # --- Step 1: debit first -------------------------------------------------
    try:
        ledger = await authorize_and_deduct(
            agent_id=agent_id,
            amount_minor=cost,
            session=session,
            reason_code="e2b_execution",
            tool_name=TOOL_NAME,
            request_payload={
                "tool": TOOL_NAME,
                "timeout_seconds": timeout,
                "code_length": len(code),
            },
        )
    except InsufficientFundsError as exc:
        raise E2BToolError(
            f"insufficient funds: requested {exc.requested_minor} {exc.currency}, "
            f"available {exc.available_minor} {exc.currency}",
            deducted=False,
        ) from exc
    except BudgetLimitExceededError as exc:
        raise E2BToolError(
            f"budget limit exceeded: {exc.limit_type} limit is {exc.limit_minor} "
            f"{exc.currency}, this execution would bring it to {exc.would_be_minor} "
            f"{exc.currency}",
            deducted=False,
        ) from exc
    except TreasuryError as exc:
        raise E2BToolError(str(exc), deducted=False) from exc

    # --- Step 2: execute second ----------------------------------------------
    try:
        stdout, stderr, elapsed_ms = await _execute_in_sandbox(code, timeout)
        success = True
        error_message = None
    except Exception as exc:
        stdout = ""
        stderr = ""
        elapsed_ms = 0
        success = False
        error_message = f"sandbox execution failed: {type(exc).__name__}: {exc}"

    return E2BExecutionOutput(
        success=success,
        stdout=stdout,
        stderr=stderr,
        error=error_message,
        execution_time_ms=elapsed_ms,
        deducted_minor=ledger.amount_minor,
        balance_before_minor=ledger.balance_before_minor,
        balance_after_minor=ledger.balance_after_minor,
        currency=ledger.currency,
    )


@tool(
    TOOL_NAME,
    description=(
        "Execute Python code inside a secure E2B microVM sandbox. "
        "The agent's treasury wallet is debited before the sandbox starts; "
        "if the wallet cannot cover the execution, nothing runs. "
        "Returns stdout, stderr and the treasury movement."
    ),
    args_schema=E2BExecutionInput,
    return_direct=False,
)
async def e2b_code_executor(code: str, timeout_seconds: int | None = None) -> str:
    """LangChain-compatible entry point for the E2B sandbox tool.

    The database session and the paying agent come from the trusted context
    installed by :func:`bind_tool_context`.
    """
    session, agent_id = _bound_context()
    result = await run_e2b_code_executor(
        code=code,
        timeout_seconds=timeout_seconds,
        session=session,
        agent_id=agent_id,
    )
    return result.model_dump_json()


def build_e2b_code_executor_tool() -> BaseTool:
    """Return the registered E2B tool (same object the graph dispatches to)."""
    return e2b_code_executor


def sandbox_cost_minor() -> int:
    """Current price of one sandboxed execution, in minor units."""
    return E2B_COST_MINOR


def sandbox_timeout_seconds() -> int:
    """Current default execution timeout, in seconds."""
    return E2B_TIMEOUT


def describe_tool() -> dict[str, Any]:
    """Static description of the tool, used by the orchestration layer."""
    return {
        "name": TOOL_NAME,
        "cost_minor": sandbox_cost_minor(),
        "timeout_seconds": sandbox_timeout_seconds(),
        "max_timeout_seconds": MAX_TIMEOUT_SECONDS,
        "max_code_length": MAX_CODE_LENGTH,
    }
