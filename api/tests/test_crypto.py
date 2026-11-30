"""Unit tests for ed25519 minting and the AES-256-GCM key envelope."""

from __future__ import annotations

import base64
import hashlib
import os
import uuid

import pytest
from app.core.crypto.ed25519 import (
    RAW_KEY_BYTES,
    b64url_decode,
    b64url_encode,
    key_fingerprint,
    mint_agent_keypair,
    public_jwk,
)
from app.core.crypto.envelope import (
    NONCE_BYTES,
    KeyWrapError,
    agent_key_aad,
    decode_kek,
    unwrap_private_key,
    wrap_private_key,
)
from pydantic import SecretStr


def test_minted_keypair_has_canonical_material() -> None:
    keypair = mint_agent_keypair()

    assert len(keypair.seed) == RAW_KEY_BYTES
    assert len(keypair.public_key) == RAW_KEY_BYTES
    assert keypair.key_id.startswith("ap_")
    assert len(keypair.key_fingerprint) == 64
    assert keypair.public_key_jwk["kty"] == "OKP"
    assert keypair.public_key_jwk["crv"] == "Ed25519"
    assert keypair.public_key_jwk["alg"] == "EdDSA"
    assert keypair.public_key_jwk["kid"] == keypair.key_id
    assert b64url_decode(keypair.public_key_jwk["x"]) == keypair.public_key


def test_fingerprint_is_sha256_and_rejects_wrong_length() -> None:
    public_key = os.urandom(32)
    assert key_fingerprint(public_key) == hashlib.sha256(public_key).hexdigest()

    with pytest.raises(ValueError, match="32 bytes"):
        key_fingerprint(os.urandom(31))


def test_public_jwk_rejects_wrong_length() -> None:
    with pytest.raises(ValueError, match="32 bytes"):
        public_jwk(os.urandom(16), "ap_test1234")


def test_base64url_roundtrip_is_unpadded() -> None:
    payload = os.urandom(48)
    encoded = b64url_encode(payload)
    assert "=" not in encoded
    assert b64url_decode(encoded) == payload


def test_wrap_unwrap_roundtrip() -> None:
    kek = os.urandom(32)
    seed = os.urandom(32)
    agent_id = uuid.uuid4()
    aad = agent_key_aad(agent_id, "ap_test1234")

    wrapped = wrap_private_key(seed, kek=kek, kek_id="kek-v1", aad=aad)

    assert len(wrapped.nonce) == NONCE_BYTES
    assert wrapped.ciphertext != seed
    assert wrapped.kek_id == "kek-v1"
    assert (
        unwrap_private_key(
            ciphertext=wrapped.ciphertext,
            nonce=wrapped.nonce,
            kek=kek,
            aad=aad,
        )
        == seed
    )


def test_every_wrap_uses_a_fresh_nonce() -> None:
    kek = os.urandom(32)
    seed = os.urandom(32)
    aad = agent_key_aad(uuid.uuid4(), "ap_test1234")

    nonces = {
        wrap_private_key(seed, kek=kek, kek_id="kek-v1", aad=aad).nonce for _ in range(64)
    }
    assert len(nonces) == 64


def test_tampered_ciphertext_fails_authentication() -> None:
    kek = os.urandom(32)
    aad = agent_key_aad(uuid.uuid4(), "ap_test1234")
    wrapped = wrap_private_key(os.urandom(32), kek=kek, kek_id="kek-v1", aad=aad)
    tampered = bytearray(wrapped.ciphertext)
    tampered[0] ^= 0x01

    with pytest.raises(KeyWrapError, match="failed authentication"):
        unwrap_private_key(
            ciphertext=bytes(tampered),
            nonce=wrapped.nonce,
            kek=kek,
            aad=aad,
        )


def test_wrong_aad_or_nonce_fails_authentication() -> None:
    kek = os.urandom(32)
    agent_id = uuid.uuid4()
    wrapped = wrap_private_key(
        os.urandom(32), kek=kek, kek_id="kek-v1", aad=agent_key_aad(agent_id, "ap_test1234")
    )

    with pytest.raises(KeyWrapError):
        unwrap_private_key(
            ciphertext=wrapped.ciphertext,
            nonce=wrapped.nonce,
            kek=kek,
            aad=agent_key_aad(agent_id, "ap_other1234"),
        )

    with pytest.raises(KeyWrapError, match="nonce"):
        unwrap_private_key(
            ciphertext=wrapped.ciphertext,
            nonce=b"short",
            kek=kek,
            aad=agent_key_aad(agent_id, "ap_test1234"),
        )


def test_decode_kek_validates_base64_and_length() -> None:
    kek = os.urandom(32)
    assert decode_kek(SecretStr(base64.b64encode(kek).decode())) == kek

    with pytest.raises(KeyWrapError, match="exactly 32 bytes"):
        decode_kek(SecretStr(base64.b64encode(os.urandom(16)).decode()))

    with pytest.raises(KeyWrapError, match="valid base64"):
        decode_kek(SecretStr("!!!!"))
