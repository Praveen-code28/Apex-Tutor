"""treasury budget columns and langgraph checkpoint tables

Revision ID: c3d8e1f4a9b2
Revises: 7b1c9d2e4f60
Create Date: 2026-11-28 12:00:00.000000

Phase 4 (Sandboxed Tools & The Treasury) adds the agent wallet counters and
the LangGraph durable-checkpoint tables. The DDL is written with
``IF [NOT] EXISTS`` so the migration is safe to run against a database where
the columns were provisioned out of band during development.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "c3d8e1f4a9b2"
down_revision: str | None = "7b1c9d2e4f60"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


_BUDGET_COLUMNS = """
    ALTER TABLE agents
        ADD COLUMN IF NOT EXISTS budget_balance_minor BIGINT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS budget_spent_daily_minor BIGINT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS budget_spent_monthly_minor BIGINT NOT NULL DEFAULT 0,
        ADD COLUMN IF NOT EXISTS budget_last_reset_daily TIMESTAMPTZ,
        ADD COLUMN IF NOT EXISTS budget_last_reset_monthly TIMESTAMPTZ
"""


def _drop_constraint(table: str, *names: str) -> None:
    """Drop every listed constraint name, ignoring the ones that are absent."""
    for name in names:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")


def _add_constraint(table: str, name: str, definition: str) -> None:
    """Add a check constraint unless it is already present.

    The Phase 4 budget columns were provisioned out of band during
    development, so the constraints may already exist in a working database.
    """
    op.execute(
        f"""
        DO $$
        BEGIN
            IF NOT EXISTS (
                SELECT 1 FROM pg_constraint WHERE conname = '{name}'
            ) THEN
                ALTER TABLE {table}
                    ADD CONSTRAINT {name} CHECK ({definition});
            END IF;
        END $$
        """
    )


def upgrade() -> None:
    # --- Agent wallet counters ------------------------------------------------
    op.execute(_BUDGET_COLUMNS)

    # Constraint names carry the ``ck_<table>_<name>`` prefix produced by the
    # ORM naming convention, so the schema and the models agree and Alembic
    # can autogenerate against them.
    _add_constraint(
        "agents",
        "ck_agents_budget_balance_non_negative",
        "budget_balance_minor >= 0",
    )
    _add_constraint(
        "agents",
        "ck_agents_budget_spent_daily_non_negative",
        "budget_spent_daily_minor >= 0",
    )
    _add_constraint(
        "agents",
        "ck_agents_budget_spent_monthly_non_negative",
        "budget_spent_monthly_minor >= 0",
    )

    # A ceiling of 0 means "unlimited"; the guard must not reject spend when
    # the ceiling is unset.
    _drop_constraint(
        "agents",
        "ck_agents_daily_spent_within_limit",
        "daily_spent_within_limit",
    )
    _add_constraint(
        "agents",
        "ck_agents_daily_spent_within_limit",
        "spend_limit_daily_minor = 0"
        " OR budget_spent_daily_minor <= spend_limit_daily_minor",
    )
    _drop_constraint(
        "agents",
        "ck_agents_monthly_spent_within_limit",
        "monthly_spent_within_limit",
    )
    _add_constraint(
        "agents",
        "ck_agents_monthly_spent_within_limit",
        "spend_limit_monthly_minor = 0"
        " OR budget_spent_monthly_minor <= spend_limit_monthly_minor",
    )

    # --- Audit balance guard --------------------------------------------------
    # Credits move the balance up; only debits are required to move it down.
    # The legacy constraint (from the initial schema) is dropped first: it
    # forbids every balance increase and would reject legitimate top-ups.
    _drop_constraint(
        "audit_logs",
        "ck_audit_logs_balance_monotonic",
        "balance_monotonic",
    )
    _add_constraint(
        "audit_logs",
        "ck_audit_logs_balance_monotonic",
        "event_type <> 'treasury.deduction'"
        " OR balance_after_minor IS NULL"
        " OR balance_before_minor IS NULL"
        " OR balance_after_minor <= balance_before_minor",
    )

    # --- LangGraph durable checkpoints ---------------------------------------
    # Mirrors langgraph-checkpoint-postgres 3.2.x. The upstream ``setup()``
    # helper cannot run inside a transaction (it issues CREATE INDEX
    # CONCURRENTLY), so the tables are created here instead.
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS checkpoints (
            thread_id TEXT NOT NULL,
            checkpoint_ns TEXT NOT NULL DEFAULT '',
            checkpoint_id TEXT NOT NULL,
            parent_checkpoint_id TEXT,
            type TEXT,
            checkpoint JSONB NOT NULL,
            metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
            PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS checkpoint_writes (
            thread_id TEXT NOT NULL,
            checkpoint_ns TEXT NOT NULL DEFAULT '',
            checkpoint_id TEXT NOT NULL,
            task_id TEXT NOT NULL,
            idx INTEGER NOT NULL,
            task_path TEXT NOT NULL DEFAULT '',
            channel TEXT NOT NULL,
            type TEXT,
            blob BYTEA,
            PRIMARY KEY (thread_id, checkpoint_ns, checkpoint_id, task_id, idx)
        )
        """
    )
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS checkpoint_blobs (
            thread_id TEXT NOT NULL,
            checkpoint_ns TEXT NOT NULL DEFAULT '',
            channel TEXT NOT NULL,
            version TEXT NOT NULL,
            type TEXT,
            blob BYTEA,
            PRIMARY KEY (thread_id, checkpoint_ns, channel, version)
        )
        """
    )
    op.execute("CREATE INDEX IF NOT EXISTS checkpoints_thread_id_idx ON checkpoints (thread_id)")
    op.execute(
        "CREATE INDEX IF NOT EXISTS checkpoint_writes_thread_id_idx "
        "ON checkpoint_writes (thread_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS checkpoint_blobs_thread_id_idx ON checkpoint_blobs (thread_id)"
    )

    # --- Workflow index -------------------------------------------------------
    # The checkpoint tables hold the authoritative workflow state, but their
    # values are serialised blobs. This table is the queryable projection used
    # for listing threads and for authorising access to them.
    op.execute(
        """
        CREATE TABLE IF NOT EXISTS workflow_sessions (
            id UUID NOT NULL DEFAULT gen_random_uuid(),
            thread_id VARCHAR(64) NOT NULL,
            run_id VARCHAR(64) NOT NULL,
            agent_id UUID NOT NULL,
            owner_id UUID NOT NULL,
            status VARCHAR(16) NOT NULL DEFAULT 'running',
            current_step VARCHAR(64) NOT NULL DEFAULT 'initialized',
            title TEXT,
            error TEXT,
            created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
            CONSTRAINT pk_workflow_sessions PRIMARY KEY (id),
            CONSTRAINT uq_workflow_sessions_thread_id UNIQUE (thread_id),
            CONSTRAINT fk_workflow_sessions_agent_id_agents
                FOREIGN KEY (agent_id) REFERENCES agents (id) ON DELETE CASCADE,
            CONSTRAINT fk_workflow_sessions_owner_id_users
                FOREIGN KEY (owner_id) REFERENCES users (id) ON DELETE CASCADE
        )
        """
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workflow_sessions_thread_id "
        "ON workflow_sessions (thread_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workflow_sessions_agent_id "
        "ON workflow_sessions (agent_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workflow_sessions_owner_id "
        "ON workflow_sessions (owner_id)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workflow_sessions_owner_created "
        "ON workflow_sessions (owner_id, created_at)"
    )
    op.execute(
        "CREATE INDEX IF NOT EXISTS ix_workflow_sessions_owner_status "
        "ON workflow_sessions (owner_id, status)"
    )


def downgrade() -> None:
    op.execute("DROP INDEX IF EXISTS ix_workflow_sessions_owner_status")
    op.execute("DROP INDEX IF EXISTS ix_workflow_sessions_owner_created")
    op.execute("DROP INDEX IF EXISTS ix_workflow_sessions_owner_id")
    op.execute("DROP INDEX IF EXISTS ix_workflow_sessions_agent_id")
    op.execute("DROP INDEX IF EXISTS ix_workflow_sessions_thread_id")
    op.execute("DROP TABLE IF EXISTS workflow_sessions")

    op.execute("DROP INDEX IF EXISTS checkpoint_blobs_thread_id_idx")
    op.execute("DROP INDEX IF EXISTS checkpoint_writes_thread_id_idx")
    op.execute("DROP INDEX IF EXISTS checkpoints_thread_id_idx")
    op.execute("DROP TABLE IF EXISTS checkpoint_blobs")
    op.execute("DROP TABLE IF EXISTS checkpoint_writes")
    op.execute("DROP TABLE IF EXISTS checkpoints")

    _drop_constraint(
        "audit_logs",
        "ck_audit_logs_balance_monotonic",
        "balance_monotonic",
    )
    _add_constraint(
        "audit_logs",
        "ck_audit_logs_balance_monotonic",
        "balance_after_minor IS NULL"
        " OR balance_before_minor IS NULL"
        " OR balance_after_minor <= balance_before_minor",
    )

    _drop_constraint(
        "agents",
        "ck_agents_monthly_spent_within_limit",
        "monthly_spent_within_limit",
    )
    _add_constraint(
        "agents",
        "ck_agents_monthly_spent_within_limit",
        "budget_spent_monthly_minor <= spend_limit_monthly_minor",
    )
    _drop_constraint(
        "agents",
        "ck_agents_daily_spent_within_limit",
        "daily_spent_within_limit",
    )
    _add_constraint(
        "agents",
        "ck_agents_daily_spent_within_limit",
        "budget_spent_daily_minor <= spend_limit_daily_minor",
    )
    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_monthly_non_negative",
        "budget_spent_monthly_non_negative",
    )
    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_daily_non_negative",
        "budget_spent_daily_non_negative",
    )
    _drop_constraint(
        "agents",
        "ck_agents_budget_balance_non_negative",
        "budget_balance_non_negative",
    )

    op.execute(
        """
        ALTER TABLE agents
            DROP COLUMN IF EXISTS budget_last_reset_monthly,
            DROP COLUMN IF EXISTS budget_last_reset_daily,
            DROP COLUMN IF EXISTS budget_spent_monthly_minor,
            DROP COLUMN IF EXISTS budget_spent_daily_minor,
            DROP COLUMN IF EXISTS budget_balance_minor
        """
    )
