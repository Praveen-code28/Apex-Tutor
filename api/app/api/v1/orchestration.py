"""FastAPI router for agent orchestration workflows.

Exposes endpoints to start, list, stream, and resume LangGraph workflow
executions with Human-in-the-Loop (HITL) support.

Access control: every thread lookup is scoped to the caller through the
``workflow_sessions`` index. A thread that belongs to somebody else is
reported as *not found* rather than *forbidden*, so the API never confirms
that another owner's thread id exists.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncGenerator
from typing import Any

from fastapi import APIRouter, HTTPException, Query, Request, status
from pydantic import UUID4
from sqlalchemy import func, select
from sse_starlette.sse import EventSourceResponse

from app.api.deps import SessionDep
from app.api.middleware.human_session import CurrentUser, TrustedOrigin
from app.core.config import settings
from app.core.security.audit import append_audit
from app.models.agent import Agent
from app.models.enums import ActorType, AuditEventType, AuditOutcome
from app.models.user import User
from app.models.workflow_session import WorkflowSession
from app.orchestration.graph import get_graph, get_graph_for_testing
from app.orchestration.state import (
    AgentConfig,
    HitLResumeRequest,
    WorkflowStartRequest,
    WorkflowStartResponse,
    WorkflowStateResponse,
    create_initial_state,
    extract_interrupt_payload,
    serialize_state,
)
from app.schemas.common import PageMeta
from app.schemas.workflow import WorkflowListItem, WorkflowListResponse

router = APIRouter(prefix="/workflows", tags=["orchestration"])


# --- Dependency: Get graph instance ---


async def get_orchestration_graph() -> Any:
    """Dependency to get the compiled graph."""
    # In test environment, use the non-persistent graph
    if settings.app_env == "test":
        return get_graph_for_testing()
    return await get_graph()


# --- Helper: Ownership ---


def _workflow_not_found() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_404_NOT_FOUND,
        detail={
            "code": "workflow_not_found",
            "message": "No workflow found for this thread ID",
        },
    )


async def _owned_workflow(
    session: SessionDep,
    user: User,
    thread_id: str,
) -> WorkflowSession:
    """Load a workflow thread that belongs to the caller.

    Raises 404 for both "does not exist" and "belongs to somebody else" so
    the endpoint cannot be used to probe other owners' thread ids.
    """
    workflow = await session.scalar(
        select(WorkflowSession).where(
            WorkflowSession.thread_id == thread_id,
            WorkflowSession.owner_id == user.id,
        )
    )
    if workflow is None:
        raise _workflow_not_found()
    return workflow


async def _audit_workflow_event(
    session: SessionDep,
    request: Request,
    event_type: str,
    outcome: AuditOutcome,
    thread_id: str,
    run_id: str,
    agent_id: UUID4 | None = None,
    reason_code: str | None = None,
    **extra: Any,
) -> None:
    """Persist a workflow audit event."""
    await append_audit(
        session,
        event_type=event_type,
        outcome=outcome,
        actor_type=ActorType.AGENT,
        agent_id=agent_id,
        trace_id=thread_id,
        request_id=run_id,
        reason_code=reason_code,
        http_method=request.method,
        path=request.url.path,
        source_ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        **extra,
    )


def _pending_interrupt(snapshot: Any) -> dict[str, Any] | None:
    """Extract the payload of a pending LangGraph interrupt."""
    interrupts = getattr(snapshot, "interrupts", ()) or ()
    if not interrupts:
        return None
    value = getattr(interrupts[0], "value", interrupts[0])
    if isinstance(value, dict):
        return value
    return {"value": value}


# --- Endpoints ---


@router.get(
    "",
    response_model=WorkflowListResponse,
    summary="List the caller's workflow threads",
)
async def list_workflows(
    session: SessionDep,
    user: CurrentUser,
    limit: int = Query(default=25, ge=1, le=100),
    offset: int = Query(default=0, ge=0),
) -> WorkflowListResponse:
    """Return the caller's workflows, newest first."""
    total = await session.scalar(
        select(func.count())
        .select_from(WorkflowSession)
        .where(WorkflowSession.owner_id == user.id)
    )
    rows = list(
        await session.scalars(
            select(WorkflowSession)
            .where(WorkflowSession.owner_id == user.id)
            .order_by(WorkflowSession.created_at.desc(), WorkflowSession.id)
            .limit(limit)
            .offset(offset)
        )
    )
    agent_names = {
        agent.id: agent.name
        for agent in await session.scalars(
            select(Agent).where(Agent.id.in_([row.agent_id for row in rows]))
        )
    }
    return WorkflowListResponse(
        items=[
            WorkflowListItem(
                thread_id=row.thread_id,
                run_id=row.run_id,
                agent_id=row.agent_id,
                agent_name=agent_names.get(row.agent_id, "unknown"),
                status=row.status,
                current_step=row.current_step,
                title=row.title,
                error=row.error,
                created_at=row.created_at,
                updated_at=row.updated_at,
            )
            for row in rows
        ],
        page=PageMeta(
            limit=limit,
            offset=offset,
            total=int(total or 0),
        ),
    )


