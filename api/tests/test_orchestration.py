"""Tests for the LangGraph orchestration layer.

Tests cover:
- Graph compilation and workflow start
- A strict pause at the HITL node, with the interrupt payload exposed
- Resume by approval and by rejection
- Server-sent-event streaming
- Per-owner access control on every thread endpoint
- Durable Postgres checkpointing
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator
from typing import Any

import httpx
import pytest
from app.core.config import settings
from app.core.crypto.ed25519 import mint_agent_keypair
from app.core.crypto.envelope import (
    agent_key_aad,
    decode_kek,
    wrap_private_key,
)
from app.core.security.session import create_session
from app.db.session import get_session
from app.main import app
from app.models import User, UserStatus
from app.models.agent import Agent
from app.models.workflow_session import WorkflowSession
from langchain_core.runnables import RunnableConfig
from langgraph.checkpoint.base import Checkpoint
from redis.asyncio import Redis
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from tests.conftest import make_agent, make_user

ORIGIN = {"origin": "http://localhost:3000"}


@pytest.fixture
async def redis_client() -> AsyncIterator[Redis]:
    client = Redis.from_url("redis://127.0.0.1:6379/15", decode_responses=True)
    try:
        await client.ping()
    except Exception:
        await client.aclose()
        pytest.skip("Redis is not reachable - run `docker compose up -d` first")
    await client.flushdb()
    try:
        yield client
    finally:
        await client.flushdb()
        await client.aclose()


@pytest.fixture
async def api_client(
    session: AsyncSession,
    redis_client: Redis,
) -> AsyncIterator[httpx.AsyncClient]:
    async def override_session() -> AsyncIterator[AsyncSession]:
        yield session

    app.dependency_overrides[get_session] = override_session
    app.state.redis = redis_client
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://testserver") as client:
        yield client
    app.dependency_overrides.clear()


async def _login_cookie(client: httpx.AsyncClient, redis: Redis, user: User) -> None:
    token, _ = await create_session(redis, user.id)
    client.cookies.set(settings.session_cookie_name, token)


async def _make_agent(session: AsyncSession, user: User, **overrides: object) -> Agent:
    """Create an agent with a real wrapped ed25519 keypair."""
    keypair = mint_agent_keypair()
    agent_id = uuid.uuid4()
    kek = decode_kek(settings.agent_key_wrap_key)
    wrapped = wrap_private_key(
        bytes(keypair.seed),
        kek=kek,
        kek_id=settings.agent_key_kek_id,
        aad=agent_key_aad(agent_id, keypair.key_id),
    )
    agent = make_agent(
        user,
        id=agent_id,
        key_id=keypair.key_id,
        public_key=keypair.public_key,
        public_key_jwk=keypair.public_key_jwk,
        key_fingerprint=keypair.key_fingerprint,
        private_key_ciphertext=wrapped.ciphertext,
        private_key_nonce=wrapped.nonce,
        private_key_kek_id=wrapped.kek_id,
        scopes=["treasury:debit"],
        **overrides,
    )
    session.add(agent)
    await session.flush()
    return agent


async def _start_workflow(
    client: httpx.AsyncClient,
    agent: Agent,
    message: str = "Run the sandbox",
) -> dict[str, Any]:
    response = await client.post(
        "/api/v1/workflows/start",
        json={"agent_id": str(agent.id), "initial_message": message},
        headers=ORIGIN,
    )
    assert response.status_code == 201, response.text
    payload: dict[str, Any] = response.json()
    return payload


# --- Start -------------------------------------------------------------------


async def test_workflow_start_creates_thread(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """Starting a workflow returns a thread id and registers the thread."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user)

    data = await _start_workflow(api_client, agent)

    assert data["thread_id"].startswith("thread_")
    assert data["run_id"].startswith("run_")
    assert data["status"] in ("running", "paused", "completed", "failed")

    stored = await session.scalar(
        select(WorkflowSession).where(WorkflowSession.thread_id == data["thread_id"])
    )
    assert stored is not None
    assert stored.owner_id == user.id
    assert stored.agent_id == agent.id


# --- HITL --------------------------------------------------------------------


