"""Short-lived WebAuthn challenge tickets stored in Redis.

The browser receives an opaque ticket, never the challenge itself. The ticket
is single-use (``GETDEL``) and expires with the configured TTL, so a captured
registration or login response cannot be replayed.
"""

from __future__ import annotations

import json
import re
import secrets
import uuid
from dataclasses import dataclass
from typing import Any, Literal

from redis.asyncio import Redis

from app.core.crypto.ed25519 import b64url_decode, b64url_encode

ChallengeKind = Literal["registration", "authentication"]
REGISTRATION: ChallengeKind = "registration"
AUTHENTICATION: ChallengeKind = "authentication"

_TICKET_RE = re.compile(r"^[A-Za-z0-9_-]{20,128}$")
_KEY_PREFIX = "aegis:webauthn"
MAX_TICKET_PAYLOAD = 4096


class ChallengeError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__("invalid or expired challenge")
        self.code = code


@dataclass(frozen=True, slots=True)
class ChallengeTicket:
    challenge: bytes
    user_id: uuid.UUID | None = None
    email: str | None = None
    display_name: str | None = None
    user_handle: bytes | None = None


def _key(kind: ChallengeKind, token: str) -> str:
    return f"{_KEY_PREFIX}:{kind}:{token}"


async def issue_challenge(
    redis: Redis,
    kind: ChallengeKind,
    *,
    challenge: bytes,
    ttl_seconds: int,
    user_id: uuid.UUID | None = None,
    email: str | None = None,
    display_name: str | None = None,
    user_handle: bytes | None = None,
) -> str:
    token = secrets.token_urlsafe(32)
    payload: dict[str, Any] = {"challenge": b64url_encode(challenge)}
    if user_id is not None:
        payload["user_id"] = str(user_id)
    if email is not None:
        payload["email"] = email
    if display_name is not None:
        payload["display_name"] = display_name
    if user_handle is not None:
        payload["user_handle"] = b64url_encode(user_handle)

    encoded = json.dumps(payload, separators=(",", ":"))
    if len(encoded) > MAX_TICKET_PAYLOAD:
        raise ChallengeError("payload_too_large")
    await redis.set(_key(kind, token), encoded, ex=max(30, ttl_seconds))
    return token


async def consume_challenge(
    redis: Redis,
    kind: ChallengeKind,
    token: str,
) -> ChallengeTicket:
    """Atomically read and delete a ticket. Raises on expiry or malformed data."""
    if not token or not _TICKET_RE.fullmatch(token):
        raise ChallengeError("malformed_ticket")

    try:
        raw = await redis.getdel(_key(kind, token))
    except Exception as exc:
        raise ChallengeError("challenge_store_unavailable") from exc
    if raw is None:
        raise ChallengeError("challenge_expired")
    if isinstance(raw, bytes):
        raw = raw.decode("utf-8")
    if not isinstance(raw, str) or len(raw) > MAX_TICKET_PAYLOAD:
        raise ChallengeError("malformed_ticket")

    try:
        payload = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ChallengeError("malformed_ticket") from exc
    if not isinstance(payload, dict):
        raise ChallengeError("malformed_ticket")

    try:
        challenge = b64url_decode(payload["challenge"])
    except (KeyError, ValueError, TypeError) as exc:
        raise ChallengeError("malformed_ticket") from exc

    user_id: uuid.UUID | None = None
    if payload.get("user_id") is not None:
        try:
            user_id = uuid.UUID(str(payload["user_id"]))
        except ValueError as exc:
            raise ChallengeError("malformed_ticket") from exc

    user_handle: bytes | None = None
    if payload.get("user_handle") is not None:
        try:
            user_handle = b64url_decode(str(payload["user_handle"]))
        except ValueError as exc:
            raise ChallengeError("malformed_ticket") from exc

    email = payload.get("email")
    display_name = payload.get("display_name")
    return ChallengeTicket(
        challenge=challenge,
        user_id=user_id,
        email=email if isinstance(email, str) else None,
        display_name=display_name if isinstance(display_name, str) else None,
        user_handle=user_handle,
    )
