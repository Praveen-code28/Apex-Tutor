from __future__ import annotations

from fastapi import APIRouter, Depends

from app.api.deps import get_llm, get_repo
from app.schemas import HealthOut
from app.services.llm import LLMClient
from app.services.repo import Repository

router = APIRouter(tags=["system"])


@router.get("/health", response_model=HealthOut)
async def health(
    repo: Repository = Depends(get_repo),
    llm: LLMClient = Depends(get_llm),
) -> HealthOut:
    database = "ok" if await repo.ping() else "unavailable"
    descriptions = llm.descriptions
    return HealthOut(
        status="ok" if database == "ok" else "degraded",
        database=database,
        llm_provider=descriptions["chat"],
        embeddings=descriptions["embeddings"],
        critic=descriptions["critic"],
        version="0.1.0",
    )
