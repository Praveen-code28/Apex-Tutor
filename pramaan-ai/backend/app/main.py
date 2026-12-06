from __future__ import annotations

import logging
from contextlib import asynccontextmanager

import httpx
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.agents.graph import build_graph
from app.api.router import api_router
from app.config import Settings
from app.db import create_pool, init_database
from app.services.llm import LLMClient, LLMUnavailable
from app.services.rag import RAGService
from app.services.repo import Repository
from app.services.runtime import Runtime
from app.services.sarvam import SarvamService, SarvamUnavailable

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s %(name)s — %(message)s",
)
logger = logging.getLogger("apex")

settings = Settings()


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("starting Apex Tutor API (env=%s)", settings.app_env)
    pool = await create_pool(settings)
    await init_database(pool, settings)

    http = httpx.AsyncClient()
    llm = LLMClient(settings, http)
    repo = Repository(pool)
    rag = RAGService(repo, llm)
    sarvam = SarvamService(settings, http)
    runtime = Runtime(settings=settings, repo=repo, llm=llm, rag=rag, sarvam=sarvam, http=http)

    app.state.settings = settings
    app.state.pool = pool
    app.state.repo = repo
    app.state.runtime = runtime
    app.state.graph = build_graph(runtime)

    logger.info(
        "ready — chat=%s critic=%s embeddings=%s",
        llm.descriptions["chat"],
        llm.descriptions["critic"],
        llm.descriptions["embeddings"],
    )
    try:
        yield
    finally:
        await http.aclose()
        await pool.close()
        logger.info("Apex Tutor API stopped")


app = FastAPI(
    title="Apex Tutor",
    description=(
        "Stateful English-only NCERT tutor with RT-BKT mastery estimation, "
        "FSRS-6 scheduling, an adversarial answer-leakage critic, and "
        "SHA-256 proof-of-learning receipts."
    ),
    version="0.1.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=False,
    allow_methods=["GET", "POST", "OPTIONS"],
    allow_headers=["*"],
)


@app.exception_handler(SarvamUnavailable)
async def sarvam_unavailable(_request: Request, exc: SarvamUnavailable) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


@app.exception_handler(LLMUnavailable)
async def llm_unavailable(_request: Request, exc: LLMUnavailable) -> JSONResponse:
    return JSONResponse(status_code=503, content={"detail": str(exc)})


app.include_router(api_router, prefix=settings.api_prefix)


@app.get("/", include_in_schema=False)
async def root() -> dict[str, str]:
    return {
        "name": "Apex Tutor",
        "api": settings.api_prefix,
        "docs": "/docs",
        "health": f"{settings.api_prefix}/health",
    }
