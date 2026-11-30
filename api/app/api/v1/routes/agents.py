"""Agent Passport lifecycle: mint, list, read, issue JWT, revoke."""

from __future__ import annotations

import logging
import uuid
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError

from app.api.deps import PaginationDep, SessionDep
from app.api.middleware.human_session import CurrentUser, TrustedOrigin
from app.api.request_meta import request_audit_fields
from app.core.config import settings
from app.core.crypto.ed25519 import (
    mint_agent_keypair,
    private_key_from_seed,
)
from app.core.crypto.envelope import (
    KeyWrapError,
    KeyWrapNotConfigured,
    agent_key_aad,
    decode_kek,
    unwrap_private_key,
    wrap_private_key,
)
from app.core.security.audit import append_audit
from app.core.security.passport import mint_passport
from app.models.agent import Agent
from app.models.enums import ActorType, AgentStatus, AuditEventType, AuditOutcome
from app.models.user import User
from app.schemas.agent import (
    AgentCreate,
    AgentListResponse,
    AgentPublicKey,
    AgentRead,
    AgentRevokeRequest,
    WalletCreditRequest,
    WalletRead,
)
from app.schemas.common import PageMeta
from app.schemas.passport import PassportIssueResponse
from app.services.treasury import (
    AgentNotFoundError,
    InvalidAmountError,
    get_budget_state,
)
from app.services.treasury import (
    credit as credit_wallet,
)

logger = logging.getLogger("aegispass.agents")

router = APIRouter(prefix="/agents", tags=["agents"])


def _kek() -> bytes:
    try:
        return decode_kek(settings.agent_key_wrap_key)
    except KeyWrapNotConfigured as exc:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "passport_signing_unavailable",
                "message": "key wrapping is not configured",
            },
        ) from exc
    except KeyWrapError as exc:
        logger.error("invalid agent key-wrap configuration: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail={
                "code": "passport_signing_unavailable",
                "message": "key wrapping is misconfigured",
            },
        ) from exc


async def _owned_agent(session: SessionDep, agent_id: uuid.UUID, user: User) -> Agent:
    agent = await session.scalar(
        select(Agent).where(Agent.id == agent_id, Agent.owner_id == user.id)
    )
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "agent_not_found", "message": "agent not found"},
        )
    return agent


def _ensure_active(agent: Agent) -> None:
    if agent.status is not AgentStatus.ACTIVE or agent.revoked_at is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "agent_not_active", "message": "this agent cannot receive a passport"},
        )


@router.post(
    "",
    response_model=AgentRead,
    status_code=status.HTTP_201_CREATED,
    summary="Mint an agent and its ed25519 passport",
)
async def create_agent(
    payload: AgentCreate,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> AgentRead:
    kek = _kek()
    keypair = mint_agent_keypair()
    agent_id = uuid.uuid4()
    now = datetime.now(UTC)

    try:
        wrapped = wrap_private_key(
            bytes(keypair.seed),
            kek=kek,
            kek_id=settings.agent_key_kek_id,
            aad=agent_key_aad(agent_id, keypair.key_id),
        )
    finally:
        keypair.zeroize()

    agent = Agent(
        id=agent_id,
        owner_id=user.id,
        name=payload.name,
        description=payload.description,
        status=AgentStatus.ACTIVE,
        key_algorithm="Ed25519",
        key_id=keypair.key_id,
        public_key=keypair.public_key,
        public_key_jwk=keypair.public_key_jwk,
        key_fingerprint=keypair.key_fingerprint,
        private_key_ciphertext=wrapped.ciphertext,
        private_key_nonce=wrapped.nonce,
        private_key_kek_id=wrapped.kek_id,
        key_created_at=now,
        passport_version="1.0",
        passport_issued_at=now,
        scopes=list(payload.scopes),
        currency=payload.currency,
        spend_limit_per_tx_minor=payload.spend_limit_per_tx_minor,
        spend_limit_daily_minor=payload.spend_limit_daily_minor,
        spend_limit_monthly_minor=payload.spend_limit_monthly_minor,
        requires_hitl=payload.requires_hitl,
    )
    session.add(agent)
    try:
        await session.flush()
    except IntegrityError as exc:
        await session.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "agent_conflict", "message": "an agent with this name already exists"},
        ) from exc

    await append_audit(
        session,
        event_type=AuditEventType.AGENT_CREATED.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        agent_id=agent.id,
        passport_key_id=agent.key_id,
        status_code=status.HTTP_201_CREATED,
        request_payload={"name": agent.name, "scopes": agent.scopes},
        **request_audit_fields(request),
    )
    await session.commit()
    await session.refresh(agent)
    return AgentRead.model_validate(agent)


