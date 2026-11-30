"""Gateway contracts: what a verified agent is allowed to see about itself."""

from __future__ import annotations

from uuid import UUID

from pydantic import Field

from app.schemas.common import APIModel, CurrencyCode, KeyId, ScopeName
from app.schemas.passport import SpendLimits


class SignatureInfo(APIModel):
    """Proof-of-possession metadata for the current request."""

    verified: bool
    label: str
    key_id: KeyId
    created: int
    expires: int | None
    nonce: str
    components: list[str]


class WhoAmI(APIModel):
    agent_id: UUID
    owner_id: UUID
    name: str
    key_id: KeyId
    key_fingerprint: str
    passport_version: str
    scopes: list[ScopeName]
    currency: CurrencyCode
    spend_limits: SpendLimits
    requires_hitl: bool

    passport_jti: str
    passport_issued_at: int
    passport_expires_at: int
    signature: SignatureInfo
    request_id: str


class EchoRequest(APIModel):
    message: str = Field(min_length=1, max_length=4000)
    metadata: dict[str, str] = Field(default_factory=dict, max_length=32)


class EchoResponse(APIModel):
    echo: str
    agent_id: UUID
    request_id: str
    content_digest_verified: bool
