"""Human authentication: passkey registration, login, session, logout."""

from __future__ import annotations

import json
import logging
import os
from datetime import UTC, datetime
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from webauthn import (
    generate_authentication_options,
    generate_registration_options,
    options_to_json,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import base64url_to_bytes
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    AuthenticatorTransport,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.api.deps import RedisDep, SessionDep
from app.api.middleware.human_session import (
    CurrentUser,
    OptionalUser,
    TrustedOrigin,
    clear_session_cookie,
    set_session_cookie,
)
from app.api.request_meta import request_audit_fields
from app.core.config import settings
from app.core.security.audit import append_audit
from app.core.security.session import create_session, revoke_session
from app.core.security.webauthn import (
    AUTHENTICATION,
    REGISTRATION,
    ChallengeError,
    consume_challenge,
    issue_challenge,
)
from app.models.enums import ActorType, AuditEventType, AuditOutcome, UserStatus
from app.models.user import User
from app.models.webauthn_credential import WebAuthnCredential
from app.schemas.auth import (
    LoginOptionsRequest,
    LoginOptionsResponse,
    LoginVerifyRequest,
    MeResponse,
    RegisterOptionsRequest,
    RegisterOptionsResponse,
    RegisterVerifyRequest,
    SessionResponse,
)
from app.schemas.user import UserRead

logger = logging.getLogger("aegispass.auth")

router = APIRouter(prefix="/auth", tags=["auth"])

_TRANSPORTS = {transport.value for transport in AuthenticatorTransport}


def _enum_value(value: object) -> str:
    raw = getattr(value, "value", value)
    return str(raw)


def _challenge_error(exc: ChallengeError) -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_400_BAD_REQUEST,
        detail={"code": exc.code, "message": "the ceremony challenge is invalid or expired"},
    )


def _auth_failed(message: str = "passkey authentication failed") -> HTTPException:
    return HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail={"code": "authentication_failed", "message": message},
        headers={"WWW-Authenticate": "Passkey"},
    )


def _credential_transports(credential: dict[str, Any]) -> list[str]:
    raw = credential.get("response", {}).get("transports")
    if not isinstance(raw, list):
        return []
    return [value for value in raw if isinstance(value, str) and value in _TRANSPORTS]


def _descriptors(credentials: list[WebAuthnCredential]) -> list[PublicKeyCredentialDescriptor]:
    descriptors: list[PublicKeyCredentialDescriptor] = []
    for credential in credentials:
        transports = [
            AuthenticatorTransport(value)
            for value in credential.transports
            if value in _TRANSPORTS
        ]
        descriptors.append(
            PublicKeyCredentialDescriptor(
                id=credential.credential_id,
                transports=transports or None,
            )
        )
    return descriptors


@router.post(
    "/register/options",
    response_model=RegisterOptionsResponse,
    summary="Begin passkey registration",
)
async def register_options(
    payload: RegisterOptionsRequest,
    session: SessionDep,
    redis: RedisDep,
    _: TrustedOrigin,
) -> RegisterOptionsResponse:
    existing = await session.scalar(select(User.id).where(User.email == payload.email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "email_unavailable", "message": "this email cannot be registered"},
        )

    user_handle = os.urandom(32)
    challenge = os.urandom(32)
    options = generate_registration_options(
        rp_id=settings.webauthn_rp_id,
        rp_name=settings.webauthn_rp_name,
        user_name=payload.email,
        user_id=user_handle,
        user_display_name=payload.display_name,
        challenge=challenge,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        ),
    )
    try:
        token = await issue_challenge(
            redis,
            REGISTRATION,
            challenge=challenge,
            ttl_seconds=settings.webauthn_challenge_ttl_seconds,
            email=payload.email,
            display_name=payload.display_name,
            user_handle=user_handle,
        )
    except ChallengeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "challenge_store_unavailable", "message": "try again shortly"},
        ) from exc

    return RegisterOptionsResponse(token=token, options=json.loads(options_to_json(options)))


