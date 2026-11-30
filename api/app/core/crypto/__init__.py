"""Cryptographic primitives for Agent Passports."""

from app.core.crypto.ed25519 import (
    RAW_KEY_BYTES,
    AgentKeypair,
    b64url_decode,
    b64url_encode,
    key_fingerprint,
    mint_agent_keypair,
    public_jwk,
    public_key_from_raw,
)
from app.core.crypto.envelope import (
    NONCE_BYTES,
    KeyWrapError,
    KeyWrapNotConfigured,
    WrappedKey,
    agent_key_aad,
    decode_kek,
    unwrap_private_key,
    wrap_private_key,
)

__all__ = [
    "NONCE_BYTES",
    "RAW_KEY_BYTES",
    "AgentKeypair",
    "KeyWrapError",
    "KeyWrapNotConfigured",
    "WrappedKey",
    "agent_key_aad",
    "b64url_decode",
    "b64url_encode",
    "decode_kek",
    "key_fingerprint",
    "mint_agent_keypair",
    "public_jwk",
    "public_key_from_raw",
    "unwrap_private_key",
    "wrap_private_key",
]