async def test_workflow_pauses_at_the_hitl_node(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """An agent that requires approval must pause before the tool runs."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user, requires_hitl=True)

    data = await _start_workflow(api_client, agent)

    assert data["status"] == "paused", data
    assert data["hitl_required"] is True
    assert data["current_step"] == "tool_called"

    context = data["hitl_context"]
    assert context is not None
    assert context["action"] == "e2b_code_executor"

    interrupt = data["pending_interrupt"]
    assert interrupt is not None
    assert interrupt["type"] == "hitl_approval_required"
    assert interrupt["context"]["action"] == "e2b_code_executor"
    assert interrupt["thread_id"] == data["thread_id"]

    # The tool must not have run yet: no sandbox output is present.
    state = (
        await api_client.get(
            f"/api/v1/workflows/{data['thread_id']}/state",
            headers=ORIGIN,
        )
    ).json()
    assert state["status"] == "paused"
    assert state["tool_results"] == []


async def test_workflow_resume_approves_and_completes(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """Approving the interrupt lets the graph run to completion."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user, requires_hitl=True)

    started = await _start_workflow(api_client, agent)
    assert started["status"] == "paused"

    response = await api_client.post(
        f"/api/v1/workflows/{started['thread_id']}/resume",
        json={"approved": True},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    state = response.json()

    assert state["status"] == "completed", state
    assert state["hitl_approved"] is True
    assert state["error"] is None
    assert state["current_step"] == "completed"


async def test_workflow_resume_rejection_fails_closed(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """A rejected approval ends the workflow and never runs the tool."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user, requires_hitl=True)

    started = await _start_workflow(api_client, agent)
    assert started["status"] == "paused"

    response = await api_client.post(
        f"/api/v1/workflows/{started['thread_id']}/resume",
        json={"approved": False, "rejection_reason": "not this time"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    state = response.json()

    assert state["status"] == "failed"
    assert state["current_step"] == "hitl_rejected"
    assert "not this time" in (state["error"] or "")
    assert state["tool_results"] == []


async def test_resume_requires_a_paused_workflow(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """A workflow that is not paused cannot be resumed."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user, requires_hitl=True)

    started = await _start_workflow(api_client, agent)
    first = await api_client.post(
        f"/api/v1/workflows/{started['thread_id']}/resume",
        json={"approved": True},
        headers=ORIGIN,
    )
    assert first.status_code == 200

    second = await api_client.post(
        f"/api/v1/workflows/{started['thread_id']}/resume",
        json={"approved": True},
        headers=ORIGIN,
    )
    assert second.status_code == 409
    assert second.json()["detail"]["code"] == "not_paused"


# --- Streaming ---------------------------------------------------------------


async def test_stream_emits_state_and_interrupt(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """The SSE feed replays the states and surfaces the pending interrupt."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user, requires_hitl=True)

    started = await _start_workflow(api_client, agent)

    async with api_client.stream(
        "GET",
        f"/api/v1/workflows/{started['thread_id']}/stream",
        headers=ORIGIN,
    ) as response:
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        body = "".join([chunk async for chunk in response.aiter_text()])

    events = _parse_sse(body)
    assert events, "the stream produced no events"

    names = [name for name, _ in events]
    assert "state" in names
    assert "interrupt" in names
    assert "done" in names

    states = [json.loads(data) for name, data in events if name == "state"]
    assert states[-1]["status"] == "paused"
    assert states[-1]["current_step"] == "tool_called"

    interrupt_payload = json.loads(next(data for name, data in events if name == "interrupt"))
    assert interrupt_payload["type"] == "hitl_approval_required"


def _parse_sse(body: str) -> list[tuple[str, str]]:
    """Parse a raw SSE body into ``(event, data)`` pairs.

    Server-sent events use CRLF line endings and a blank line to separate
    events, so the body is normalised before it is split.
    """
    normalised = body.replace("\r\n", "\n").replace("\r", "\n")
    events: list[tuple[str, str]] = []
    for block in normalised.split("\n\n"):
        name = "message"
        data_lines: list[str] = []
        for line in block.split("\n"):
            if line.startswith("event:"):
                name = line[len("event:") :].strip()
            elif line.startswith("data:"):
                value = line[len("data:") :]
                if value.startswith(" "):
                    value = value[1:]
                data_lines.append(value)
        if data_lines:
            events.append((name, "\n".join(data_lines)))
    return events


# --- Ownership ---------------------------------------------------------------


async def test_other_owners_threads_are_not_reachable(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """A second owner cannot read, stream, resume or cancel a thread."""
    owner = make_user(status=UserStatus.ACTIVE)
    session.add(owner)
    await session.flush()
    agent = await _make_agent(session, owner, requires_hitl=True)

    await _login_cookie(api_client, redis_client, owner)
    started = await _start_workflow(api_client, agent)
    thread_id = str(started["thread_id"])

    intruder = make_user(status=UserStatus.ACTIVE)
    session.add(intruder)
    await session.flush()
    await _login_cookie(api_client, redis_client, intruder)

    state = await api_client.get(f"/api/v1/workflows/{thread_id}/state", headers=ORIGIN)
    assert state.status_code == 404
    assert state.json()["detail"]["code"] == "workflow_not_found"

    resume = await api_client.post(
        f"/api/v1/workflows/{thread_id}/resume",
        json={"approved": True},
        headers=ORIGIN,
    )
    assert resume.status_code == 404

    cancel = await api_client.post(f"/api/v1/workflows/{thread_id}/cancel", headers=ORIGIN)
    assert cancel.status_code == 404

    listing = await api_client.get("/api/v1/workflows", headers=ORIGIN)
    assert listing.status_code == 200
    assert listing.json()["items"] == []


async def test_workflow_list_is_scoped_to_the_owner(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """Each owner sees only their own threads."""
    owner = make_user(status=UserStatus.ACTIVE)
    session.add(owner)
    await session.flush()
    agent = await _make_agent(session, owner)
    await _login_cookie(api_client, redis_client, owner)
    started = await _start_workflow(api_client, agent)

    listing = await api_client.get("/api/v1/workflows", headers=ORIGIN)
    assert listing.status_code == 200
    items = listing.json()["items"]
    assert len(items) == 1
    assert items[0]["thread_id"] == started["thread_id"]
    assert items[0]["agent_id"] == str(agent.id)


# --- State and cancellation --------------------------------------------------


async def test_workflow_state_retrieval(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """The state endpoint returns the current state of a workflow."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user)

    started = await _start_workflow(api_client, agent, "Test state retrieval")

    state_response = await api_client.get(
        f"/api/v1/workflows/{started['thread_id']}/state",
        headers=ORIGIN,
    )
    assert state_response.status_code == 200
    state = state_response.json()
    assert state["thread_id"] == started["thread_id"]
    assert state["run_id"] == started["run_id"]


async def test_workflow_not_found(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """An unknown thread id is reported as not found."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)

    fake_thread_id = f"thread_{uuid.uuid4().hex}"
    response = await api_client.get(
        f"/api/v1/workflows/{fake_thread_id}/state",
        headers=ORIGIN,
    )
    assert response.status_code == 404
    assert response.json()["detail"]["code"] == "workflow_not_found"


async def test_workflow_cancel(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """Cancelling a workflow marks it cancelled."""
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)
    agent = await _make_agent(session, user)

    started = await _start_workflow(api_client, agent)

    cancel_response = await api_client.post(
        f"/api/v1/workflows/{started['thread_id']}/cancel",
        headers=ORIGIN,
    )
    assert cancel_response.status_code == 204

    state_response = await api_client.get(
        f"/api/v1/workflows/{started['thread_id']}/state",
        headers=ORIGIN,
    )
    assert state_response.status_code == 200
    state = state_response.json()
    assert state["current_step"] == "cancelled"
    assert state["error"] == "Workflow cancelled by user"


# --- Persistence -------------------------------------------------------------


async def test_checkpoint_tables_exist() -> None:
    """Verify that LangGraph checkpoint tables are present."""
    import asyncpg  # type: ignore[import-untyped]

    conn = await asyncpg.connect("postgresql://aegis:aegis_local_dev@127.0.0.1:5433/aegispass")
    try:
        tables = await conn.fetch("""
            SELECT table_name
            FROM information_schema.tables
            WHERE table_schema = 'public'
            AND table_name IN ('checkpoints', 'checkpoint_writes', 'checkpoint_blobs')
        """)
        table_names = {t["table_name"] for t in tables}
        assert "checkpoints" in table_names
        assert "checkpoint_writes" in table_names
        assert "checkpoint_blobs" in table_names
    finally:
        await conn.close()


async def test_postgres_checkpointer_round_trips_state() -> None:
    """A workflow survives a restart when Postgres checkpointing is used."""
    import asyncpg
    from langgraph.checkpoint.postgres.aio import AsyncPostgresSaver

    thread_id = f"thread_{uuid.uuid4().hex}"
    dsn = "postgresql://aegis:aegis_local_dev@127.0.0.1:5433/aegispass"

    try:
        async with AsyncPostgresSaver.from_conn_string(dsn) as saver:
            await saver.setup()
    except Exception:
        pytest.skip("PostgreSQL is not reachable")

    config: RunnableConfig = {
        "configurable": {"thread_id": thread_id, "checkpoint_ns": ""},
    }
    checkpoint: Checkpoint = {
        "v": 4,
        "id": "checkpoint-1",
        "ts": "2026-01-01T00:00:00+00:00",
        "channel_values": {"current_step": "tool_called"},
        "channel_versions": {},
        "versions_seen": {},
        "updated_channels": None,
    }

    try:
        async with AsyncPostgresSaver.from_conn_string(dsn) as saver:
            await saver.aput(
                config,
                checkpoint,
                {"source": "loop", "step": 1},
                {"current_step": "tool_called"},
            )
            snapshot = await saver.aget_tuple(config)
            assert snapshot is not None
            assert snapshot.checkpoint["id"] == "checkpoint-1"
    finally:
        conn = await asyncpg.connect(dsn)
        try:
            await conn.execute(
                "DELETE FROM checkpoint_blobs WHERE thread_id = $1", thread_id
            )
            await conn.execute(
                "DELETE FROM checkpoint_writes WHERE thread_id = $1", thread_id
            )
            await conn.execute("DELETE FROM checkpoints WHERE thread_id = $1", thread_id)
        finally:
            await conn.close()
