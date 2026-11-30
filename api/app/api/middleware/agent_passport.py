"""Agent authentication dependency: passport JWT **and** RFC 9421 signature.

Both checks are mandatory. The JWT identifies the agent; the request signature
proves possession of the ed25519 private key and binds the identity to this
method/path/query/body. A stolen passport token alone cannot call the gateway.
"""

from __future__ import annotations

import logging
import re
import time
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Annotated

import jwt
from fastapi import Depends, HTTPException, Request, status
from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RedisDep, SessionDep
from app.core.config import settings
from app.core.security.audit import append_audit
from app.core.security.http_signature import (
    SignatureError,
    VerifiedSignature,
    verify_request_signature,
)
from app.core.security.passport import PassportError, verify_passport
from app.db.session import session_scope
from app.models.agent import Agent
from app.models.enums import ActorType, AgentStatus, AuditEventType, AuditOutcome
from app.schemas.passport import PassportClaims

logger = logging.getLogger("aegispass.passport")

MAX_BODY_BYTES = 1_048_576
MAX_BEARER_LENGTH = 8192
_KID_RE = re.compile(r"^[A-Za-z0-9._-]{8,64}$")


@dataclass(frozen=True, slots=True)
class VerifiedAgent:
    agent: Agent
    claims: PassportClaims
    signature: VerifiedSignature
    token: str


def _auth_error(code: str, message: str = "agent authentication failed") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": code, "message": message},
        headers={"WWW-Authenticate": "AgentPassport"},
    )


def _forbidden(code: str, message: str) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_403_FORBIDDEN,
        detail={"code": code, "message": message},
    )


def _bearer_token(request: Request) -> str:
    values = request.headers.getlist("authorization")
    if len(values) != 1:
        raise _auth_error("missing_authorization")
    scheme, separator, token = values[0].partition(" ")
    if not separator or scheme.lower() != "bearer" or not token:
        raise _auth_error("malformed_authorization")
    token = token.strip()
    if not token or len(token) > MAX_BEARER_LENGTH or " " in token:
        raise _auth_error("malformed_authorization")
    return token


def _key_id_from_token(token: str) -> str:
    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise _auth_error("malformed_passport") from exc
    key_id = header.get("kid")
    if not isinstance(key_id, str) or not _KID_RE.fullmatch(key_id):
        raise _auth_error("malformed_passport")
    return key_id


def _check_agent_state(agent: Agent) -> None:
    if agent.status is not AgentStatus.ACTIVE or agent.revoked_at is not None:
        raise _forbidden("agent_not_active", "this agent is not permitted to act")
    if agent.key_expires_at is not None:
        expires = agent.key_expires_at
        if expires.tzinfo is None:
            expires = expires.replace(tzinfo=UTC)
        if expires <= datetime.now(UTC):
            raise _forbidden("passport_expired", "the agent passport key has expired")


def _trace_id(request: Request) -> str | None:
    traceparent = request.headers.get("traceparent", "")
    parts = traceparent.split("-")
    if len(parts) >= 4 and len(parts[1]) == 32 and all(c in "0123456789abcdef" for c in parts[1]):
        return parts[1]
    return None


async def _audit_failure(agent: Agent, request: Request, code: str) -> None:
    """Persist a denial outside the request transaction so it survives the 4xx."""
    try:
        async with session_scope() as audit_session:
            # Never let a contended audit chain turn a 401 into a hung request.
            await audit_session.execute(text("SET LOCAL lock_timeout = '750ms'"))
            await audit_session.execute(text("SET LOCAL statement_timeout = '2000ms'"))
            await append_audit(
                audit_session,
                event_type=AuditEventType.PASSPORT_VERIFICATION_FAILED.value,
                outcome=AuditOutcome.DENY,
                actor_type=ActorType.AGENT,
                reason_code=code,
                agent_id=agent.id,
                passport_key_id=agent.key_id,
                signature_verified=False,
                trace_id=_trace_id(request),
                request_id=getattr(request.state, "request_id", None),
                http_method=request.method,
                path=request.url.path,
                source_ip=request.client.host if request.client else None,
                user_agent=request.headers.get("user-agent"),
            )
    except Exception:
        logger.warning("failed to persist passport denial audit", exc_info=True)


