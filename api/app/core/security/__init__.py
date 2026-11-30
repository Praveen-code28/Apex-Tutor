"""Security primitives: Agent Passport JWTs, RFC 9421 signatures, sessions.

This package is deliberately free of FastAPI and SQLAlchemy imports so the
cryptographic core can be unit-tested in isolation.
"""

from app.core.security.http_signature import (
    SignatureError,
    VerifiedSignature,
    sign_request,
    verify_request_signature,
)
from app.core.security.passport import (
    PASSPORT_TYP,
    MintedPassport,
    PassportError,
    mint_passport,
    verify_passport,
)
from app.core.security.session import (
    SessionState,
    create_session,
    load_session,
    revoke_session,
)
from app.schemas.passport import PassportClaims

__all__ = [
    "PASSPORT_TYP",
    "MintedPassport",
    "PassportClaims",
    "PassportError",
    "SessionState",
    "SignatureError",
    "VerifiedSignature",
    "create_session",
    "load_session",
    "mint_passport",
    "revoke_session",
    "sign_request",
    "verify_passport",
    "verify_request_signature",
]