@router.post(
    "/start",
    response_model=WorkflowStartResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Start a new agent workflow execution",
)
async def start_workflow(
    payload: WorkflowStartRequest,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> WorkflowStartResponse:
    """Start a new agent workflow and return the thread/run IDs.

    The workflow begins in the 'initialized' state and will execute
    until it either completes, hits a HITL interrupt, or fails.
    """
    graph = await get_orchestration_graph()

    # Verify the user owns the agent
    agent = await session.scalar(
        select(Agent).where(Agent.id == payload.agent_id_uuid, Agent.owner_id == user.id)
    )
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "agent_not_found", "message": "Agent not found or access denied"},
        )

    # Generate IDs
    thread_id = f"thread_{uuid.uuid4().hex}"
    run_id = f"run_{uuid.uuid4().hex}"

    # Build agent config
    if payload.config:
        agent_config = payload.config
    else:
        agent_config = AgentConfig(
            agent_id=agent.id,
            scopes=list(agent.scopes),
            currency=agent.currency,
            spend_limit_per_tx_minor=agent.spend_limit_per_tx_minor,
            spend_limit_daily_minor=agent.spend_limit_daily_minor,
            spend_limit_monthly_minor=agent.spend_limit_monthly_minor,
            requires_hitl=agent.requires_hitl,
        )

    # Register the thread before running it, so an ownership check is possible
    # even if the graph fails on its very first step.
    workflow = WorkflowSession(
        thread_id=thread_id,
        run_id=run_id,
        agent_id=agent.id,
        owner_id=user.id,
        status="running",
        current_step="initialized",
        title=payload.initial_message[:500],
    )
    session.add(workflow)

    # Create initial state
    initial_state = create_initial_state(
        thread_id=thread_id,
        run_id=run_id,
        initial_message=payload.initial_message,
        agent_config=agent_config,
        metadata=payload.metadata,
    )

    # Invoke the graph (this runs until first interrupt or completion)
    config = {"configurable": {"thread_id": thread_id}}
    result = await graph.ainvoke(initial_state, config=config)

    # Serialize response
    pending_interrupt = extract_interrupt_payload(result)
    response = serialize_state(result, pending_interrupt=pending_interrupt)

    workflow.status = response.status
    workflow.current_step = response.current_step
    workflow.error = response.error
    workflow.run_id = response.run_id

    # Audit log
    await _audit_workflow_event(
        session,
        request,
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.ALLOW,
        thread_id=thread_id,
        run_id=run_id,
        agent_id=agent.id,
        reason_code="workflow_started",
        request_payload={"initial_message": payload.initial_message},
        response_summary={"status": response.status, "hitl_required": response.hitl_required},
    )
    await session.commit()

    return WorkflowStartResponse(
        thread_id=response.thread_id,
        run_id=response.run_id,
        status=response.status,
        current_step=response.current_step,
        hitl_required=response.hitl_required,
        hitl_context=response.hitl_context,
        pending_interrupt=response.pending_interrupt,
    )


@router.get(
    "/{thread_id}/stream",
    summary="Stream workflow state changes via Server-Sent Events",
)
async def stream_workflow(
    thread_id: str,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> EventSourceResponse:
    """Stream state changes for a workflow execution.

    The stream replays the recorded transitions (so a late subscriber sees the
    whole journey), emits the current state, and then follows the graph live
    while it still has work to do. It closes when the workflow completes,
    fails, or is waiting for a human decision.

    Event types:

    * ``state`` - one workflow state per transition.
    * ``interrupt`` - the payload of a pending human-approval interrupt.
    * ``done`` - terminal marker carrying the final status.
    * ``error`` - the stream could not be produced.
    """
    graph = await get_orchestration_graph()
    await _owned_workflow(session, user, thread_id)

    config = {"configurable": {"thread_id": thread_id}}

    async def event_generator() -> AsyncGenerator[dict[str, Any]]:
        try:
            snapshot = await graph.aget_state(config)
            if not snapshot or not snapshot.values:
                yield {
                    "event": "error",
                    "data": json.dumps({"error": "workflow not found"}),
                }
                return

            # Replay the recorded transitions, oldest first.
            # ``aget_state_history`` is an async generator, not a coroutine.
            history = [historic async for historic in graph.aget_state_history(config)]
            history.reverse()

            # The current snapshot is the authority for the identifiers: an
            # early checkpoint does not necessarily carry every channel.
            current_thread_id = str(snapshot.values.get("thread_id") or thread_id)
            current_run_id = str(snapshot.values.get("run_id") or "")

            for historic in history[:-1]:
                yield {
                    "event": "state",
                    "data": serialize_state(
                        historic.values,
                        thread_id=current_thread_id,
                        run_id=current_run_id,
                    ).model_dump_json(),
                }

            interrupt_payload = _pending_interrupt(snapshot)
            current = serialize_state(
                snapshot.values,
                pending_interrupt=interrupt_payload,
                thread_id=current_thread_id,
                run_id=current_run_id,
            )
            yield {"event": "state", "data": current.model_dump_json()}

            if interrupt_payload is not None:
                yield {"event": "interrupt", "data": json.dumps(interrupt_payload)}
                yield {
                    "event": "done",
                    "data": json.dumps({"status": current.status, "paused": True}),
                }
                return

            # Follow the graph while it still has work to do.
            if current.status == "running":
                async for chunk in graph.astream(None, config=config, stream_mode="values"):
                    state = serialize_state(chunk)
                    yield {"event": "state", "data": state.model_dump_json()}
                    if state.status in ("paused", "completed", "failed"):
                        break

            yield {
                "event": "done",
                "data": json.dumps({"status": current.status, "paused": False}),
            }
        except Exception as exc:
            yield {
                "event": "error",
                "data": json.dumps({"error": str(exc)}),
            }

    return EventSourceResponse(event_generator())


@router.get(
    "/{thread_id}/state",
    response_model=WorkflowStateResponse,
    summary="Get current workflow state",
)
async def get_workflow_state(
    thread_id: str,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> WorkflowStateResponse:
    """Get the current state of a workflow without advancing it."""
    graph = await get_orchestration_graph()
    await _owned_workflow(session, user, thread_id)
    config = {"configurable": {"thread_id": thread_id}}

    try:
        state = await graph.aget_state(config)
        if not state or not state.values:
            raise _workflow_not_found() from None

        return serialize_state(state.values, pending_interrupt=_pending_interrupt(state))

    except HTTPException:
        raise
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "state_retrieval_failed", "message": str(exc)},
        ) from exc


