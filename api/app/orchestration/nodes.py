"""Graph nodes for the agent orchestration workflow.

Each node is an async function that receives the current state and returns
a partial state update. Nodes can be composed into a LangGraph StateGraph.

The workflow is deliberately explicit about *when money can move*:

``agent_node`` decides, ``hitl_node`` asks a human, and only then does
``tool_node`` run the tool. The tool itself debits the wallet before the
sandbox starts.
"""

from __future__ import annotations

import uuid
from typing import Any, Literal

from langgraph.types import Command, interrupt

from app.orchestration.state import AgentState, HitLContext
from app.orchestration.tools.e2b_sandbox import (
    E2BToolError,
    e2b_code_executor,
    sandbox_cost_minor,
)
from app.services.treasury import (
    BudgetLimitExceededError,
    InsufficientFundsError,
    TreasuryError,
)

# The code the stubbed LLM asks the sandbox to run when the caller does not
# supply its own snippet through ``metadata["code"]``.
DEFAULT_SANDBOX_CODE = (
    "print('Hello from the AegisPass E2B sandbox!')\n"
    "values = [n * n for n in range(1, 6)]\n"
    "print('squares:', values)\n"
    "print('sum:', sum(values))"
)

# Tools the graph is allowed to dispatch to. Anything else is refused rather
# than silently simulated, so a model cannot invent a capability.
REGISTERED_TOOLS = frozenset({"e2b_code_executor"})


# --- Node: Agent Decision Node ---


async def agent_node(state: AgentState) -> dict[str, Any]:
    """Stubbed LLM decision node.

    A real implementation would call an LLM here. The stub keeps the same
    shape: it emits a tool call, and the graph decides whether a human has to
    approve it before the tool is allowed to run.
    """
    current_step = state.get("current_step", "initialized")
    tool_results = state.get("tool_results", [])
    pending_tool_calls = state.get("pending_tool_calls", [])

    # Tool calls are waiting to be executed by tool_node.
    if pending_tool_calls:
        return {
            "current_step": "awaiting_tool_execution",
            "messages": [
                {"role": "assistant", "content": f"Executing {len(pending_tool_calls)} tool(s)..."}
            ],
        }

    # Tool results are in: summarise them.
    if tool_results and current_step == "tool_executed":
        failures = [
            result
            for result in tool_results
            if not result.get("success", True)
            and isinstance(result.get("result"), dict)
            and result["result"].get("error")
        ]
        if failures:
            error_message = failures[0]["result"]["error"]
            return {
                "current_step": "completed",
                "messages": [
                    {
                        "role": "assistant",
                        "content": (
                            f"Tool execution failed: {error_message}. "
                            "The wallet was not charged beyond the approved amount; "
                            "review the balance or request a top-up."
                        ),
                    },
                ],
            }

        return {
            "current_step": "completed",
            "messages": [
                {"role": "assistant", "content": "Workflow completed successfully."}
            ],
        }

    # Initial decision: emit a tool call.
    if current_step == "initialized":
        code = state.get("metadata", {}).get("code") or DEFAULT_SANDBOX_CODE
        tool_call: dict[str, Any] = {
            "id": f"call_{uuid.uuid4().hex[:8]}",
            "name": "e2b_code_executor",
            # The paying agent is bound from trusted state, never from the
            # model's arguments.
            "args": {"code": code, "timeout_seconds": 30},
        }

        requires_hitl, hitl_context = should_trigger_hitl(
            state, tool_call["name"], tool_call["args"]
        )

        update: dict[str, Any] = {
            "current_step": "tool_called",
            "pending_tool_calls": [tool_call],
            "messages": [
                {
                    "role": "assistant",
                    "content": "I need to execute code in the E2B sandbox.",
                    "tool_calls": [tool_call],
                }
            ],
        }
        if requires_hitl and hitl_context is not None:
            update["hitl_required"] = True
            update["hitl_context"] = hitl_context.model_dump(mode="json")
        return update

    # Default: complete.
    return {
        "current_step": "completed",
        "messages": [{"role": "assistant", "content": "Workflow completed."}],
    }


# --- Node: Tool Execution Node ---


async def tool_node(state: AgentState) -> dict[str, Any]:
    """Execute the pending tool calls.

    The E2B tool is dispatched through the LangChain tool object so the graph
    exercises the same surface an LLM would call. Treasury and sandbox
    failures are turned into tool results rather than crashing the workflow:
    the agent gets a message it can reason about.
    """
    pending_tool_calls = state.get("pending_tool_calls", [])
    if not pending_tool_calls:
        return {"current_step": "no_tools_pending"}

    tool_results: list[dict[str, Any]] = []
    for tool_call in pending_tool_calls:
        tool_name = tool_call.get("name", "unknown")
        tool_args = tool_call.get("args", tool_call.get("arguments", {})) or {}

        if tool_name not in REGISTERED_TOOLS:
            tool_results.append(
                {
                    "tool_call_id": tool_call.get("id", ""),
                    "name": tool_name,
                    "success": False,
                    "result": {
                        "success": False,
                        "error": f"unknown tool {tool_name!r}; it is not registered",
                    },
                }
            )
            continue

        try:
            raw = await e2b_code_executor.ainvoke(
                {
                    "code": str(tool_args.get("code", "")),
                    "timeout_seconds": tool_args.get("timeout_seconds"),
                }
            )
            tool_result = _decode_tool_output(raw)
        except InsufficientFundsError as exc:
            tool_result = {
                "success": False,
                "error": f"insufficient funds: {exc.reason}",
                "requested_minor": exc.requested_minor,
                "available_minor": exc.available_minor,
                "currency": exc.currency,
            }
        except BudgetLimitExceededError as exc:
            tool_result = {
                "success": False,
                "error": f"budget limit exceeded: {exc.limit_type}",
                "limit_minor": exc.limit_minor,
                "would_be_minor": exc.would_be_minor,
                "currency": exc.currency,
            }
        except E2BToolError as exc:
            tool_result = {
                "success": False,
                "error": str(exc),
                "deducted": exc.deducted,
                "balance_after_minor": exc.balance_after_minor,
            }
        except TreasuryError as exc:
            tool_result = {"success": False, "error": f"treasury error: {exc}"}
        except Exception as exc:
            tool_result = {
                "success": False,
                "error": f"tool execution failed: {type(exc).__name__}: {exc}",
            }

        tool_results.append(
            {
                "tool_call_id": tool_call.get("id", ""),
                "name": tool_name,
                "result": tool_result,
                "success": bool(tool_result.get("success", False)),
            }
        )

    return {
        "current_step": "tool_executed",
        "pending_tool_calls": [],
        "tool_results": tool_results,
    }


