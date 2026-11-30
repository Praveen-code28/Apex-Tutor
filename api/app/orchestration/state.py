"""Agent State schema for LangGraph workflows.

Defines the TypedDict state that flows through the graph nodes,
along with Pydantic models for validation and serialization.
"""

from __future__ import annotations

from typing import Annotated, Any, Literal, TypedDict
from uuid import UUID

from langgraph.graph import add_messages
from pydantic import BaseModel, ConfigDict, Field

# --- Core State Schema (TypedDict for LangGraph) ---


class AgentState(TypedDict, total=False):
    """State schema for the agent orchestration graph.

    Attributes:
        thread_id: Unique identifier for this conversation thread.
        run_id: Unique identifier for this specific graph execution.
        agent_id: The paying agent, as a plain string so the checkpoint stores
            it inline (and a checkpoint alone is enough to attribute a run).
        messages: Conversation history (user/assistant/tool messages).
        current_step: Current step in the workflow for observability.
        pending_tool_calls: Tool calls queued for execution.
        tool_results: Results from executed tool calls.
        hitl_required: Whether human-in-the-loop approval is required.
        hitl_context: Context data for the HITL interrupt (what needs approval).
        hitl_approved: Whether the HITL was approved (set on resume).
        hitl_rejection_reason: Reason if HITL was rejected.
        agent_config: Configuration for the agent (scopes, limits, etc.).
        metadata: Arbitrary metadata for the workflow.
        error: Error message if the graph failed.
    """
    thread_id: str
    run_id: str
    agent_id: str
    messages: Annotated[list[Any], add_messages]
    current_step: str
    pending_tool_calls: list[dict[str, Any]]
    tool_results: list[dict[str, Any]]
    hitl_required: bool
    hitl_context: dict[str, Any] | None
    hitl_approved: bool | None
    hitl_rejection_reason: str | None
    agent_config: dict[str, Any]
    metadata: dict[str, Any]
    error: str | None


# --- Pydantic Models for API / Serialization ---


class HitLContext(BaseModel):
    """Context presented to the human for approval."""

    model_config = ConfigDict(extra="forbid", strict=True)

    action: str = Field(..., description="The action requiring approval")
    description: str = Field(..., description="Human-readable description")
    parameters: dict[str, Any] = Field(default_factory=dict, description="Action parameters")
    risk_level: Literal["low", "medium", "high", "critical"] = Field(default="medium")
    suggested_action: Literal["approve", "reject"] = Field(default="approve")


class AgentConfig(BaseModel):
    """Agent configuration passed into the workflow."""

    model_config = ConfigDict(extra="forbid", strict=True)

    agent_id: UUID
    scopes: list[str] = Field(default_factory=list)
    currency: str = Field(default="USD")
    spend_limit_per_tx_minor: int = Field(default=0, ge=0)
    spend_limit_daily_minor: int = Field(default=0, ge=0)
    spend_limit_monthly_minor: int = Field(default=0, ge=0)
    requires_hitl: bool = Field(default=True)


class WorkflowStartRequest(BaseModel):
    """Request to start a new workflow."""

    model_config = ConfigDict(extra="forbid", strict=True)

    # UUID v4 pattern: xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx
    _UUID_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$"

    agent_id: str = Field(..., pattern=_UUID_PATTERN)
    initial_message: str = Field(..., min_length=1, max_length=10000)
    config: AgentConfig | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)

    @property
    def agent_id_uuid(self) -> UUID:
        """Convert agent_id string to UUID."""
        return UUID(self.agent_id)


class WorkflowStartResponse(BaseModel):
    """Response after starting a workflow."""

    model_config = ConfigDict(extra="forbid", strict=True)

    thread_id: str
    run_id: str
    status: Literal["running", "paused", "completed", "failed"]
    current_step: str
    hitl_required: bool
    hitl_context: HitLContext | None = None
    pending_interrupt: dict[str, Any] | None = None


class WorkflowStateResponse(BaseModel):
    """Current state of a workflow."""

    model_config = ConfigDict(extra="forbid", strict=True)

    thread_id: str
    run_id: str
    status: Literal["running", "paused", "completed", "failed"]
    current_step: str
    messages: list[dict[str, Any]] = Field(default_factory=list)
    tool_results: list[dict[str, Any]] = Field(default_factory=list)
    hitl_required: bool
    hitl_context: HitLContext | None = None
    hitl_approved: bool | None = None
    hitl_rejection_reason: str | None = None
    pending_interrupt: dict[str, Any] | None = None
    error: str | None = None
    metadata: dict[str, Any] = Field(default_factory=dict)


