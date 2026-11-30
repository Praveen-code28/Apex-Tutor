"""align treasury constraint names with the ORM naming convention

Revision ID: d4e9f2a5b6c7
Revises: c3d8e1f4a9b2
Create Date: 2026-11-28 13:30:00.000000

The Phase 4 revision created the new treasury check constraints without the
``ck_<table>_`` prefix that the ORM naming convention produces, and it left
the legacy ``ck_audit_logs_balance_monotonic`` constraint (from the initial
schema) in place. The legacy guard forbids *every* balance increase, so a
legitimate wallet top-up was rejected by the database.

This revision converges the database onto the names the models declare:

* ``ck_audit_logs_balance_monotonic`` - scoped to ``treasury.deduction`` rows,
  so credits may raise the balance.
* ``ck_agents_*_non_negative`` / ``ck_agents_*_spent_within_limit``.

It is idempotent and forward-only: dropping the columns is not needed, and
the previous revision remains the authoritative record of the Phase 4 schema.
"""

from __future__ import annotations

from collections.abc import Sequence

from alembic import op

revision: str = "d4e9f2a5b6c7"
down_revision: str | None = "c3d8e1f4a9b2"
branch_labels: str | Sequence[str] | None = None
depends_on: str | Sequence[str] | None = None


def _drop_constraint(table: str, *names: str) -> None:
    """Drop every listed constraint name, ignoring the ones that are absent."""
    for name in names:
        op.execute(f"ALTER TABLE {table} DROP CONSTRAINT IF EXISTS {name}")


def _add_constraint(table: str, name: str, definition: str) -> None:
    """Add a check constraint unless it is already present."""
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
    # --- Audit balance guard --------------------------------------------------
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

    # --- Agent wallet guards --------------------------------------------------
    _drop_constraint(
        "agents",
        "ck_agents_budget_balance_non_negative",
        "budget_balance_non_negative",
    )
    _add_constraint(
        "agents",
        "ck_agents_budget_balance_non_negative",
        "budget_balance_minor >= 0",
    )

    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_daily_non_negative",
        "budget_spent_daily_non_negative",
    )
    _add_constraint(
        "agents",
        "ck_agents_budget_spent_daily_non_negative",
        "budget_spent_daily_minor >= 0",
    )

    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_monthly_non_negative",
        "budget_spent_monthly_non_negative",
    )
    _add_constraint(
        "agents",
        "ck_agents_budget_spent_monthly_non_negative",
        "budget_spent_monthly_minor >= 0",
    )

    # A ceiling of 0 means "unlimited".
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


def downgrade() -> None:
    """Restore the un-prefixed names the Phase 4 revision originally used."""
    _drop_constraint(
        "agents",
        "ck_agents_budget_balance_non_negative",
        "budget_balance_non_negative",
    )
    _add_constraint(
        "agents",
        "budget_balance_non_negative",
        "budget_balance_minor >= 0",
    )
    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_daily_non_negative",
        "budget_spent_daily_non_negative",
    )
    _add_constraint(
        "agents",
        "budget_spent_daily_non_negative",
        "budget_spent_daily_minor >= 0",
    )
    _drop_constraint(
        "agents",
        "ck_agents_budget_spent_monthly_non_negative",
        "budget_spent_monthly_non_negative",
    )
    _add_constraint(
        "agents",
        "budget_spent_monthly_non_negative",
        "budget_spent_monthly_minor >= 0",
    )
    _drop_constraint(
        "agents",
        "ck_agents_daily_spent_within_limit",
        "daily_spent_within_limit",
    )
    _add_constraint(
        "agents",
        "daily_spent_within_limit",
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
        "monthly_spent_within_limit",
        "spend_limit_monthly_minor = 0"
        " OR budget_spent_monthly_minor <= spend_limit_monthly_minor",
    )
    _drop_constraint(
        "audit_logs",
        "ck_audit_logs_balance_monotonic",
        "balance_monotonic",
    )
    _add_constraint(
        "audit_logs",
        "balance_monotonic",
        "event_type <> 'treasury.deduction'"
        " OR balance_after_minor IS NULL"
        " OR balance_before_minor IS NULL"
        " OR balance_after_minor <= balance_before_minor",
    )
