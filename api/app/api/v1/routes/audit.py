"""Read-only view over the append-only audit ledger.

There is intentionally no write, update or delete endpoint: the ledger is
append-only by construction, and the only way to add a row is the service
that made the decision.
"""

from __future__ import annotations

import uuid
from typing import Annotated

from fastapi import APIRouter, Query
from sqlalchemy import func, or_, select

from app.api.deps import PaginationDep, SessionDep
from app.api.middleware.human_session import CurrentUser
from app.models.agent import Agent
from app.models.audit_log import AuditLog
from app.schemas.audit_log import AuditLogListResponse, AuditLogRead
from app.schemas.common import PageMeta

router = APIRouter(prefix="/audit-logs", tags=["audit"])


@router.get(
    "",
    response_model=AuditLogListResponse,
    summary="List audit entries visible to the caller",
)
async def list_audit_logs(
    session: SessionDep,
    user: CurrentUser,
    pagination: PaginationDep,
    agent_id: Annotated[uuid.UUID | None, Query()] = None,
    event_type: Annotated[str | None, Query(max_length=64)] = None,
) -> AuditLogListResponse:
    """Return ledger entries for the caller's agents and their own actions.

    The newest entry comes first. Entries written by other owners for other
    agents are never visible.
    """
    owned_agent_ids = select(Agent.id).where(Agent.owner_id == user.id)

    scope = or_(
        AuditLog.agent_id.in_(owned_agent_ids),
        AuditLog.actor_user_id == user.id,
    )

    filters = [scope]
    if agent_id is not None:
        filters.append(AuditLog.agent_id == agent_id)
    if event_type is not None:
        filters.append(AuditLog.event_type == event_type)

    total = await session.scalar(
        select(func.count()).select_from(AuditLog).where(*filters)
    )
    rows = list(
        await session.scalars(
            select(AuditLog)
            .where(*filters)
            .order_by(AuditLog.sequence.desc())
            .limit(pagination.limit)
            .offset(pagination.offset)
        )
    )

    return AuditLogListResponse(
        items=[AuditLogRead.model_validate(row) for row in rows],
        page=PageMeta(
            limit=pagination.limit,
            offset=pagination.offset,
            total=int(total or 0),
        ),
    )
