"""Test fixtures: every test runs inside a transaction that is rolled back.

No test data ever survives a run, and the suite is safe to execute against the
local development database.
"""

from __future__ import annotations

import asyncio
import os
import sys
import uuid
from collections.abc import AsyncIterator

import pytest
from app.core.config import settings
from app.db.session import SessionFactory, engine
from app.models import Agent, User
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncConnection, AsyncSession

# On Windows, psycopg3 requires a SelectorEventLoop for async operations.
# Set the event loop policy before any event loops are created.
if sys.platform == "win32":
    try:
        asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
    except (AttributeError, RuntimeError):
        # Policy already set or not available
        pass


@pytest.fixture(scope="session", autouse=True)
def _test_environment() -> None:
    """Run the suite in the test environment.

    ``app_env == "test"`` makes the API use the in-memory graph instead of
    the Postgres checkpointer, so tests never write checkpoints into the
    development database.
    """
    settings.app_env = "test"


@pytest.fixture(scope="session", autouse=True)
def _windows_event_loop_policy() -> None:
    """Ensure WindowsSelectorEventLoopPolicy is set for psycopg3 async pool.

    This fixture runs automatically at session start to configure the event loop
    policy before any async connections are created.
    """
    if sys.platform == "win32":
        try:
            asyncio.set_event_loop_policy(asyncio.WindowsSelectorEventLoopPolicy())
        except (AttributeError, RuntimeError):
            pass


@pytest.fixture
async def session() -> AsyncIterator[AsyncSession]:
    try:
        async with engine.connect() as probe:
            await probe.execute(text("SELECT 1"))
    except Exception:
        pytest.skip("PostgreSQL is not reachable - run `docker compose up -d` first")

    connection: AsyncConnection
    async with engine.connect() as connection:
        transaction = await connection.begin()
        # ``create_savepoint`` lets route handlers call ``commit()`` without
        # escaping the outer test transaction: each commit only releases a
        # savepoint, and the fixture rollback still removes every row.
        session = SessionFactory(bind=connection, join_transaction_mode="create_savepoint")
        try:
            yield session
        finally:
            await session.close()
            if transaction.is_active:
                await transaction.rollback()


def make_user(**overrides: object) -> User:
    values: dict[str, object] = {
        "email": f"{uuid.uuid4().hex}@example.com",
        "display_name": "Ada Lovelace",
        "webauthn_user_handle": os.urandom(32),
    }
    values.update(overrides)
    return User(**values)


def make_agent(owner: User, **overrides: object) -> Agent:
    public_key = os.urandom(32)
    values: dict[str, object] = {
        "owner_id": owner.id,
        "name": f"agent-{uuid.uuid4().hex[:8]}",
        "key_id": f"ap_{uuid.uuid4().hex}",
        "public_key": public_key,
        "public_key_jwk": {
            "kty": "OKP",
            "crv": "Ed25519",
            "x": public_key.hex(),
            "use": "sig",
            "alg": "EdDSA",
        },
        "key_fingerprint": uuid.uuid4().hex + uuid.uuid4().hex,
        "spend_limit_per_tx_minor": 500,
        "spend_limit_daily_minor": 10_000,
        "spend_limit_monthly_minor": 100_000,
    }
    values.update(overrides)
    return Agent(**values)
