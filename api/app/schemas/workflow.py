"""Read contracts for workflow threads."""

from __future__ import annotations

from uuid import UUID

from app.schemas.common import APIModel, PageMeta, Timestamp


class WorkflowListItem(APIModel):
    """One workflow thread in the owner's history."""

    thread_id: str
    run_id: str
    agent_id: UUID
    agent_name: str
    status: str
    current_step: str
    title: str | None
    error: str | None
    created_at: Timestamp
    updated_at: Timestamp


class WorkflowListResponse(APIModel):
    """A page of workflow threads, newest first."""

    items: list[WorkflowListItem]
    page: PageMeta
