"""AES-256-GCM envelope for Agent Passport private keys.

Design:
  * A fresh 96-bit nonce is generated with ``secrets.token_bytes`` for **every**
    wrap. Nonces are never derived from counters or reused; a wrap failure must
    be retried with a new nonce.
  * The AAD binds ciphertext to ``agent_id`` + ``key_id``, so a database attacker
    cannot swap ciphertext between rows even with the KEK.
  * ``private_key_kek_id`` records which KEK version produced the ciphertext,
    making rotation a re-wrap operation.

The KEK never lives in the database; it comes from ``AEGIS_AGENT_KEY_WRAP_KEY``
(a KMS/secret manager in production).
"""

from __future__ import annotations

import base64
import binascii
import secrets
import uuid
from dataclasses import dataclass

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from pydantic import SecretStr

KEK_BYTES = 32
NONCE_BYTES = 12


class KeyWrapNotConfigured(RuntimeError):
    """Raised when no KEK is provisioned; callers must fail closed."""


class KeyWrapError(RuntimeError):
    """Raised when a wrapped key cannot be authenticated or decoded."""


@dataclass(frozen=True, slots=True)
class WrappedKey:
    ciphertext: bytes
    nonce: bytes
    kek_id: str


def decode_kek(secret: SecretStr | None) -> bytes:
    if secret is None or not secret.get_secret_value():
        raise KeyWrapNotConfigured("AEGIS_AGENT_KEY_WRAP_KEY is not configured")
    try:
        kek = base64.b64decode(secret.get_secret_value(), validate=True)
    except (binascii.Error, ValueError) as exc:
        raise KeyWrapError("AEGIS_AGENT_KEY_WRAP_KEY is not valid base64") from exc
    if len(kek) != KEK_BYTES:
        raise KeyWrapError(f"AES-256-GCM KEK must be exactly {KEK_BYTES} bytes")
    return kek


def agent_key_aad(agent_id: uuid.UUID, key_id: str) -> bytes:
    """Additional authenticated data binding ciphertext to its row identity."""
    return f"aegispass:agent:{agent_id}:{key_id}".encode()


def wrap_private_key(
    seed: bytes,
    *,
    kek: bytes,
    kek_id: str,
    aad: bytes,
) -> WrappedKey:
    if len(kek) != KEK_BYTES:
        raise KeyWrapError(f"AES-256-GCM KEK must be exactly {KEK_BYTES} bytes")
    if len(seed) != 32:
        raise KeyWrapError("ed25519 seed must be 32 bytes")

    # Fresh nonce per wrap. Never reuse, never derive.
    nonce = secrets.token_bytes(NONCE_BYTES)
    ciphertext = AESGCM(kek).encrypt(nonce, seed, aad)
    return WrappedKey(ciphertext=ciphertext, nonce=nonce, kek_id=kek_id)


def unwrap_private_key(
    *,
    ciphertext: bytes,
    nonce: bytes,
    kek: bytes,
    aad: bytes,
) -> bytes:
    if len(nonce) != NONCE_BYTES:
        raise KeyWrapError(f"AES-GCM nonce must be {NONCE_BYTES} bytes")
    if len(kek) != KEK_BYTES:
        raise KeyWrapError(f"AES-256-GCM KEK must be exactly {KEK_BYTES} bytes")
    try:
        return AESGCM(kek).decrypt(nonce, ciphertext, aad)
    except InvalidTag as exc:
        raise KeyWrapError("agent key envelope failed authentication") from exc
