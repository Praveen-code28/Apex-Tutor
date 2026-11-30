"""Append-only, hash-chained audit entries.

Every gateway decision and identity event is written through this helper. A
transaction-scoped advisory lock serialises appends so concurrent requests
cannot fork the chain. ``entry_hash`` covers the canonical payload plus the
previous hash, so rewriting any historical row breaks every subsequent link.
"""

from __future__ import annotations

import hashlib
import ipaddress
import json
import uuid
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import select, text
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.audit_log import AuditLog
from app.models.enums import ActorType, AuditOutcome

_AUDIT_CHAIN_LOCK = 948_372_615


def _canonical(payload: dict[str, Any]) -> bytes:
    return json.dumps(
        payload,
        sort_keys=True,
        separators=(",", ":"),
        default=str,
    ).encode("utf-8")


def _normalise_ip(value: str | None) -> str | None:
    if not value:
        return None
    try:
        return str(ipaddress.ip_address(value))
    except ValueError:
        return None


async def append_audit(
    session: AsyncSession,
    *,
    event_type: str,
    outcome: AuditOutcome,
    actor_type: ActorType = ActorType.SYSTEM,
    reason_code: str | None = None,
    agent_id: uuid.UUID | None = None,
    actor_user_id: uuid.UUID | None = None,
    passport_key_id: str | None = None,
    signature_verified: bool | None = None,
    trace_id: str | None = None,
    request_id: str | None = None,
    idempotency_key: str | None = None,
    http_method: str | None = None,
    path: str | None = None,
    route: str | None = None,
    status_code: int | None = None,
    latency_ms: int | None = None,
    source_ip: str | None = None,
    user_agent: str | None = None,
    policy_id: uuid.UUID | None = None,
    policy_version: int | None = None,
    tool_name: str | None = None,
    tool_provider: str | None = None,
    amount_minor: int | None = None,
    currency: str | None = None,
    balance_before_minor: int | None = None,
    balance_after_minor: int | None = None,
    ledger_entry_id: uuid.UUID | None = None,
    stripe_authorization_id: str | None = None,
    payment_status: str | None = None,
    request_payload: dict[str, Any] | None = None,
    response_summary: dict[str, Any] | None = None,
) -> AuditLog:
    """Append one chained entry. The caller owns the transaction boundary."""
    await session.execute(
        text("SELECT pg_advisory_xact_lock(:key)"), {"key": _AUDIT_CHAIN_LOCK}
    )

    previous_hash = await session.scalar(
        select(AuditLog.entry_hash).order_by(AuditLog.sequence.desc()).limit(1)
    )
    created_at = datetime.now(UTC).replace(microsecond=0)

    payload: dict[str, Any] = {
        "event_type": str(event_type),
        "outcome": str(outcome),
        "actor_type": str(actor_type),
        "reason_code": reason_code,
        "agent_id": str(agent_id) if agent_id else None,
        "actor_user_id": str(actor_user_id) if actor_user_id else None,
        "passport_key_id": passport_key_id,
        "signature_verified": signature_verified,
        "trace_id": trace_id,
        "request_id": request_id,
        "idempotency_key": idempotency_key,
        "http_method": http_method,
        "path": path,
        "route": route,
        "status_code": status_code,
        "latency_ms": latency_ms,
        "source_ip": _normalise_ip(source_ip),
        "user_agent": (user_agent or "")[:512] or None,
        "policy_id": str(policy_id) if policy_id else None,
        "policy_version": policy_version,
        "tool_name": tool_name,
        "tool_provider": tool_provider,
        "amount_minor": amount_minor,
        "currency": currency,
        "balance_before_minor": balance_before_minor,
        "balance_after_minor": balance_after_minor,
        "ledger_entry_id": str(ledger_entry_id) if ledger_entry_id else None,
        "stripe_authorization_id": stripe_authorization_id,
        "payment_status": payment_status,
        "request_payload": request_payload,
        "response_summary": response_summary,
        "prev_hash": previous_hash.hex() if previous_hash else None,
        "created_at": created_at.isoformat(),
    }
    entry_hash = hashlib.sha256(_canonical(payload)).digest()

    entry = AuditLog(
        event_type=str(event_type),
        outcome=outcome,
        actor_type=actor_type,
        reason_code=reason_code,
        agent_id=agent_id,
        actor_user_id=actor_user_id,
        passport_key_id=passport_key_id,
        signature_verified=signature_verified,
        trace_id=trace_id,
        request_id=request_id,
        idempotency_key=idempotency_key,
        http_method=http_method,
        path=path,
        route=route,
        status_code=status_code,
        latency_ms=latency_ms,
        source_ip=_normalise_ip(source_ip),
        user_agent=(user_agent or "")[:512] or None,
        policy_id=policy_id,
        policy_version=policy_version,
        tool_name=tool_name,
        tool_provider=tool_provider,
        amount_minor=amount_minor,
        currency=currency,
        balance_before_minor=balance_before_minor,
        balance_after_minor=balance_after_minor,
        ledger_entry_id=ledger_entry_id,
        stripe_authorization_id=stripe_authorization_id,
        payment_status=payment_status,
        request_payload=request_payload,
        response_summary=response_summary,
        prev_hash=previous_hash,
        entry_hash=entry_hash,
        created_at=created_at,
    )
    session.add(entry)
    await session.flush()
    return entry
