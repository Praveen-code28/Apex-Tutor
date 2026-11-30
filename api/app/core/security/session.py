"""Human sessions: signed, HttpOnly cookie + revocable Redis record.

The cookie is a short HS256 JWT carrying only ``sub`` (user id) and ``sid``.
The authoritative session record lives in Redis, so logout is an immediate
``DEL`` rather than waiting for the token to expire. A stolen cookie can be
revoked server-side without rotating the application secret.
"""

from __future__ import annotations

import secrets
import uuid
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta

import jwt
from redis.asyncio import Redis

from app.core.config import settings

SESSION_KEY_PREFIX = "aegis:sess:"
_SESSION_ALGORITHM = "HS256"
_REQUIRED_CLAIMS = ("iss", "aud", "sub", "sid", "iat", "exp", "jti")


class SessionError(Exception):
    def __init__(self, code: str) -> None:
        super().__init__("invalid session")
        self.code = code


@dataclass(frozen=True, slots=True)
class SessionState:
    sid: str
    user_id: uuid.UUID
    expires_at: datetime


def _now() -> datetime:
    return datetime.now(UTC).replace(microsecond=0)


def _secret() -> str:
    return settings.secret_key.get_secret_value()


def _redis_key(sid: str) -> str:
    return f"{SESSION_KEY_PREFIX}{sid}"


async def create_session(
    redis: Redis,
    user_id: uuid.UUID,
    *,
    ttl_seconds: int | None = None,
) -> tuple[str, SessionState]:
    """Create a session record and return ``(cookie_value, state)``."""
    ttl = ttl_seconds if ttl_seconds is not None else settings.session_ttl_seconds
    issued_at = _now()
    expires_at = issued_at + timedelta(seconds=ttl)
    sid = secrets.token_urlsafe(24)
    payload = {
        "iss": settings.session_issuer,
        "aud": settings.session_audience,
        "sub": str(user_id),
        "sid": sid,
        "iat": int(issued_at.timestamp()),
        "exp": int(expires_at.timestamp()),
        "jti": secrets.token_urlsafe(16),
    }
    token = jwt.encode(payload, _secret(), algorithm=_SESSION_ALGORITHM, headers={"typ": "JWT"})
    await redis.set(_redis_key(sid), str(user_id), ex=ttl)
    return token, SessionState(sid=sid, user_id=user_id, expires_at=expires_at)


async def load_session(redis: Redis, token: str) -> SessionState | None:
    """Verify the cookie and confirm the server-side session still exists."""
    if not token or len(token) > 4096:
        return None
    try:
        payload = jwt.decode(
            token,
            _secret(),
            algorithms=[_SESSION_ALGORITHM],
            audience=settings.session_audience,
            issuer=settings.session_issuer,
            options={"require": list(_REQUIRED_CLAIMS)},
        )
    except jwt.PyJWTError:
        return None

    sid = payload.get("sid")
    subject = payload.get("sub")
    if not isinstance(sid, str) or not isinstance(subject, str):
        return None
    try:
        user_id = uuid.UUID(subject)
        expires_at = datetime.fromtimestamp(int(payload["exp"]), tz=UTC)
    except (ValueError, KeyError, TypeError, OverflowError):
        return None

    try:
        stored = await redis.get(_redis_key(sid))
    except Exception:
        return None
    if not isinstance(stored, str) or stored != str(user_id):
        return None
    return SessionState(sid=sid, user_id=user_id, expires_at=expires_at)


async def revoke_session(redis: Redis, sid: str) -> None:
    await redis.delete(_redis_key(sid))
