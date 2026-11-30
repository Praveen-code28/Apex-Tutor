"""LangGraph StateGraph compilation for the agent orchestration workflow.

This module compiles the StateGraph with the Postgres checkpointer attached,
providing a ready-to-use graph instance for the API layer.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from typing import Any

from langgraph.checkpoint.base import BaseCheckpointSaver
from langgraph.graph import END, START, StateGraph
from sqlalchemy.ext.asyncio import AsyncSession

from app.orchestration.nodes import agent_node, hitl_node, tool_node
from app.orchestration.state import AgentState
from app.orchestration.tools.e2b_sandbox import bind_tool_context

# Type alias for checkpointer with string versioning (PostgresSaver uses str)
Checkpointer = BaseCheckpointSaver[str]

# A provider yields a session that is already inside a transaction boundary.
SessionProvider = Callable[[], AbstractAsyncContextManager[AsyncSession]]

# Compiled production graph (Postgres checkpointer), initialised lazily.
_compiled_graph: Any = None

# Compiled test graph, kept for the lifetime of the process so a workflow
# started in one request is still readable in the next one.
_test_graph: Any = None


def _agent_id_from_state(state: AgentState) -> uuid.UUID:
    """Read the paying agent id out of the trusted workflow state."""
    raw = state.get("agent_config", {}).get("agent_id", "")
    return uuid.UUID(str(raw))


def build_graph(
    checkpointer: Checkpointer | None = None,
    session_provider: SessionProvider | None = None,
) -> Any:
    """Build and compile the agent orchestration StateGraph.

    Args:
        checkpointer: Optional checkpointer for persistence. If not provided,
                     the graph is compiled without persistence (for testing).
        session_provider: Optional provider of database sessions for treasury
                     operations. Required for production use with the E2B tool.

    Returns:
        Compiled LangGraph StateGraph ready for invocation.
    """
    graph = StateGraph(AgentState)

    graph.add_node("agent_node", agent_node)
    graph.add_node("hitl_node", hitl_node)

    if session_provider is not None:

        async def tool_node_wrapper(state: AgentState) -> dict[str, Any]:
            """Run tool_node with a session and the paying agent bound."""
            agent_id = _agent_id_from_state(state)
            async with session_provider() as session:
                with bind_tool_context(session, agent_id):
                    return await tool_node(state)

        graph.add_node("tool_node", tool_node_wrapper)
    else:
        # Testing without a database: the tool refuses to run because it has
        # no session, and the workflow reports that failure to the agent.
        graph.add_node("tool_node", tool_node)

    # Start -> agent_node (initial decision)
    graph.add_edge(START, "agent_node")

    def route_after_agent(state: AgentState) -> str:
        """Decide where the graph goes after the agent has decided."""
        current_step = state.get("current_step", "")
        hitl_required = bool(state.get("hitl_required", False))
        hitl_approved = state.get("hitl_approved")

        # A pending approval always wins: the tool must not run before a human
        # has signed off.
        if hitl_required and hitl_approved is None:
            return "hitl_node"
        if current_step == "tool_called":
            return "tool_node"
        if current_step == "completed":
            return END
        # "awaiting_tool_execution" stays on the agent node for one more tick.
        return "agent_node"

    graph.add_conditional_edges(
        "agent_node",
        route_after_agent,
        {
            "tool_node": "tool_node",
            "hitl_node": "hitl_node",
            "agent_node": "agent_node",
            END: END,
        },
    )

    # tool_node -> agent_node (after tool execution, back to agent for the
    # next decision).
    graph.add_edge("tool_node", "agent_node")

    # hitl_node routes itself with Command(goto=...) once the human decides.

    if checkpointer:
        return graph.compile(checkpointer=checkpointer)
    return graph.compile()


async def get_graph() -> Any:
    """Get the compiled graph instance, initializing it on first call.

    This function initializes the checkpointer and compiles the graph.
    Should be called once at startup or lazily on first request.
    """
    global _compiled_graph
    if _compiled_graph is None:
        from app.db.session import session_scope
        from app.orchestration.checkpointer import get_checkpointer

        checkpointer = await get_checkpointer()
        _compiled_graph = build_graph(
            checkpointer=checkpointer,
            session_provider=session_scope,
        )
    return _compiled_graph


def get_graph_for_testing() -> Any:
    """Get a graph instance without database persistence.

    The graph keeps an in-memory checkpointer for the lifetime of the process,
    so a thread started by one request can still be inspected by the next.
    """
    global _test_graph
    if _test_graph is None:
        from langgraph.checkpoint.memory import InMemorySaver

        _test_graph = build_graph(checkpointer=InMemorySaver(), session_provider=None)
    return _test_graph


async def close_graph() -> None:
    """Close the graph and associated checkpointer on shutdown."""
    global _compiled_graph, _test_graph
    _compiled_graph = None
    _test_graph = None
    from app.orchestration.checkpointer import close_checkpointer

    await close_checkpointer()
