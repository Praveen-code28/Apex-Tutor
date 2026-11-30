"""Gateway endpoints that require a passport JWT **and** a signed request.

These routes exist to prove the identity layer end-to-end: the caller must hold
the ed25519 private key, not merely a copy of the bearer token.
"""

from __future__ import annotations

from fastapi import APIRouter, Request

from app.api.deps import SessionDep
from app.api.middleware.agent_passport import AgentPassport, VerifiedAgent, record_intercept
from app.schemas.gateway import EchoRequest, EchoResponse, SignatureInfo, WhoAmI
from app.schemas.passport import SpendLimits

router = APIRouter(prefix="/gateway", tags=["gateway"])


def _signature_info(verified: VerifiedAgent) -> SignatureInfo:
    signature = verified.signature
    return SignatureInfo(
        verified=True,
        label=signature.label,
        key_id=signature.key_id,
        created=signature.created,
        expires=signature.expires,
        nonce=signature.nonce,
        components=list(signature.components),
    )


@router.get("/whoami", response_model=WhoAmI, summary="Identity behind a signed request")
async def whoami(
    request: Request,
    verified: AgentPassport,
    session: SessionDep,
) -> WhoAmI:
    agent = verified.agent
    claims = verified.claims
    await record_intercept(session, verified, request)
    await session.commit()

    return WhoAmI(
        agent_id=agent.id,
        owner_id=agent.owner_id,
        name=agent.name,
        key_id=agent.key_id,
        key_fingerprint=agent.key_fingerprint,
        passport_version=agent.passport_version,
        scopes=list(agent.scopes),
        currency=agent.currency,
        spend_limits=SpendLimits(
            per_tx_minor=agent.spend_limit_per_tx_minor,
            daily_minor=agent.spend_limit_daily_minor,
            monthly_minor=agent.spend_limit_monthly_minor,
        ),
        requires_hitl=agent.requires_hitl,
        passport_jti=claims.jti,
        passport_issued_at=claims.iat,
        passport_expires_at=claims.exp,
        signature=_signature_info(verified),
        request_id=str(getattr(request.state, "request_id", "")),
    )


@router.post("/echo", response_model=EchoResponse, summary="Signed echo with digest check")
async def echo(
    payload: EchoRequest,
    request: Request,
    verified: AgentPassport,
    session: SessionDep,
) -> EchoResponse:
    await record_intercept(
        session,
        verified,
        request,
        request_payload={"message": payload.message, "metadata": payload.metadata},
        response_summary={"echo": payload.message},
    )
    await session.commit()

    return EchoResponse(
        echo=payload.message,
        agent_id=verified.agent.id,
        request_id=str(getattr(request.state, "request_id", "")),
        content_digest_verified="content-digest" in verified.signature.components,
    )
