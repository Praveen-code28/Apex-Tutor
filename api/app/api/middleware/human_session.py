"""Human (owner) authentication dependency and cookie helpers.

Sessions are HttpOnly + SameSite=Lax cookies. Mutating browser requests must
also carry a trusted ``Origin``: SameSite is a useful backstop, but explicit
origin validation is what stops login-CSRF and cross-site form posts.
"""

from __future__ import annotations

from typing import Annotated

from fastapi import Depends, HTTPException, Request, Response, status
from redis.asyncio import Redis
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import RedisDep, SessionDep
from app.core.config import settings
from app.core.security.session import SessionState, load_session
from app.models.enums import UserStatus
from app.models.user import User

_SAFE_METHODS = frozenset({"GET", "HEAD", "OPTIONS"})


def set_session_cookie(response: Response, token: str) -> None:
    response.set_cookie(
        key=settings.session_cookie_name,
        value=token,
        max_age=settings.session_ttl_seconds,
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
        path="/",
    )


def clear_session_cookie(response: Response) -> None:
    response.delete_cookie(
        key=settings.session_cookie_name,
        path="/",
        httponly=True,
        secure=settings.session_cookie_secure,
        samesite="lax",
    )


async def _resolve_session(
    request: Request,
    session: AsyncSession,
    redis: Redis,
) -> tuple[User, SessionState] | None:
    token = request.cookies.get(settings.session_cookie_name)
    if not token:
        return None
    state = await load_session(redis, token)
    if state is None:
        return None
    user = await session.get(User, state.user_id)
    if user is None or user.status is not UserStatus.ACTIVE:
        return None
    request.state.user = user
    request.state.session = state
    return user, state


def _unauthorised() -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "not_authenticated", "message": "a valid owner session is required"},
        headers={"WWW-Authenticate": "Session"},
    )


async def get_current_user(
    request: Request,
    session: SessionDep,
    redis: RedisDep,
) -> User:
    resolved = await _resolve_session(request, session, redis)
    if resolved is None:
        raise _unauthorised()
    return resolved[0]


async def get_optional_user(
    request: Request,
    session: SessionDep,
    redis: RedisDep,
) -> User | None:
    resolved = await _resolve_session(request, session, redis)
    return resolved[0] if resolved is not None else None


CurrentUser = Annotated[User, Depends(get_current_user)]
OptionalUser = Annotated[User | None, Depends(get_optional_user)]


async def require_trusted_origin(request: Request) -> None:
    """Reject unsafe requests that did not originate from an allowed origin.

    A missing ``Origin`` is tolerated only for requests without a session
    cookie (first-party CLI/agent clients hitting the public auth endpoints).
    Once a cookie is present, the browser must prove the request is same-site.
    """
    if request.method.upper() in _SAFE_METHODS:
        return

    origin = request.headers.get("origin")
    has_session = settings.session_cookie_name in request.cookies
    if origin is None:
        if not has_session:
            return
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "origin_required", "message": "Origin header is required"},
        )
    if origin not in settings.cors_origins:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"code": "origin_rejected", "message": "untrusted request origin"},
        )


TrustedOrigin = Annotated[None, Depends(require_trusted_origin)]