@router.post(
    "/{thread_id}/resume",
    response_model=WorkflowStateResponse,
    summary="Resume a paused workflow after HITL approval",
)
async def resume_workflow(
    thread_id: str,
    payload: HitLResumeRequest,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> WorkflowStateResponse:
    """Resume a workflow that was paused at a HITL interrupt.

    The caller provides the human's approval decision. The decision is handed
    to the graph as the interrupt's resume value, so the node that asked the
    question is the one that reads the answer.
    """
    graph = await get_orchestration_graph()
    workflow = await _owned_workflow(session, user, thread_id)
    config = {"configurable": {"thread_id": thread_id}}

    # Get current state to verify it's paused at HITL
    current_state = await graph.aget_state(config)
    if not current_state or not current_state.values:
        raise _workflow_not_found() from None

    state_values = current_state.values
    if not state_values.get("hitl_required") or state_values.get("hitl_approved") is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "not_paused", "message": "Workflow is not paused at a HITL interrupt"},
        ) from None

    # Resume the graph. ``Command(resume=...)`` is how LangGraph hands a value
    # back to the node that called ``interrupt()``.
    from langgraph.types import Command

    resume_value = {
        "approved": payload.approved,
        "rejection_reason": payload.rejection_reason,
        "reviewer_notes": payload.reviewer_notes,
    }
    try:
        result = await graph.ainvoke(Command(resume=resume_value), config=config)
    except Exception as exc:
        raise HTTPException(
            status_code=status.HTTP_500_INTERNAL_SERVER_ERROR,
            detail={"code": "resume_failed", "message": str(exc)},
        ) from exc

    # Serialize response
    response = serialize_state(result, pending_interrupt=extract_interrupt_payload(result))

    workflow.status = response.status
    workflow.current_step = response.current_step
    workflow.error = response.error

    # Audit log
    await _audit_workflow_event(
        session,
        request,
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.ALLOW if payload.approved else AuditOutcome.DENY,
        thread_id=thread_id,
        run_id=result.get("run_id", ""),
        agent_id=workflow.agent_id,
        reason_code="hitl_approved" if payload.approved else "hitl_rejected",
        request_payload=payload.model_dump(),
        response_summary={"status": response.status, "hitl_required": response.hitl_required},
    )
    await session.commit()

    return response


@router.post(
    "/{thread_id}/cancel",
    status_code=status.HTTP_204_NO_CONTENT,
    summary="Cancel a running workflow",
)
async def cancel_workflow(
    thread_id: str,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> None:
    """Cancel a workflow execution.

    This marks the workflow as cancelled and prevents further execution.
    """
    graph = await get_orchestration_graph()
    workflow = await _owned_workflow(session, user, thread_id)
    config = {"configurable": {"thread_id": thread_id}}

    # Get current state
    current_state = await graph.aget_state(config)
    if not current_state or not current_state.values:
        raise _workflow_not_found() from None

    # Update state to mark as cancelled
    await graph.aupdate_state(
        config,
        {"error": "Workflow cancelled by user", "current_step": "cancelled"},
    )

    workflow.status = "failed"
    workflow.current_step = "cancelled"
    workflow.error = "Workflow cancelled by user"

    # Audit log
    await _audit_workflow_event(
        session,
        request,
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.ALLOW,
        thread_id=thread_id,
        run_id=current_state.values.get("run_id", ""),
        agent_id=workflow.agent_id,
        reason_code="workflow_cancelled",
    )
    await session.commit()
