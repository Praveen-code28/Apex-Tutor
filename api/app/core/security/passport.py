"""Mint and verify ``agent-passport+jwt`` tokens (EdDSA / ed25519).

The JWT is a short-lived bearer identity document. It is *not* proof that the
caller holds the private key: that is the job of the RFC 9421 request signature
in :mod:`app.core.security.http_signature`. Verifying both binds the identity
document to the exact request being made.
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any

import jwt
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PrivateKey
from pydantic import ValidationError

from app.core.config import settings
from app.core.crypto.ed25519 import public_key_from_raw
from app.schemas.passport import PassportClaims

PASSPORT_TYP = "agent-passport+jwt"
PASSPORT_ALGORITHM = "EdDSA"
MAX_TOKEN_LENGTH = 8192

_REQUIRED_CLAIMS = ("iss", "sub", "aud", "iat", "nbf", "exp", "jti")


class PassportError(Exception):
    """Verification failed. ``code`` is safe to log and to return to clients."""

    def __init__(self, code: str, message: str = "agent passport verification failed") -> None:
        super().__init__(message)
        self.code = code


@dataclass(frozen=True, slots=True)
class MintedPassport:
    token: str
    claims: PassportClaims
    issued_at: datetime
    expires_at: datetime


def _utcnow() -> datetime:
    return datetime.now(UTC)


def mint_passport(
    agent: Any,
    private_key: Ed25519PrivateKey,
    *,
    now: datetime | None = None,
    ttl_seconds: int | None = None,
) -> MintedPassport:
    """Sign a passport for ``agent`` with its unwrapped ed25519 key.

    ``agent`` is intentionally duck-typed so this module stays free of ORM
    imports; it only needs the claim-bearing attributes.
    """
    issued_at = (now or _utcnow()).astimezone(UTC).replace(microsecond=0)
    ttl = ttl_seconds if ttl_seconds is not None else settings.passport_ttl_seconds
    expires_at = issued_at + timedelta(seconds=ttl)

    payload: dict[str, Any] = {
        "iss": settings.passport_issuer,
        "sub": str(agent.id),
        "aud": settings.passport_audience,
        "iat": int(issued_at.timestamp()),
        "nbf": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": secrets.token_urlsafe(24),
        "owner_id": str(agent.owner_id),
        "key_id": agent.key_id,
        "key_fingerprint": agent.key_fingerprint,
        "passport_version": agent.passport_version,
        "scopes": list(agent.scopes),
        "currency": agent.currency,
        "spend_limits": {
            "per_tx_minor": agent.spend_limit_per_tx_minor,
            "daily_minor": agent.spend_limit_daily_minor,
            "monthly_minor": agent.spend_limit_monthly_minor,
        },
        "requires_hitl": agent.requires_hitl,
    }

    token = jwt.encode(
        payload,
        private_key,
        algorithm=PASSPORT_ALGORITHM,
        headers={"kid": agent.key_id, "typ": PASSPORT_TYP},
    )
    claims = PassportClaims.model_validate(payload)
    return MintedPassport(
        token=token,
        claims=claims,
        issued_at=issued_at,
        expires_at=expires_at,
    )


def verify_passport(
    token: str,
    *,
    public_key: bytes,
    expected_key_id: str | None = None,
    now: datetime | None = None,
) -> PassportClaims:
    """Verify signature, issuer, audience, lifetime and claim shape.

    Any failure raises :class:`PassportError`; there is no partially-valid
    result. The caller must additionally check the agent's status in the
    database (revocation is not encoded in an already-issued token).
    """
    if not isinstance(token, str) or not token:
        raise PassportError("malformed_token")
    if len(token) > MAX_TOKEN_LENGTH:
        raise PassportError("malformed_token")

    try:
        header = jwt.get_unverified_header(token)
    except jwt.PyJWTError as exc:
        raise PassportError("malformed_token") from exc

    if header.get("alg") != PASSPORT_ALGORITHM:
        raise PassportError("unsupported_algorithm")
    if header.get("typ") != PASSPORT_TYP:
        raise PassportError("invalid_token_type")
    key_id = header.get("kid")
    if not isinstance(key_id, str) or not key_id:
        raise PassportError("missing_key_id")
    if expected_key_id is not None and not secrets.compare_digest(key_id, expected_key_id):
        raise PassportError("key_id_mismatch")

    try:
        payload = jwt.decode(
            token,
            key=public_key_from_raw(public_key),
            algorithms=[PASSPORT_ALGORITHM],
            audience=settings.passport_audience,
            issuer=settings.passport_issuer,
            leeway=settings.passport_clock_skew_seconds,
            options={
                "require": list(_REQUIRED_CLAIMS),
                "verify_signature": True,
                "verify_exp": True,
                "verify_nbf": True,
                "verify_iat": True,
                "verify_aud": True,
                "verify_iss": True,
            },
        )
    except jwt.ExpiredSignatureError as exc:
        raise PassportError("expired") from exc
    except jwt.InvalidAudienceError as exc:
        raise PassportError("wrong_audience") from exc
    except jwt.InvalidIssuerError as exc:
        raise PassportError("wrong_issuer") from exc
    except jwt.PyJWTError as exc:
        raise PassportError("invalid_signature") from exc

    try:
        claims = PassportClaims.model_validate(payload)
    except ValidationError as exc:
        raise PassportError("invalid_claims") from exc

    if claims.key_id != key_id:
        raise PassportError("key_id_mismatch")

    moment = (now or _utcnow()).astimezone(UTC)
    skew = settings.passport_clock_skew_seconds
    if claims.iat > moment.timestamp() + skew:
        raise PassportError("issued_in_future")
    if claims.nbf > moment.timestamp() + skew:
        raise PassportError("not_yet_valid")
    if claims.exp <= moment.timestamp() - skew:
        raise PassportError("expired")

    try:
        uuid.UUID(claims.sub)
        uuid.UUID(claims.owner_id)
    except ValueError as exc:
        raise PassportError("invalid_claims") from exc

    return claims
