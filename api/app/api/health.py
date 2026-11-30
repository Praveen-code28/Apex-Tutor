"""Liveness and readiness probes (used by Docker, load balancers and CI)."""

from __future__ import annotations

import asyncio
import logging
from datetime import UTC, datetime

from fastapi import APIRouter, Response, status
from redis.asyncio import Redis
from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from app import __version__
from app.api.deps import RedisDep, SessionDep
from app.core.config import settings
from app.schemas.common import HealthStatus, Liveness

logger = logging.getLogger(__name__)
router = APIRouter(tags=["system"])

_PROBE_TIMEOUT_SECONDS = 2.0


async def _database_ready(session: AsyncSession) -> bool:
    try:
        async with asyncio.timeout(_PROBE_TIMEOUT_SECONDS):
            await session.execute(text("SELECT 1"))
        return True
    except Exception as exc:
        logger.warning("database readiness probe failed: %r", exc)
        return False


async def _redis_ready(redis: Redis) -> bool:
    try:
        async with asyncio.timeout(_PROBE_TIMEOUT_SECONDS):
            return bool(await redis.ping())
    except Exception as exc:
        logger.warning("redis readiness probe failed: %r", exc)
        return False


@router.get("/healthz", response_model=Liveness, summary="Liveness probe")
async def healthz() -> Liveness:
    return Liveness(status="ok", version=__version__)


@router.get(
    "/readyz",
    response_model=HealthStatus,
    summary="Readiness probe (Postgres + Redis)",
    responses={503: {"description": "A dependency is unavailable"}},
)
async def readyz(response: Response, session: SessionDep, redis: RedisDep) -> HealthStatus:
    db_ok, redis_ok = await asyncio.gather(_database_ready(session), _redis_ready(redis))
    healthy = db_ok and redis_ok
    if not healthy:
        response.status_code = status.HTTP_503_SERVICE_UNAVAILABLE

    return HealthStatus(
        status="ok" if healthy else "degraded",
        environment=settings.app_env,
        version=__version__,
        database="up" if db_ok else "down",
        redis="up" if redis_ok else "down",
        checked_at=datetime.now(UTC),
    )
