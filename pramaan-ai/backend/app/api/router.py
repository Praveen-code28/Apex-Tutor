from __future__ import annotations

from fastapi import APIRouter

from app.api import concepts, health, receipts, sessions, voice

api_router = APIRouter()
api_router.include_router(health.router)
api_router.include_router(concepts.router)
api_router.include_router(sessions.router)
api_router.include_router(receipts.router)
api_router.include_router(voice.router)
