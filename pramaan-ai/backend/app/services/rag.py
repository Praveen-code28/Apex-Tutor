from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any
from uuid import UUID

from app.services.llm import LLMClient
from app.services.repo import Repository

logger = logging.getLogger("apex.rag")


@dataclass
class RAGService:
    repo: Repository
    llm: LLMClient

    async def retrieve(
        self,
        concept_id: UUID,
        query: str,
        limit: int = 5,
    ) -> tuple[list[dict[str, Any]], str | None, bool]:
        """Return (chunks, embedding_model, degraded)."""
        embedding: list[float] | None = None
        model: str | None = None
        degraded = False
        try:
            result = await self.llm.embed([query or "curriculum overview"])
            embedding = result.vectors[0]
            model = result.model
            degraded = result.degraded
        except Exception as exc:  # noqa: BLE001 - lexical retrieval is the fallback
            logger.warning("query embedding failed, using lexical retrieval: %s", exc)
            degraded = True

        chunks = await self.repo.retrieve_chunks(concept_id, query, embedding, limit)
        seen: set[str] = set()
        unique: list[dict[str, Any]] = []
        for chunk in chunks:
            key = str(chunk["chunk_id"])
            if key in seen:
                continue
            seen.add(key)
            unique.append(chunk)
        return unique, model, degraded


def context_block(chunks: list[dict[str, Any]]) -> str:
    if not chunks:
        return "No curriculum excerpts were retrieved. Teach from the concept definition only."
    lines: list[str] = []
    for index, chunk in enumerate(chunks, start=1):
        label = (
            f"[{index}] {chunk.get('source', 'NCERT')} · "
            f"{chunk.get('chapter', '')} · {chunk.get('section', '')}"
        )
        lines.append(f"{label}\n{chunk.get('content', '').strip()}")
    return "\n\n".join(lines)


def citations(chunks: list[dict[str, Any]]) -> list[dict[str, Any]]:
    return [
        {
            "chunk_id": str(chunk["chunk_id"]),
            "source": chunk.get("source"),
            "chapter": chunk.get("chapter"),
            "section": chunk.get("section"),
            "similarity": round(float(chunk.get("similarity") or 0), 4),
        }
        for chunk in chunks
    ]
