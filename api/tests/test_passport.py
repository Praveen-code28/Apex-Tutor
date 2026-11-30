"""Agent Passport JWT: signature, typ, audience, lifetime and claim shape."""

from __future__ import annotations

import uuid
from datetime import UTC, datetime, timedelta
from types import SimpleNamespace

import jwt
import pytest
from app.core.crypto.ed25519 import AgentKeypair, b64url_decode, b64url_encode, mint_agent_keypair
from app.core.security.passport import (
    PASSPORT_TYP,
    PassportError,
    mint_passport,
    verify_passport,
)


def _agent(keypair: AgentKeypair) -> SimpleNamespace:
    return SimpleNamespace(
        id=uuid.uuid4(),
        owner_id=uuid.uuid4(),
        key_id=keypair.key_id,
        key_fingerprint=keypair.key_fingerprint,
        passport_version="1.0",
        scopes=["treasury:debit", "tools:e2b:execute"],
        currency="USD",
        spend_limit_per_tx_minor=500,
        spend_limit_daily_minor=10_000,
        spend_limit_monthly_minor=100_000,
        requires_hitl=True,
    )


def test_mint_and_verify_roundtrip() -> None:
    keypair = mint_agent_keypair()
    agent = _agent(keypair)

    minted = mint_passport(agent, keypair.private_key)
    claims = verify_passport(
        minted.token,
        public_key=keypair.public_key,
        expected_key_id=keypair.key_id,
    )

    assert claims.sub == str(agent.id)
    assert claims.owner_id == str(agent.owner_id)
    assert claims.aud == "aegispass-gateway"
    assert claims.iss == "aegispass-api"
    assert claims.scopes == ["treasury:debit", "tools:e2b:execute"]
    assert claims.spend_limits.per_tx_minor == 500
    assert claims.requires_hitl is True
    assert claims.exp > claims.iat

    header = jwt.get_unverified_header(minted.token)
    assert header["typ"] == PASSPORT_TYP
    assert header["alg"] == "EdDSA"
    assert header["kid"] == keypair.key_id


def test_tampered_signature_is_rejected() -> None:
    keypair = mint_agent_keypair()
    minted = mint_passport(_agent(keypair), keypair.private_key)

    header, payload, signature = minted.token.split(".")
    raw = bytearray(b64url_decode(signature))
    raw[0] ^= 0x01
    tampered = ".".join((header, payload, b64url_encode(bytes(raw))))

    with pytest.raises(PassportError, match="agent passport") as excinfo:
        verify_passport(tampered, public_key=keypair.public_key)
    assert excinfo.value.code == "invalid_signature"


def test_wrong_public_key_is_rejected() -> None:
    keypair = mint_agent_keypair()
    other = mint_agent_keypair()
    minted = mint_passport(_agent(keypair), keypair.private_key)

    with pytest.raises(PassportError) as excinfo:
        verify_passport(minted.token, public_key=other.public_key)
    assert excinfo.value.code == "invalid_signature"


def test_expired_token_is_rejected() -> None:
    keypair = mint_agent_keypair()
    agent = _agent(keypair)
    issued = datetime.now(UTC) - timedelta(hours=2)
    minted = mint_passport(agent, keypair.private_key, now=issued, ttl_seconds=60)

    with pytest.raises(PassportError) as excinfo:
        verify_passport(minted.token, public_key=keypair.public_key)
    assert excinfo.value.code == "expired"


def test_wrong_typ_is_rejected() -> None:
    keypair = mint_agent_keypair()
    agent = _agent(keypair)
    minted = mint_passport(agent, keypair.private_key)

    forged = jwt.encode(
        minted.claims.model_dump(),
        keypair.private_key,
        algorithm="EdDSA",
        headers={"kid": keypair.key_id, "typ": "JWT"},
    )
    with pytest.raises(PassportError) as excinfo:
        verify_passport(forged, public_key=keypair.public_key)
    assert excinfo.value.code == "invalid_token_type"


def test_wrong_audience_is_rejected() -> None:
    keypair = mint_agent_keypair()
    minted = mint_passport(_agent(keypair), keypair.private_key)
    payload = minted.claims.model_dump()
    payload["aud"] = "some-other-service"

    forged = jwt.encode(
        payload,
        keypair.private_key,
        algorithm="EdDSA",
        headers={"kid": keypair.key_id, "typ": PASSPORT_TYP},
    )
    with pytest.raises(PassportError) as excinfo:
        verify_passport(forged, public_key=keypair.public_key)
    assert excinfo.value.code == "wrong_audience"


def test_invalid_claims_are_rejected() -> None:
    keypair = mint_agent_keypair()
    minted = mint_passport(_agent(keypair), keypair.private_key)
    payload = minted.claims.model_dump()
    payload["scopes"] = ["NOT A SCOPE"]

    forged = jwt.encode(
        payload,
        keypair.private_key,
        algorithm="EdDSA",
        headers={"kid": keypair.key_id, "typ": PASSPORT_TYP},
    )
    with pytest.raises(PassportError) as excinfo:
        verify_passport(forged, public_key=keypair.public_key)
    assert excinfo.value.code == "invalid_claims"


def test_key_id_binding_is_enforced() -> None:
    keypair = mint_agent_keypair()
    minted = mint_passport(_agent(keypair), keypair.private_key)

    with pytest.raises(PassportError) as excinfo:
        verify_passport(
            minted.token,
            public_key=keypair.public_key,
            expected_key_id="ap_different1234",
        )
    assert excinfo.value.code == "key_id_mismatch"
