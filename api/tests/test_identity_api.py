"""API-level tests: WebAuthn options, owner sessions, passport minting, gateway.

These run inside a savepoint so route handlers can ``commit()`` without
escaping the fixture transaction. Redis uses database 15 and is flushed around
each test.
"""

from __future__ import annotations

import json
import uuid
from collections.abc import AsyncIterator

import httpx
import pytest
from app.core.config import settings
from app.core.crypto.ed25519 import b64url_decode, mint_agent_keypair
from app.core.crypto.envelope import (
    agent_key_aad,
    decode_kek,
    wrap_private_key,
)
from app.core.security.http_signature import content_digest, sign_request
from app.core.security.passport import mint_passport, verify_passport
from app.core.security.session import create_session
from app.db.session import get_session
from app.main import app
from app.models import User, UserStatus
from app.models.audit_log import AuditLog
from app.models.enums import AgentStatus
from redis.asyncio import Redis
from sqlalchemy import func, select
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


async def test_registration_options_do_not_create_a_user(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
) -> None:
    response = await api_client.post(
        "/api/v1/auth/register/options",
        json={"email": "New.User@Example.com", "display_name": "New User"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["options"]["rp"]["id"] == "localhost"
    assert body["options"]["user"]["name"] == "new.user@example.com"
    assert body["options"]["challenge"]
    assert len(body["token"]) >= 20

    count = await session.scalar(
        select(func.count()).select_from(User).where(User.email == "new.user@example.com")
    )
    assert count == 0


async def test_login_options_do_not_leak_account_existence(
    api_client: httpx.AsyncClient,
) -> None:
    response = await api_client.post(
        "/api/v1/auth/login/options",
        json={"email": "nobody@example.com"},
        headers=ORIGIN,
    )
    assert response.status_code == 200, response.text
    assert response.json()["options"]["allowCredentials"] == []


async def test_me_requires_a_session(api_client: httpx.AsyncClient) -> None:
    response = await api_client.get("/api/v1/auth/me")
    assert response.status_code == 401
    assert response.json()["detail"]["code"] == "not_authenticated"


async def test_agent_lifecycle_and_passport_issue(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)

    created = await api_client.post(
        "/api/v1/agents",
        json={
            "name": "treasury-bot",
            "description": "pays invoices",
            "scopes": ["treasury:debit", "tools:e2b:execute"],
            "currency": "USD",
            "spend_limit_per_tx_minor": 500,
            "spend_limit_daily_minor": 10_000,
            "spend_limit_monthly_minor": 100_000,
            "requires_hitl": True,
        },
        headers=ORIGIN,
    )
    assert created.status_code == 201, created.text
    agent = created.json()
    assert agent["key_algorithm"] == "Ed25519"
    assert agent["key_id"].startswith("ap_")
    assert "private_key_ciphertext" not in agent
    assert "private_key_nonce" not in agent

    listed = await api_client.get("/api/v1/agents")
    assert listed.status_code == 200
    assert listed.json()["page"]["total"] == 1
    assert listed.json()["items"][0]["id"] == agent["id"]

    issued = await api_client.post(
        f"/api/v1/agents/{agent['id']}/passport",
        headers=ORIGIN,
    )
    assert issued.status_code == 200, issued.text
    passport = issued.json()
    assert passport["token_type"] == "agent-passport+jwt"
    assert passport["claims"]["sub"] == agent["id"]
    assert passport["claims"]["key_id"] == agent["key_id"]

    raw_public_key = b64url_decode(agent["public_key_jwk"]["x"])
    claims = verify_passport(
        passport["token"],
        public_key=raw_public_key,
        expected_key_id=agent["key_id"],
    )
    assert claims.sub == agent["id"]

    revoked = await api_client.post(
        f"/api/v1/agents/{agent['id']}/revoke",
        json={"reason": "test teardown"},
        headers=ORIGIN,
    )
    assert revoked.status_code == 200, revoked.text
    assert revoked.json()["status"] == AgentStatus.REVOKED.value

    denied = await api_client.post(
        f"/api/v1/agents/{agent['id']}/passport",
        headers=ORIGIN,
    )
    assert denied.status_code == 409
    assert denied.json()["detail"]["code"] == "agent_not_active"


async def test_wallet_credit_writes_exactly_one_ledger_entry(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
    redis_client: Redis,
) -> None:
    """A top-up moves the balance and appends a single ledger row.

    The HTTP request is audited as well, but it must not be recorded as a
    second monetary movement: the ledger is a double-entry book, so one
    credit is one row.
    """
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()
    await _login_cookie(api_client, redis_client, user)

    created = await api_client.post(
        "/api/v1/agents",
        json={
            "name": "credited-bot",
            "scopes": ["treasury:debit"],
            "currency": "USD",
            "spend_limit_per_tx_minor": 500,
            "spend_limit_daily_minor": 10_000,
            "spend_limit_monthly_minor": 100_000,
            "requires_hitl": True,
        },
        headers=ORIGIN,
    )
    assert created.status_code == 201, created.text
    agent_id = created.json()["id"]

    credited = await api_client.post(
        f"/api/v1/agents/{agent_id}/wallet/credit",
        json={"amount_minor": 2_500, "reason": "test_top_up"},
        headers=ORIGIN,
    )
    assert credited.status_code == 200, credited.text
    wallet = credited.json()
    assert wallet["balance_minor"] == 2_500
    assert wallet["currency"] == "USD"

    refunds = await session.scalar(
        select(func.count())
        .select_from(AuditLog)
        .where(
            AuditLog.agent_id == uuid.UUID(agent_id),
            AuditLog.event_type == "treasury.refund",
        )
    )
    assert int(refunds or 0) == 1, "a credit must append exactly one ledger row"

    entry = await session.scalar(
        select(AuditLog).where(
            AuditLog.agent_id == uuid.UUID(agent_id),
            AuditLog.event_type == "treasury.refund",
        )
    )
    assert entry is not None
    assert entry.amount_minor == 2_500
    assert entry.balance_before_minor == 0
    assert entry.balance_after_minor == 2_500

    # The read model has to survive the native Postgres types it stores.
    logs = await api_client.get(f"/api/v1/audit-logs?agent_id={agent_id}")
    assert logs.status_code == 200, logs.text
    items = logs.json()["items"]
    assert items, "the ledger feed returned nothing"
    for item in items:
        assert isinstance(item["entry_hash"], str)
        assert len(item["entry_hash"]) == 64
        assert item["source_ip"] is None or isinstance(item["source_ip"], str)


async def test_gateway_requires_passport_and_signature(
    api_client: httpx.AsyncClient,
    session: AsyncSession,
) -> None:
    user = make_user(status=UserStatus.ACTIVE)
    session.add(user)
    await session.flush()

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
    )
    session.add(agent)
    await session.flush()

    minted = mint_passport(agent, keypair.private_key)
    body = json.dumps({"message": "ping", "metadata": {"run": "1"}}).encode()

    signature_input, signature = sign_request(
        method="POST",
        path="/api/v1/gateway/echo",
        authority="testserver",
        private_key=keypair.private_key,
        key_id=keypair.key_id,
        headers={"content-type": "application/json"},
        body=body,
    )
    response = await api_client.post(
        "/api/v1/gateway/echo",
        content=body,
        headers={
            "authorization": f"Bearer {minted.token}",
            "content-type": "application/json",
            "content-digest": content_digest(body),
            "signature-input": signature_input,
            "signature": signature,
        },
    )
    assert response.status_code == 200, response.text
    assert response.json()["echo"] == "ping"
    assert response.json()["content_digest_verified"] is True

    whoami_input, whoami_signature = sign_request(
        method="GET",
        path="/api/v1/gateway/whoami",
        authority="testserver",
        private_key=keypair.private_key,
        key_id=keypair.key_id,
    )
    whoami = await api_client.get(
        "/api/v1/gateway/whoami",
        headers={
            "authorization": f"Bearer {minted.token}",
            "signature-input": whoami_input,
            "signature": whoami_signature,
        },
    )
    assert whoami.status_code == 200, whoami.text
    assert whoami.json()["agent_id"] == str(agent.id)
    assert whoami.json()["signature"]["verified"] is True

    unsigned = await api_client.get(
        "/api/v1/gateway/whoami",
        headers={"authorization": f"Bearer {minted.token}"},
    )
    assert unsigned.status_code == 401
    assert unsigned.json()["detail"]["code"] == "missing_signature"