@router.get("", response_model=AgentListResponse, summary="List the caller's agents")
async def list_agents(
    session: SessionDep,
    user: CurrentUser,
    pagination: PaginationDep,
) -> AgentListResponse:
    total = await session.scalar(
        select(func.count()).select_from(Agent).where(Agent.owner_id == user.id)
    )
    rows = list(
        await session.scalars(
            select(Agent)
            .where(Agent.owner_id == user.id)
            .order_by(Agent.created_at.desc(), Agent.id)
            .limit(pagination.limit)
            .offset(pagination.offset)
        )
    )
    return AgentListResponse(
        items=[AgentRead.model_validate(agent) for agent in rows],
        page=PageMeta(
            limit=pagination.limit,
            offset=pagination.offset,
            total=int(total or 0),
        ),
    )


@router.get("/{agent_id}", response_model=AgentRead, summary="Read one agent")
async def get_agent(
    agent_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> AgentRead:
    agent = await _owned_agent(session, agent_id, user)
    return AgentRead.model_validate(agent)


@router.get(
    "/{agent_id}/public-key",
    response_model=AgentPublicKey,
    summary="Verification material for offline checks",
)
async def get_public_key(
    agent_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> AgentPublicKey:
    agent = await _owned_agent(session, agent_id, user)
    return AgentPublicKey.model_validate(agent)


@router.get(
    "/{agent_id}/wallet",
    response_model=WalletRead,
    summary="Read the agent's treasury wallet",
)
async def get_wallet(
    agent_id: uuid.UUID,
    session: SessionDep,
    user: CurrentUser,
) -> WalletRead:
    """Return the spendable balance and the spend counters."""
    agent = await _owned_agent(session, agent_id, user)
    state = await get_budget_state(session, agent.id)
    return WalletRead(
        agent_id=state.agent_id,
        currency=state.currency,
        balance_minor=state.balance_minor,
        spent_daily_minor=state.spent_daily_minor,
        spent_monthly_minor=state.spent_monthly_minor,
        limit_per_tx_minor=state.limit_per_tx_minor,
        limit_daily_minor=state.limit_daily_minor,
        limit_monthly_minor=state.limit_monthly_minor,
        last_reset_daily=state.last_reset_daily,
        last_reset_monthly=state.last_reset_monthly,
    )


@router.post(
    "/{agent_id}/wallet/credit",
    response_model=WalletRead,
    summary="Top up the agent's treasury wallet",
)
async def credit_wallet_endpoint(
    agent_id: uuid.UUID,
    payload: WalletCreditRequest,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> WalletRead:
    """Credit an agent's wallet.

    The credit and its audit entry are written in the same transaction, so a
    top-up can never land in the ledger without the balance moving.
    """
    agent = await _owned_agent(session, agent_id, user)

    try:
        entry = await credit_wallet(
            agent_id=agent.id,
            amount_minor=payload.amount_minor,
            session=session,
            reason_code=payload.reason or "top_up",
            request_payload={"reason": payload.reason},
        )
    except AgentNotFoundError as exc:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"code": "agent_not_found", "message": "agent not found"},
        ) from exc
    except InvalidAmountError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail={"code": "invalid_amount", "message": str(exc)},
        ) from exc

    await append_audit(
        session,
        event_type=AuditEventType.GATEWAY_INTERCEPT.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        agent_id=agent.id,
        reason_code=payload.reason or "top_up",
        status_code=status.HTTP_200_OK,
        request_payload={"reason": payload.reason},
        response_summary={"audit_log_id": str(entry.audit_log_id)},
        **request_audit_fields(request),
    )
    await session.commit()
    await session.refresh(agent)

    state = await get_budget_state(session, agent.id)
    return WalletRead(
        agent_id=state.agent_id,
        currency=state.currency,
        balance_minor=state.balance_minor,
        spent_daily_minor=state.spent_daily_minor,
        spent_monthly_minor=state.spent_monthly_minor,
        limit_per_tx_minor=state.limit_per_tx_minor,
        limit_daily_minor=state.limit_daily_minor,
        limit_monthly_minor=state.limit_monthly_minor,
        last_reset_daily=state.last_reset_daily,
        last_reset_monthly=state.last_reset_monthly,
    )


