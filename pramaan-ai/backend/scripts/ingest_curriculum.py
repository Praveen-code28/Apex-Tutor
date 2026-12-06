"""Embed curriculum chunks and store them in pgvector.

Run from ``backend/``:

    python -m scripts.ingest_curriculum            # only NULL embeddings
    python -m scripts.ingest_curriculum --all      # re-embed every chunk
    python -m scripts.ingest_curriculum --dry-run  # show what would change

The script uses the same local Ollama embedding path as the API, so
``nomic-embed-text`` produces real semantic embeddings without any cloud key.
"""

from __future__ import annotations

import argparse
import asyncio
import logging
import sys
from dataclasses import dataclass

import httpx

from app.config import Settings
from app.db import create_pool
from app.services.llm import LLMClient

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger("apex.ingest")


@dataclass
class Chunk:
    id: str
    concept_id: str
    section: str | None
    content: str


def vector_literal(values: list[float]) -> str:
    return "[" + ",".join(f"{value:.7f}" for value in values) + "]"


async def embed_chunks(
    pool,
    llm: LLMClient,
    *,
    batch_size: int,
    reembed: bool,
    limit: int | None,
    dry_run: bool,
) -> int:
    where = "" if reembed else "where embedding is null"
    limit_clause = f"limit {limit}" if limit else ""
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            f"""
            select id, concept_id, section, content
            from curriculum_chunks
            {where}
            order by concept_id, section
            {limit_clause}
            """
        )
    chunks = [
        Chunk(
            id=str(row["id"]),
            concept_id=str(row["concept_id"]),
            section=row["section"],
            content=row["content"],
        )
        for row in rows
    ]

    if not chunks:
        logger.info("nothing to embed (all chunks already have vectors)")
        return 0

    logger.info(
        "embedding %s chunk(s) in batches of %s%s",
        len(chunks),
        batch_size,
        " [dry run]" if dry_run else "",
    )

    written = 0
    model: str | None = None
    for start in range(0, len(chunks), batch_size):
        batch = chunks[start : start + batch_size]
        result = await llm.embed([chunk.content for chunk in batch])
        if len(result.vectors) != len(batch):
            raise RuntimeError(
                f"embedding provider returned {len(result.vectors)} vectors for {len(batch)} texts"
            )
        model = result.model
        if result.degraded:
            logger.warning(
                "provider degraded; using deterministic %s embeddings. "
                "Start Ollama and pull %s for semantic retrieval.",
                result.model,
                "nomic-embed-text",
            )
        if dry_run:
            written += len(batch)
            logger.info("[dry run] would write %s vector(s) with %s", len(batch), result.model)
            continue

        async with pool.acquire() as conn:
            async with conn.transaction():
                for chunk, vector in zip(batch, result.vectors, strict=True):
                    await conn.execute(
                        """
                        update curriculum_chunks
                        set embedding = ($2)::extensions.vector,
                            embedding_model = $3
                        where id = $1
                        """,
                        chunk.id,
                        vector_literal(vector),
                        result.model,
                    )
        written += len(batch)
        logger.info(
            "embedded %s/%s (%s)",
            written,
            len(chunks),
            result.model,
        )

    logger.info("done: %s chunk(s) processed with model %s", written, model)
    return written


async def run(args: argparse.Namespace) -> int:
    settings = Settings()
    if args.dimension:
        settings.embedding_dim = args.dimension
    pool = await create_pool(settings)
    try:
        async with httpx.AsyncClient() as http:
            llm = LLMClient(settings, http)
            written = await embed_chunks(
                pool,
                llm,
                batch_size=max(1, args.batch_size),
                reembed=args.all,
                limit=args.limit,
                dry_run=args.dry_run,
            )
        if not args.dry_run:
            async with pool.acquire() as conn:
                total, embedded = await conn.fetchrow(
                    """
                    select count(*) as total,
                           count(embedding) as embedded
                    from curriculum_chunks
                    """
                )
            logger.info("coverage: %s/%s chunks have embeddings", embedded, total)
        return 0 if written or args.dry_run else 0
    finally:
        await pool.close()


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--all",
        action="store_true",
        help="re-embed every chunk, not just rows with a NULL embedding",
    )
    parser.add_argument(
        "--batch-size",
        type=int,
        default=16,
        help="texts sent to the embedding provider per request (default: 16)",
    )
    parser.add_argument(
        "--limit",
        type=int,
        default=None,
        help="stop after this many chunks (useful for a quick smoke test)",
    )
    parser.add_argument(
        "--dimension",
        type=int,
        default=None,
        help="override EMBEDDING_DIM for the hash fallback (the schema expects 768)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="call the provider but do not write vectors",
    )
    args = parser.parse_args()
    try:
        return asyncio.run(run(args))
    except KeyboardInterrupt:
        return 130
    except Exception as exc:  # noqa: BLE001 - CLI surface
        logger.error("ingest failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