@router.post(
    "/register/verify",
    response_model=SessionResponse,
    status_code=status.HTTP_201_CREATED,
    summary="Finish passkey registration and open a session",
)
async def register_verify(
    payload: RegisterVerifyRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    redis: RedisDep,
    _: TrustedOrigin,
) -> SessionResponse:
    try:
        ticket = await consume_challenge(redis, REGISTRATION, payload.token)
    except ChallengeError as exc:
        raise _challenge_error(exc) from exc

    if ticket.email is None or ticket.user_handle is None or ticket.display_name is None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "malformed_ticket", "message": "registration ticket is incomplete"},
        )

    existing = await session.scalar(select(User.id).where(User.email == ticket.email))
    if existing is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "email_unavailable", "message": "this email cannot be registered"},
        )

    credential = payload.credential.model_dump()
    try:
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=ticket.challenge,
            expected_rp_id=settings.webauthn_rp_id,
            expected_origin=settings.webauthn_origin,
            require_user_verification=False,
        )
    except Exception as exc:
        logger.info("passkey registration rejected: %s", type(exc).__name__)
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"code": "registration_failed", "message": "the passkey could not be verified"},
        ) from exc

    now = datetime.now(UTC)
    user = User(
        email=ticket.email,
        display_name=ticket.display_name,
        status=UserStatus.ACTIVE,
        webauthn_user_handle=ticket.user_handle,
        last_login_at=now,
    )
    session.add(user)
    try:
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "email_unavailable", "message": "this email cannot be registered"},
        ) from exc

    session.add(
        WebAuthnCredential(
            user_id=user.id,
            credential_id=verified.credential_id,
            public_key=verified.credential_public_key,
            sign_count=verified.sign_count,
            transports=_credential_transports(credential),
            aaguid=verified.aaguid,
            attestation_format=_enum_value(verified.fmt)[:32],
            device_type=_enum_value(verified.credential_device_type)[:32],
            backed_up=verified.credential_backed_up,
            name=payload.name,
            last_used_at=now,
        )
    )

    await append_audit(
        session,
        event_type=AuditEventType.WEBAUTHN_REGISTERED.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        status_code=status.HTTP_201_CREATED,
        **request_audit_fields(request),
    )
    await session.commit()
    await session.refresh(user)

    token, state = await create_session(redis, user.id)
    set_session_cookie(response, token)
    return SessionResponse(user=UserRead.model_validate(user), expires_at=state.expires_at)


@router.post(
    "/login/options",
    response_model=LoginOptionsResponse,
    summary="Begin passkey login",
)
async def login_options(
    payload: LoginOptionsRequest,
    session: SessionDep,
    redis: RedisDep,
    _: TrustedOrigin,
) -> LoginOptionsResponse:
    user = await session.scalar(select(User).where(User.email == payload.email))
    active_user = user if user is not None and user.status is UserStatus.ACTIVE else None

    credentials: list[WebAuthnCredential] = []
    if active_user is not None:
        credentials = list(
            await session.scalars(
                select(WebAuthnCredential).where(WebAuthnCredential.user_id == active_user.id)
            )
        )

    challenge = os.urandom(32)
    options = generate_authentication_options(
        rp_id=settings.webauthn_rp_id,
        challenge=challenge,
        allow_credentials=_descriptors(credentials),
        user_verification=UserVerificationRequirement.PREFERRED,
    )
    try:
        token = await issue_challenge(
            redis,
            AUTHENTICATION,
            challenge=challenge,
            ttl_seconds=settings.webauthn_challenge_ttl_seconds,
            user_id=active_user.id if active_user is not None else None,
            email=payload.email,
        )
    except ChallengeError as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={"code": "challenge_store_unavailable", "message": "try again shortly"},
        ) from exc

    # Deliberately identical response shape for unknown emails: no enumeration.
    return LoginOptionsResponse(token=token, options=json.loads(options_to_json(options)))


