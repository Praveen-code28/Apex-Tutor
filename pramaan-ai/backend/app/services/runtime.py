from __future__ import annotations

from dataclasses import dataclass

import httpx

from app.config import Settings
from app.services.llm import LLMClient
from app.services.rag import RAGService
from app.services.repo import Repository
from app.services.sarvam import SarvamService


@dataclass
class Runtime:
    """Dependencies injected into every graph node (no module-level globals)."""

    settings: Settings
    repo: Repository
    llm: LLMClient
    rag: RAGService
    sarvam: SarvamService
    http: httpx.AsyncClient
