"""ed25519 key minting, JWK encoding and fingerprints.

An Agent Passport is an ed25519 keypair. The 32-byte raw public key is the
canonical identity; the JWK is a derived, standards-compliant representation
(RFC 8037) for verifiers that speak JOSE.

Seed material is kept in a ``bytearray`` so the caller can overwrite it as soon
as the AES-GCM envelope has been produced.
"""

from __future__ import annotations

import base64
import hashlib
import secrets
from dataclasses import dataclass, field

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric.ed25519 import (
    Ed25519PrivateKey,
    Ed25519PublicKey,
)

RAW_KEY_BYTES = 32
KEY_ID_PREFIX = "ap_"
KEY_ALGORITHM = "Ed25519"
JWK_ALG = "EdDSA"


def b64url_encode(data: bytes) -> str:
    """Unpadded base64url, as required by JOSE (RFC 7515 §2)."""
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode("ascii")


def b64url_decode(value: str) -> bytes:
    padding = "=" * (-len(value) % 4)
    try:
        return base64.urlsafe_b64decode(value + padding)
    except (ValueError, TypeError) as exc:  # binascii.Error subclasses ValueError
        raise ValueError("invalid base64url value") from exc


def key_fingerprint(public_key: bytes) -> str:
    """SHA-256 hex digest of the raw public key (64 chars, DB-unique)."""
    if len(public_key) != RAW_KEY_BYTES:
        raise ValueError(f"ed25519 public key must be {RAW_KEY_BYTES} bytes")
    return hashlib.sha256(public_key).hexdigest()


def public_jwk(public_key: bytes, key_id: str) -> dict[str, str]:
    """Canonical OKP JWK for signature verification (RFC 8037)."""
    if len(public_key) != RAW_KEY_BYTES:
        raise ValueError(f"ed25519 public key must be {RAW_KEY_BYTES} bytes")
    return {
        "kty": "OKP",
        "crv": KEY_ALGORITHM,
        "x": b64url_encode(public_key),
        "use": "sig",
        "alg": JWK_ALG,
        "kid": key_id,
    }


def public_key_from_raw(public_key: bytes) -> Ed25519PublicKey:
    if len(public_key) != RAW_KEY_BYTES:
        raise ValueError(f"ed25519 public key must be {RAW_KEY_BYTES} bytes")
    return Ed25519PublicKey.from_public_bytes(public_key)


def private_key_from_seed(seed: bytes) -> Ed25519PrivateKey:
    if len(seed) != RAW_KEY_BYTES:
        raise ValueError(f"ed25519 seed must be {RAW_KEY_BYTES} bytes")
    return Ed25519PrivateKey.from_private_bytes(seed)


@dataclass(slots=True)
class AgentKeypair:
    """Freshly minted key material. Call :meth:`zeroize` after wrapping."""

    private_key: Ed25519PrivateKey = field(repr=False)
    seed: bytearray = field(repr=False)
    public_key: bytes
    public_key_jwk: dict[str, str]
    key_id: str
    key_fingerprint: str

    def zeroize(self) -> None:
        for index in range(len(self.seed)):
            self.seed[index] = 0

    def __repr__(self) -> str:
        return f"AgentKeypair(key_id={self.key_id!r}, fingerprint={self.key_fingerprint!r})"


def mint_agent_keypair() -> AgentKeypair:
    """Generate a fresh ed25519 keypair with an OS CSPRNG.

    ``Ed25519PrivateKey.generate()`` draws 32 bytes from ``os.urandom``.
    """
    private_key = Ed25519PrivateKey.generate()
    seed = bytearray(
        private_key.private_bytes(
            encoding=serialization.Encoding.Raw,
            format=serialization.PrivateFormat.Raw,
            encryption_algorithm=serialization.NoEncryption(),
        )
    )
    if len(seed) != RAW_KEY_BYTES:
        raise RuntimeError("unexpected ed25519 seed length")

    public_key = private_key.public_key().public_bytes(
        encoding=serialization.Encoding.Raw,
        format=serialization.PublicFormat.Raw,
    )
    if len(public_key) != RAW_KEY_BYTES:
        raise RuntimeError("unexpected ed25519 public key length")

    # token_urlsafe is base64url, so the kid matches the API's KeyId pattern.
    key_id = f"{KEY_ID_PREFIX}{secrets.token_urlsafe(18)}"

    return AgentKeypair(
        private_key=private_key,
        seed=seed,
        public_key=public_key,
        public_key_jwk=public_jwk(public_key, key_id),
        key_id=key_id,
        key_fingerprint=key_fingerprint(public_key),
    )