@router.post(
    "/{agent_id}/passport",
    response_model=PassportIssueResponse,
    summary="Issue a fresh short-lived agent-passport+jwt",
)
async def issue_passport(
    agent_id: uuid.UUID,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> PassportIssueResponse:
    agent = await _owned_agent(session, agent_id, user)
    _ensure_active(agent)

    if agent.private_key_ciphertext is None or agent.private_key_nonce is None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "passport_key_unavailable", "message": "no signing key is stored"},
        )

    kek = _kek()
    seed = bytearray(
        unwrap_private_key(
            ciphertext=agent.private_key_ciphertext,
            nonce=agent.private_key_nonce,
            kek=kek,
            aad=agent_key_aad(agent.id, agent.key_id),
        )
    )
    try:
        private_key = private_key_from_seed(bytes(seed))
        minted = mint_passport(agent, private_key)
    except KeyWrapError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "passport_key_corrupt",
                "message": "the signing key could not be opened",
            },
        ) from exc
    finally:
        for index in range(len(seed)):
            seed[index] = 0

    agent.passport_issued_at = minted.issued_at
    await append_audit(
        session,
        event_type=AuditEventType.PASSPORT_ISSUED.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        agent_id=agent.id,
        passport_key_id=agent.key_id,
        signature_verified=True,
        status_code=status.HTTP_200_OK,
        response_summary={"jti": minted.claims.jti, "exp": minted.claims.exp},
        **request_audit_fields(request),
    )
    await session.commit()

    expires_in = max(1, int((minted.expires_at - minted.issued_at).total_seconds()))
    return PassportIssueResponse(
        token=minted.token,
        key_id=agent.key_id,
        issued_at=minted.issued_at,
        expires_at=minted.expires_at,
        expires_in=expires_in,
        claims=minted.claims,
    )


@router.post(
    "/{agent_id}/revoke",
    response_model=AgentRead,
    summary="Revoke an agent passport (idempotent)",
)
async def revoke_agent(
    agent_id: uuid.UUID,
    payload: AgentRevokeRequest,
    request: Request,
    session: SessionDep,
    user: CurrentUser,
    _: TrustedOrigin,
) -> AgentRead:
    agent = await _owned_agent(session, agent_id, user)
    if agent.status is AgentStatus.REVOKED:
        return AgentRead.model_validate(agent)

    now = datetime.now(UTC)
    agent.status = AgentStatus.REVOKED
    agent.revoked_at = now
    agent.revocation_reason = payload.reason
    await append_audit(
        session,
        event_type=AuditEventType.PASSPORT_REVOKED.value,
        outcome=AuditOutcome.ALLOW,
        actor_type=ActorType.USER,
        actor_user_id=user.id,
        agent_id=agent.id,
        passport_key_id=agent.key_id,
        status_code=status.HTTP_200_OK,
        request_payload={"reason": payload.reason},
        **request_audit_fields(request),
    )
    await session.commit()
    await session.refresh(agent)
    return AgentRead.model_validate(agent)
