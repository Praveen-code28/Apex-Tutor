"""Service metadata. Resource routers land here from Phase 2 onwards."""

from __future__ import annotations

from fastapi import APIRouter

from app import __version__
from app.core.config import settings
from app.schemas.common import ServiceMeta

router = APIRouter(tags=["system"])


@router.get("/meta", response_model=ServiceMeta, summary="Build and environment info")
async def meta() -> ServiceMeta:
    return ServiceMeta(
        name=settings.app_name,
        version=__version__,
        environment=settings.app_env,
        api_prefix=settings.api_v1_prefix,
    )