def _decode_tool_output(raw: object) -> dict[str, Any]:
    """Turn the tool's JSON string into a structured result."""
    import json

    if isinstance(raw, str):
        try:
            decoded = json.loads(raw)
        except json.JSONDecodeError:
            return {"success": False, "error": "the tool returned malformed output", "raw": raw}
        if isinstance(decoded, dict):
            return decoded
        return {"success": True, "result": decoded}
    if isinstance(raw, dict):
        return raw
    return {"success": True, "result": str(raw)}


# --- Node: Human-in-the-Loop (HITL) Interrupt Node ---


def hitl_node(
    state: AgentState,
) -> Command[Literal["tool_node", "agent_node"]] | dict[str, Any]:
    """Pause the graph until a human decides.

    LangGraph re-executes the whole node when the graph is resumed, so the
    decision is taken from the value ``interrupt()`` returns - not from state
    that the caller happens to have merged in.
    """
    hitl_required = state.get("hitl_required", False)
    if not hitl_required:
        return {"current_step": "hitl_not_required"}

    hitl_context = state.get("hitl_context")
    context_dict = (
        hitl_context.model_dump(mode="json")
        if isinstance(hitl_context, HitLContext)
        else hitl_context
    )
    if not context_dict:
        return {
            "current_step": "hitl_error",
            "error": "HITL was required but no approval context was provided",
            "hitl_required": False,
        }

    decision = interrupt(
        {
            "type": "hitl_approval_required",
            "context": context_dict,
            "thread_id": state.get("thread_id", ""),
            "run_id": state.get("run_id", ""),
            "cost_minor": sandbox_cost_minor(),
        }
    )

    approved, rejection_reason = _parse_hitl_decision(decision)

    if approved:
        return Command(
            goto="tool_node",
            update={
                "current_step": "hitl_approved",
                "hitl_required": False,
                "hitl_approved": True,
                "hitl_context": None,
                "messages": [
                    {
                        "role": "assistant",
                        "content": "A human approved the action; executing the tool now.",
                    }
                ],
            },
        )

    return {
        "current_step": "hitl_rejected",
        "hitl_required": False,
        "hitl_approved": False,
        "hitl_context": None,
        "error": f"human rejected the action: {rejection_reason or 'no reason given'}",
        "messages": [
            {
                "role": "assistant",
                "content": (
                    "The action was rejected by the reviewer"
                    + (f": {rejection_reason}" if rejection_reason else ".")
                ),
            }
        ],
    }


def _parse_hitl_decision(decision: object) -> tuple[bool, str | None]:
    """Read the human's decision out of the interrupt resume value."""
    if not isinstance(decision, dict):
        return False, "the resume payload was not an object"
    approved = decision.get("approved")
    if not isinstance(approved, bool):
        return False, "the resume payload did not contain a boolean 'approved' field"
    reason = decision.get("rejection_reason")
    reason = reason if isinstance(reason, str) else None
    return approved, reason


# --- Helper: Determine if HITL is needed ---


def should_trigger_hitl(
    state: AgentState, tool_name: str, tool_args: dict[str, Any]
) -> tuple[bool, HitLContext | None]:
    """Decide whether a tool call needs human approval.

    The agent's ``requires_hitl`` flag is the primary switch; high-risk tools
    always need approval even when the flag is off.
    """
    agent_config = state.get("agent_config", {})
    requires_hitl = bool(agent_config.get("requires_hitl", True))

    high_risk_tools = {
        "transfer_funds",
        "delete_resource",
        "modify_permissions",
        "deploy_contract",
        "execute_trade",
    }

    spend_limit = int(agent_config.get("spend_limit_per_tx_minor", 0) or 0)
    amount = int(tool_args.get("amount_minor", 0) or 0)

    risk_level: Literal["low", "medium", "high", "critical"] = "medium"
    if tool_name in high_risk_tools:
        risk_level = "critical"
    elif spend_limit > 0 and amount > spend_limit:
        risk_level = "high"

    if not (risk_level in ("high", "critical") or requires_hitl):
        return False, None

    context = HitLContext(
        action=tool_name,
        description=f"Execute {tool_name} with parameters: {tool_args}",
        parameters=tool_args,
        risk_level=risk_level,
        suggested_action="approve" if risk_level != "critical" else "reject",
    )
    return True, context
