"""Agent Passport claims and issuance contracts.

``PassportClaims`` is validated with the same strict settings as every other
schema: the JWT payload is attacker-adjacent input and must never be coerced.
"""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, StringConstraints

from app.schemas.common import (
    APIModel,
    CurrencyCode,
    KeyId,
    NonNegativeInt,
    PositiveInt,
    ScopeName,
    Timestamp,
)

HexDigest = Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
SubjectId = Annotated[
    str,
    StringConstraints(pattern=r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"),
]
TokenId = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{16,64}$")]


class SpendLimits(APIModel):
    """Treasury ceilings carried in the passport, in integer minor units."""

    per_tx_minor: NonNegativeInt
    daily_minor: NonNegativeInt
    monthly_minor: NonNegativeInt


class PassportClaims(APIModel):
    """Decoded, verified claims of an ``agent-passport+jwt``.

    ``sub`` is the agent UUID and ``key_id`` is the ed25519 key that signed the
    token. ``cnf``-style proof of possession is provided separately by the
    RFC 9421 request signature, not by this bearer token.
    """

    iss: str
    sub: SubjectId
    aud: str
    iat: int
    nbf: int
    exp: int
    jti: TokenId

    owner_id: SubjectId
    key_id: KeyId
    key_fingerprint: HexDigest
    passport_version: str
    scopes: list[ScopeName]
    currency: CurrencyCode
    spend_limits: SpendLimits
    requires_hitl: bool


class PassportIssueResponse(APIModel):
    token: str = Field(min_length=64, max_length=8192)
    token_type: Literal["agent-passport+jwt"] = "agent-passport+jwt"  # noqa: S105
    key_id: KeyId
    issued_at: Timestamp
    expires_at: Timestamp
    expires_in: PositiveInt
    claims: PassportClaims
