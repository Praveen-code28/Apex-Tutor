"""Audit log read contract. There is intentionally no write schema."""

from __future__ import annotations

import ipaddress
from typing import Any
from uuid import UUID

from pydantic import field_validator

from app.models.enums import ActorType, AuditOutcome
from app.schemas.common import APIModel, ORMReadModel, PageMeta, Timestamp


class AuditLogRead(ORMReadModel):
    id: UUID
    sequence: int
    event_type: str
    outcome: AuditOutcome
    reason_code: str | None
    actor_type: ActorType

    agent_id: UUID | None
    actor_user_id: UUID | None
    passport_key_id: str | None
    signature_verified: bool | None

    trace_id: str | None
    request_id: str | None
    idempotency_key: str | None

    http_method: str | None
    path: str | None
    route: str | None
    status_code: int | None
    latency_ms: int | None
    source_ip: str | None
    user_agent: str | None

    policy_id: UUID | None
    policy_version: int | None
    tool_name: str | None
    tool_provider: str | None

    amount_minor: int | None
    currency: str | None
    balance_before_minor: int | None
    balance_after_minor: int | None
    ledger_entry_id: UUID | None
    stripe_authorization_id: str | None
    payment_status: str | None

    request_payload: dict[str, Any] | None
    response_summary: dict[str, Any] | None

    prev_hash: str | None
    entry_hash: str
    created_at: Timestamp

    @field_validator("source_ip", mode="before")
    @classmethod
    def _stringify_ip(cls, value: object) -> object:
        """Render the ``inet`` column as the dotted-quad string it stores.

        The driver hands back an ``ipaddress`` object, and strict mode
        deliberately refuses to coerce it on its own.
        """
        if value is None or isinstance(value, str):
            return value
        if isinstance(value, (ipaddress.IPv4Address, ipaddress.IPv6Address)):
            return str(value)
        return value

    @field_validator("prev_hash", "entry_hash", mode="before")
    @classmethod
    def _hexlify_hash(cls, value: object) -> object:
        """Render the 32-byte hash columns as lowercase hex.

        The chain is written with ``bytes`` and read back as hex, so the
        wire format is the same representation the writer used.
        """
        if isinstance(value, (bytes, bytearray, memoryview)):
            return bytes(value).hex()
        return value


class AuditLogListResponse(APIModel):
    """A page of append-only audit entries, newest first."""

    items: list[AuditLogRead]
    page: PageMeta