class HitLResumeRequest(BaseModel):
    """Request to resume a paused workflow after HITL."""

    model_config = ConfigDict(extra="forbid", strict=True)

    approved: bool
    rejection_reason: str | None = Field(default=None, max_length=500)
    # Optional additional context from the human reviewer
    reviewer_notes: str | None = Field(default=None, max_length=2000)


# --- Helper Functions ---


def create_initial_state(
    thread_id: str,
    run_id: str,
    initial_message: str,
    agent_config: AgentConfig,
    metadata: dict[str, Any] | None = None,
) -> AgentState:
    """Create the initial state for a new workflow execution."""
    return AgentState(
        thread_id=thread_id,
        run_id=run_id,
        agent_id=str(agent_config.agent_id),
        messages=[
            {"role": "user", "content": initial_message}
        ],
        current_step="initialized",
        pending_tool_calls=[],
        tool_results=[],
        hitl_required=False,
        hitl_context=None,
        hitl_approved=None,
        hitl_rejection_reason=None,
        agent_config=agent_config.model_dump(mode="json"),
        metadata=metadata or {},
        error=None,
    )


def serialize_state(
    state: AgentState,
    *,
    pending_interrupt: dict[str, Any] | None = None,
    thread_id: str | None = None,
    run_id: str | None = None,
) -> WorkflowStateResponse:
    """Convert AgentState to API response model.

    ``thread_id`` and ``run_id`` may be supplied as fallbacks: a checkpoint
    from the history does not always carry every channel (the input
    checkpoint only holds the channels the caller wrote), and a replayed
    state still has to identify its thread.
    """
    hitl_context = None
    raw_context = state.get("hitl_context")
    if raw_context:
        hitl_context = (
            raw_context
            if isinstance(raw_context, HitLContext)
            else HitLContext.model_validate(raw_context)
        )

    # Convert messages to dictionaries (handle LangChain message objects)
    messages = state.get("messages", [])
    serialized_messages = []
    for msg in messages:
        if hasattr(msg, "model_dump"):
            # LangChain message object
            serialized_messages.append(msg.model_dump())
        elif isinstance(msg, dict):
            serialized_messages.append(msg)
        else:
            # Fallback: try to convert to dict
            try:
                serialized_messages.append(dict(msg))
            except (TypeError, ValueError):
                serialized_messages.append({"content": str(msg), "role": "unknown"})

    return WorkflowStateResponse(
        thread_id=str(state.get("thread_id") or thread_id or ""),
        run_id=str(state.get("run_id") or run_id or ""),
        status=_get_status(state),
        current_step=state.get("current_step", "unknown"),
        messages=serialized_messages,
        tool_results=list(state.get("tool_results", []) or []),
        hitl_required=state.get("hitl_required", False),
        hitl_context=hitl_context,
        hitl_approved=state.get("hitl_approved"),
        hitl_rejection_reason=state.get("hitl_rejection_reason"),
        pending_interrupt=pending_interrupt,
        error=state.get("error"),
        metadata=state.get("metadata", {}),
    )


def extract_interrupt_payload(result: dict[str, Any]) -> dict[str, Any] | None:
    """Pull the pending interrupt payload out of a graph result.

    LangGraph returns interrupted runs as ``{"__interrupt__": (Interrupt(...),)}``.
    The payload is the value the node passed to ``interrupt()``.
    """
    interrupts = result.get("__interrupt__")
    if not interrupts:
        return None
    if isinstance(interrupts, (list, tuple)):
        if not interrupts:
            return None
        first = interrupts[0]
    else:
        first = interrupts
    value = getattr(first, "value", first)
    if isinstance(value, dict):
        return value
    return {"value": value}


def _get_status(state: AgentState) -> Literal["running", "paused", "completed", "failed"]:
    """Determine workflow status from state."""
    if state.get("error"):
        return "failed"
    if state.get("hitl_required") and state.get("hitl_approved") is None:
        return "paused"
    if state.get("current_step") == "completed":
        return "completed"
    return "running"