"""Versioned API router."""

from fastapi import APIRouter

from app.api.v1 import orchestration
from app.api.v1.routes import agents, audit, auth, gateway, system

router = APIRouter()
router.include_router(system.router)
router.include_router(auth.router)
router.include_router(agents.router)
router.include_router(audit.router)
router.include_router(gateway.router)
router.include_router(orchestration.router)