async def _load_agent(session: AsyncSession, key_id: str) -> Agent | None:
    agent: Agent | None = await session.scalar(select(Agent).where(Agent.key_id == key_id))
    return agent


async def require_agent_passport(
    request: Request,
    session: SessionDep,
    redis: RedisDep,
) -> VerifiedAgent:
    token = _bearer_token(request)
    key_id = _key_id_from_token(token)

    agent = await _load_agent(session, key_id)
    if agent is None:
        raise _auth_error("unknown_key_id")

    try:
        claims = verify_passport(
            token,
            public_key=agent.public_key,
            expected_key_id=agent.key_id,
        )
    except PassportError as exc:
        await _audit_failure(agent, request, exc.code)
        raise _auth_error(exc.code) from exc

    if claims.sub != str(agent.id) or claims.owner_id != str(agent.owner_id):
        await _audit_failure(agent, request, "subject_mismatch")
        raise _auth_error("subject_mismatch")
    if claims.key_fingerprint != agent.key_fingerprint:
        await _audit_failure(agent, request, "fingerprint_mismatch")
        raise _auth_error("fingerprint_mismatch")

    try:
        _check_agent_state(agent)
    except HTTPException as exc:
        detail: dict[str, object] = exc.detail if isinstance(exc.detail, dict) else {}
        await _audit_failure(agent, request, str(detail.get("code", "agent_not_active")))
        raise

    content_length = request.headers.get("content-length")
    if content_length:
        try:
            declared = int(content_length)
        except ValueError as exc:
            raise _auth_error("malformed_content_length") from exc
        if declared < 0 or declared > MAX_BODY_BYTES:
            raise HTTPException(
                status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
                detail={"code": "body_too_large", "message": "request body exceeds 1 MiB"},
            )

    body = await request.body()
    if len(body) > MAX_BODY_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail={"code": "body_too_large", "message": "request body exceeds 1 MiB"},
        )

    try:
        signature = await verify_request_signature(
            request,
            body=body,
            public_key=agent.public_key,
            expected_key_id=agent.key_id,
            redis=redis,
            max_age_seconds=settings.http_signature_max_age_seconds,
            clock_skew_seconds=settings.passport_clock_skew_seconds,
        )
    except SignatureError as exc:
        await _audit_failure(agent, request, exc.code)
        raise _auth_error(exc.code) from exc

    request.state.agent = agent
    request.state.passport_claims = claims
    request.state.agent_signature = signature
    return VerifiedAgent(agent=agent, claims=claims, signature=signature, token=token)


AgentPassport = Annotated[VerifiedAgent, Depends(require_agent_passport)]


async def record_intercept(
    session: AsyncSession,
    verified: VerifiedAgent,
    request: Request,
    *,
    outcome: AuditOutcome = AuditOutcome.ALLOW,
    status_code: int = 200,
    reason_code: str | None = None,
    request_payload: dict[str, object] | None = None,
    response_summary: dict[str, object] | None = None,
) -> None:
    started = getattr(request.state, "started_at", None)
    latency_ms = int((time.perf_counter() - started) * 1000) if started else None
    route = request.scope.get("route")
    await append_audit(
        session,
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=outcome,
        actor_type=ActorType.AGENT,
        reason_code=reason_code,
        agent_id=verified.agent.id,
        passport_key_id=verified.agent.key_id,
        signature_verified=outcome is AuditOutcome.ALLOW,
        trace_id=_trace_id(request),
        request_id=getattr(request.state, "request_id", None),
        http_method=request.method,
        path=request.url.path,
        route=getattr(route, "path", None),
        status_code=status_code,
        latency_ms=latency_ms,
        source_ip=request.client.host if request.client else None,
        user_agent=request.headers.get("user-agent"),
        request_payload=request_payload,
        response_summary=response_summary,
    )
