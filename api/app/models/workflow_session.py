"""WorkflowSession: the queryable index of LangGraph workflow threads.

LangGraph persists a thread's state inside the checkpoint tables, where the
values are serialised blobs. That is the right place for durability, but it is
the wrong place for authorisation: answering "does this caller own this
thread?" must not require decoding msgpack blobs.

This table is that index. It is written by the orchestration API whenever a
thread starts, pauses, resumes or is cancelled, and it is the single source of
truth for ownership: a thread id is only ever reachable through the owner id
stored here.

The table is a *projection*, not the source of workflow state. The checkpoint
tables remain authoritative for what the agent actually did.
"""

from __future__ import annotations

import uuid
from typing import TYPE_CHECKING

from sqlalchemy import ForeignKey, Index, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TimestampMixin, UUIDPrimaryKeyMixin

if TYPE_CHECKING:
    from app.models.agent import Agent
    from app.models.user import User


class WorkflowSession(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    """One row per workflow thread, scoped to the owner who started it."""

    __tablename__ = "workflow_sessions"

    # The LangGraph thread id (``thread_<hex>``). Unique across the platform.
    thread_id: Mapped[str] = mapped_column(String(64), nullable=False, unique=True, index=True)
    # The LangGraph run id of the most recent execution.
    run_id: Mapped[str] = mapped_column(String(64), nullable=False)

    # The agent whose wallet pays for this workflow.
    agent_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("agents.id", ondelete="CASCADE"), nullable=False, index=True
    )
    # Denormalised owner id: authorisation must not need a join through the
    # agent row, and the owner must survive the agent being revoked.
    owner_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), nullable=False, index=True
    )

    # running | paused | completed | failed
    status: Mapped[str] = mapped_column(String(16), nullable=False, default="running")
    current_step: Mapped[str] = mapped_column(String(64), nullable=False, default="initialized")
    # First message of the workflow, kept short for the dashboard.
    title: Mapped[str | None] = mapped_column(Text, nullable=True)
    # Last error surfaced by the graph, if any.
    error: Mapped[str | None] = mapped_column(Text, nullable=True)

    agent: Mapped[Agent] = relationship()
    owner: Mapped[User] = relationship()

    __table_args__ = (
        Index("ix_workflow_sessions_owner_created", "owner_id", "created_at"),
        Index("ix_workflow_sessions_owner_status", "owner_id", "status"),
        {
            "comment": (
                "Queryable index of LangGraph threads. Authoritative workflow "
                "state lives in the checkpoint tables; this row owns access "
                "control and listing."
            )
        },
    )