@router.post(
    "/login/verify",
    response_model=SessionResponse,
    summary="Finish passkey login and open a session",
)
async def login_verify(
    payload: LoginVerifyRequest,
    request: Request,
    response: Response,
    session: SessionDep,
    redis: RedisDep,
    _: TrustedOrigin,
) -> SessionResponse:
    try:
        ticket = await consume_challenge(redis, AUTHENTICATION, payload.token)
    except ChallengeError as exc:
        raise _challenge_error(exc) from exc

    if ticket.user_id is None:
        raise _auth_failed()

    user = await session.get(User, ticket.user_id)
    if user is None or user.status is not UserStatus.ACTIVE:
        raise _auth_failed()

    try:
        credential_id = base64url_to_bytes(payload.credential.rawId)
    except Exception as exc:
        raise _auth_failed() from exc

    credential = await session.scalar(
        select(WebAuthnCredential).where(WebAuthnCredential.credential_id == credential_id)
    )
    if credential is None or credential.user_id != user.id:
        await append_audit(
            session,
            event_type=AuditEventType.WEBAUTHN_ASSERTION_FAILED.value,
            outcome=AuditOutcome.DENY,
            actor_type=ActorType.USER,
            actor_user_id=user.id,
            reason_code="unknown_credential",
            status_code=status.HTTP_401_UNAUTHORIZED,
            **request_audit_fields(request),
        )
        await session.commit()
        raise _auth_failed()

    try:
        verified = verify_authentication_response(
            credential=payload.credential.model_dump(),
            expected_challenge=ticket.challenge,
            expected_rp_id=settings.webauthn_rp_id,
            expected_origin=settings.webauthn_origin,
            credential_public_key=credential.public_key,
            credential_current_sign_count=credential.sign_count,
            require_user_verification=False,
        )
    except Exception as exc:
        logger.info("passkey assertion rejected: %s", type(exc).__name__)
        user.failed_login_count += 1
        await append_audit(
            session,
            event_type=AuditEventType.WEBAUTHN_ASSERTION_FAILED.value,
            outcome=AuditOutcome.DENY,
            actor_type=ActorType.USER,
            actor_user_id=user.id,
            reason_code="assertion_invalid",
            status_code=status.HTTP_401_UNAUTHORIZED,
            **request_audit_fields(request),
        )
        await session.commit()
        raise _auth_failed() from exc

    # A counter that moves backwards indicates a cloned authenticator. Counters
    # are optional (many passkeys always report 0), so equality is allowed only
    # while the stored value is still zero.
    if verified.new_sign_count <= credential.sign_count and credential.sign_count > 0:
        await append_audit(
            session,
            event_type=AuditEventType.WEBAUTHN_ASSERTION_FAILED.value,
            outcome=AuditOutcome.DENY,
            actor_type=ActorType.USER,
            actor_user_id=user.id,
            reason_code="sign_count_regression",
            status_code=status.HTTP_401_UNAUTHORIZED,
            **request_audit_fields(request),
        )
        await session.commit()
        raise _auth_failed("this passkey may have been cloned")

    now = datetime.now(UTC)
    credential.sign_count = verified.new_sign_count
    credential.last_used_at = now
    user.last_login_at = now
    user.failed_login_count = 0

    await append_audit(
        session,
        event_type=AuditEventType.SESSION_CREATED.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        status_code=status.HTTP_200_OK,
        **request_audit_fields(request),
    )
    await session.commit()
    await session.refresh(user)

    token, state = await create_session(redis, user.id)
    set_session_cookie(response, token)
    return SessionResponse(user=UserRead.model_validate(user), expires_at=state.expires_at)


@router.get("/me", response_model=MeResponse, summary="Current owner and passkey count")
async def me(
    user: CurrentUser,
    session: SessionDep,
) -> MeResponse:
    credential_count = await session.scalar(
        select(func.count())
        .select_from(WebAuthnCredential)
        .where(WebAuthnCredential.user_id == user.id)
    )
    return MeResponse(
        user=UserRead.model_validate(user),
        credential_count=int(credential_count or 0),
    )


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT, summary="Revoke the session")
async def logout(
    request: Request,
    response: Response,
    session: SessionDep,
    redis: RedisDep,
    _: TrustedOrigin,
    user: OptionalUser,
) -> None:
    state = getattr(request.state, "session", None)
    if state is not None:
        await revoke_session(redis, state.sid)
    if user is not None:
        await append_audit(
            session,
            event_type=AuditEventType.SESSION_REVOKED.value,
            outcome=AuditOutcome.ALLOW,
            actor_type=ActorType.USER,
            actor_user_id=user.id,
            status_code=status.HTTP_204_NO_CONTENT,
            **request_audit_fields(request),
        )
        await session.commit()
    clear_session_cookie(response)
