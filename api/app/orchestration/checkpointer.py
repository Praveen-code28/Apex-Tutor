"""PostgresSaver checkpointer using the existing async SQLAlchemy engine.

This module provides a LangGraph checkpointer that reuses the application's
async PostgreSQL connection pool instead of creating a redundant one.
"""

from __future__ import annotations

import asyncio
import sys
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any

from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver
from psycopg import AsyncConnection
from psycopg_pool import AsyncConnectionPool

from app.db.session import engine


def _assert_compatible_loop() -> None:
    """Fail fast when the running event loop cannot drive psycopg3.

    Windows' default ``ProactorEventLoop`` is incompatible with psycopg3's
    asynchronous connection pool. The failure otherwise surfaces as a
    30-second pool timeout, which is impossible to diagnose from the symptom.

    The checkpointer's pool is the only psycopg3 user in the application, so
    this is the single place where the constraint has to be enforced.
    """
    if sys.platform != "win32":
        return

    loop = asyncio.get_running_loop()
    if isinstance(loop, asyncio.SelectorEventLoop):
        return

    raise RuntimeError(
        "the LangGraph checkpointer needs a SelectorEventLoop on Windows, "
        f"but the server is running on {type(loop).__name__}. "
        "Start the API with 'python -m app.server' (or pass "
        "--loop app.server:select_loop to uvicorn) instead of "
        "'uvicorn app.main:app'."
    )


# Global pool reference for the checkpointer (initialized lazily)
_checkpointer_pool: AsyncConnectionPool[AsyncConnection[dict[str, Any]]] | None = None
_checkpointer: AsyncPostgresSaver | None = None


def _get_connection_string() -> str:
    """Extract the raw PostgreSQL connection string from the SQLAlchemy engine."""
    # The engine's URL contains the asyncpg driver; we need the psycopg3 format.
    # settings.database_dsn uses postgresql+asyncpg://
    # Convert to postgresql:// for psycopg3
    # Use render_as_string(hide_password=False) to get the actual password
    url = engine.url.render_as_string(hide_password=False)
    if url.startswith("postgresql+asyncpg://"):
        url = url.replace("postgresql+asyncpg://", "postgresql://", 1)
    return url


async def get_checkpointer_pool() -> AsyncConnectionPool[AsyncConnection[dict[str, Any]]]:
    """Get or create the async connection pool for the checkpointer.

    This pool is separate from SQLAlchemy's pool but uses the same
    connection string. It's required by AsyncPostgresSaver.
    """
    global _checkpointer_pool
    if _checkpointer_pool is None:
        _assert_compatible_loop()
        conn_string = _get_connection_string()
        # Configure pool with reasonable defaults
        # Use dict_row_factory to match AsyncPostgresSaver's expected type
        from psycopg.rows import dict_row

        _checkpointer_pool = AsyncConnectionPool[AsyncConnection[dict[str, Any]]](
            conn_string,
            min_size=1,
            max_size=5,  # Smaller pool for checkpointer operations
            open=False,  # We'll open it explicitly
            kwargs={"row_factory": dict_row},
        )
        await _checkpointer_pool.open()
    assert _checkpointer_pool is not None
    return _checkpointer_pool


async def get_checkpointer() -> AsyncPostgresSaver:
    """Get or create the AsyncPostgresSaver instance.

    This is the main entry point for obtaining a checkpointer that can
    be used with LangGraph's compile() method.
    """
    global _checkpointer
    if _checkpointer is None:
        pool = await get_checkpointer_pool()
        _checkpointer = AsyncPostgresSaver(pool)
        # Tables and indexes are created manually with correct schema.
        # Skip _checkpointer.setup() because its migrations use
        # CREATE INDEX CONCURRENTLY which cannot run inside a transaction block.
    return _checkpointer


@asynccontextmanager
async def checkpointer_lifespan() -> AsyncIterator[AsyncPostgresSaver]:
    """Context manager for the checkpointer lifecycle.

    Use this in FastAPI lifespan or background workers to ensure
    proper initialization and cleanup.
    """
    checkpointer = await get_checkpointer()
    try:
        yield checkpointer
    finally:
        # Note: We don't close the pool here as it may be shared
        # Pool cleanup happens on application shutdown
        pass


async def close_checkpointer() -> None:
    """Close the checkpointer pool on application shutdown."""
    global _checkpointer_pool, _checkpointer
    if _checkpointer_pool is not None:
        await _checkpointer_pool.close()
        _checkpointer_pool = None
    _checkpointer = None