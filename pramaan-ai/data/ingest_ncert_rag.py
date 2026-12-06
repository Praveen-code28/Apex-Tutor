"""Parse the raw NCERT CSV, chunk it, embed it, and upsert it into pgvector.

The source dataset is ``data/raw/Ncert_dataset/NCERT_Dataset.csv``. Each row
is a question/answer pair bound to a topic, subject, and grade. This script
groups those rows by ``(subject, grade, topic)``, creates one RAG-only concept
per topic, packs the topic material into 500-1000 token chunks, embeds the
chunks with the configured local Ollama embedding model, and upserts both the
concept and the chunks into Postgres/Supabase.

Run from the repository root::

    backend/.venv/Scripts/python.exe data/ingest_ncert_rag.py --dry-run
    backend/.venv/Scripts/python.exe data/ingest_ncert_rag.py --limit-topics 100
    backend/.venv/Scripts/python.exe data/ingest_ncert_rag.py

The job is idempotent: concepts are keyed by a deterministic slug and chunks
by a deterministic UUID, so a rerun updates the existing rows instead of
duplicating them. Chunks are tagged ``metadata.rag_only`` through their parent
concept, which keeps the 30k NCERT concepts out of the app's concept browser
and graph while still making them retrievable by id/slug.
"""

from __future__ import annotations

import argparse
import asyncio
import csv
import hashlib
import logging
import math
import re
import sys
import time
from collections import Counter
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any
from uuid import NAMESPACE_URL, UUID, uuid5

import httpx

REPO_ROOT = Path(__file__).resolve().parents[1]
BACKEND_ROOT = REPO_ROOT / "backend"
if str(BACKEND_ROOT) not in sys.path:
    sys.path.insert(0, str(BACKEND_ROOT))

from app.config import Settings  # noqa: E402
from app.db import create_pool, init_database  # noqa: E402
from app.services.llm import LLMClient  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(message)s")
logger = logging.getLogger("apex.ncert")

DEFAULT_CSV = REPO_ROOT / "data" / "raw" / "Ncert_dataset" / "NCERT_Dataset.csv"
SOURCE = "NCERT Dataset"
CHUNK_NAMESPACE = uuid5(NAMESPACE_URL, "https://pramaan.ai/ncert/chunks")

TOKEN_RE = re.compile(r"\w+|[^\w\s]", re.UNICODE)
SENTENCE_RE = re.compile(r"(?<=[.!?])\s+(?=[A-Z0-9\"'(])")

SUBJECT_MAP = {
    "physics": "science",
    "chemistry": "science",
    "biology": "science",
    "science": "science",
    "social studies": "social_science",
    "socialogy": "social_science",
    "sociology": "social_science",
    "history": "social_science",
    "geography": "social_science",
    "political science": "social_science",
    "psychology": "social_science",
    "economics": "social_science",
    "accountancy": "social_science",
    "business studies": "social_science",
}

DIFFICULTY_SCORE = {"easy": 0.25, "medium": 0.5, "hard": 0.75}


@dataclass
class TopicGroup:
    subject: str
    grade: int
    topic: str
    explanations: list[str] = field(default_factory=list)
    qa_pairs: list[tuple[str, str]] = field(default_factory=list)
    difficulties: Counter[str] = field(default_factory=Counter)
    student_levels: Counter[str] = field(default_factory=Counter)
    question_types: Counter[str] = field(default_factory=Counter)
    prerequisites: list[str] = field(default_factory=list)
    estimated_times: list[int] = field(default_factory=list)
    _seen_explanations: set[str] = field(default_factory=set, repr=False)
    _seen_qa: set[tuple[str, str]] = field(default_factory=set, repr=False)
    _seen_prerequisites: set[str] = field(default_factory=set, repr=False)

    @property
    def key(self) -> tuple[str, int, str]:
        return (self.subject, self.grade, self.topic)

    def add(self, row: dict[str, str]) -> None:
        explanation = clean(row.get("Explanation"))
        if explanation and explanation not in self._seen_explanations:
            self._seen_explanations.add(explanation)
            self.explanations.append(explanation)

        question = clean(row.get("Question"))
        answer = clean(row.get("Answer"))
        if question or answer:
            pair = (question, answer)
            if pair not in self._seen_qa:
                self._seen_qa.add(pair)
                self.qa_pairs.append(pair)

        difficulty = clean(row.get("Difficulty")).casefold()
        if difficulty in DIFFICULTY_SCORE:
            self.difficulties[difficulty] += 1

        student_level = clean(row.get("StudentLevel"))
        if student_level:
            self.student_levels[student_level] += 1

        question_type = clean(row.get("QuestionType"))
        if question_type:
            self.question_types[question_type] += 1

        prerequisites = clean(row.get("Prerequisites"))
        if prerequisites and prerequisites not in self._seen_prerequisites:
            self._seen_prerequisites.add(prerequisites)
            self.prerequisites.append(prerequisites)

        try:
            minutes = int(float(clean(row.get("EstimatedTime"))))
        except ValueError:
            minutes = 0
        if minutes > 0:
            self.estimated_times.append(minutes)

    @property
    def difficulty(self) -> float:
        if not self.difficulties:
            return 0.5
        total = sum(self.difficulties.values())
        if total == 0:
            return 0.5
        weighted = sum(
            DIFFICULTY_SCORE[key] * count for key, count in self.difficulties.items()
        )
        return weighted / total

    @property
    def average_minutes(self) -> float | None:
        if not self.estimated_times:
            return None
        return sum(self.estimated_times) / len(self.estimated_times)


@dataclass
class ChunkSpec:
    concept_id: UUID
    chunk_id: UUID
    content: str
    metadata: dict[str, Any]
    token_estimate: int


@dataclass
class IngestStats:
    groups: int = 0
    chunks: int = 0
    embedded: int = 0
    embedding_model: str | None = None
    started_at: float = field(default_factory=time.monotonic)

    @property
    def elapsed(self) -> float:
        return time.monotonic() - self.started_at


def clean(value: str | None) -> str:
    return " ".join((value or "").split())


def estimate_tokens(text: str) -> int:
    """Conservative token estimate for English text without a tokenizer dep.

    Nomic/BERT-style tokenizers average a little over one token per word. The
    1.3 multiplier keeps chunks safely under the model's context window.
    """
    return max(1, math.ceil(len(TOKEN_RE.findall(text)) * 1.3))


def slugify(value: str, limit: int = 48) -> str:
    lowered = value.casefold().replace("&", " and ")
    slug = re.sub(r"[^a-z0-9]+", "_", lowered).strip("_")
    return (slug[:limit].strip("_") or "topic")


def concept_slug(group: TopicGroup) -> str:
    subject = slugify(group.subject, 24)
    topic = slugify(group.topic, 56)
    digest = hashlib.sha1(f"{group.subject}|{group.grade}|{group.topic}".encode()).hexdigest()[:8]
    return f"ncert_{subject}_g{group.grade}_{topic}_{digest}"


def db_subject(original_subject: str) -> str:
    mapped = SUBJECT_MAP.get(original_subject.casefold())
    if mapped:
        return mapped
    lowered = original_subject.casefold()
    if any(word in lowered for word in ("physics", "chemistry", "biology", "science")):
        return "science"
    return "social_science"


def load_groups(csv_path: Path, *, subjects: set[str], grades: set[int]) -> list[TopicGroup]:
    groups: dict[tuple[str, int, str], TopicGroup] = {}
    skipped = 0
    with csv_path.open("r", encoding="utf-8-sig", errors="replace", newline="") as handle:
        reader = csv.DictReader(handle)
        if reader.fieldnames is None:
            raise RuntimeError(f"{csv_path} has no header row")
        for row in reader:
            subject = clean(row.get("subject"))
            topic = clean(row.get("Topic"))
            try:
                grade = int(clean(row.get("grade")))
            except ValueError:
                skipped += 1
                continue
            if not subject or not topic or not (1 <= grade <= 12):
                skipped += 1
                continue
            if subjects and subject.casefold() not in subjects:
                continue
            if grades and grade not in grades:
                continue
            key = (subject, grade, topic)
            group = groups.get(key)
            if group is None:
                group = TopicGroup(subject=subject, grade=grade, topic=topic)
                groups[key] = group
            group.add(row)

    if skipped:
        logger.warning("skipped %s malformed/repeated header rows", skipped)

    ordered = sorted(
        groups.values(),
        key=lambda item: (item.grade, item.subject.casefold(), item.topic.casefold()),
    )
    return ordered


def _split_oversized(block: str, max_tokens: int) -> list[str]:
    if estimate_tokens(block) <= max_tokens:
        return [block]

    pieces: list[str] = []
    current: list[str] = []
    current_tokens = 0
    for sentence in SENTENCE_RE.split(block):
        sentence = sentence.strip()
        if not sentence:
            continue
        sentence_tokens = estimate_tokens(sentence)
        if sentence_tokens > max_tokens:
            if current:
                pieces.append(" ".join(current))
                current = []
                current_tokens = 0
            words = sentence.split()
            max_words = max(1, int(max_tokens / 1.3))
            for start in range(0, len(words), max_words):
                pieces.append(" ".join(words[start : start + max_words]))
            continue
        if current and current_tokens + sentence_tokens > max_tokens:
            pieces.append(" ".join(current))
            current = []
            current_tokens = 0
        current.append(sentence)
        current_tokens += sentence_tokens
    if current:
        pieces.append(" ".join(current))
    return pieces


def pack_paragraphs(
    paragraphs: list[str],
    *,
    min_tokens: int,
    max_tokens: int,
) -> list[str]:
    chunks: list[str] = []
    current: list[str] = []
    current_tokens = 0

    for paragraph in paragraphs:
        for piece in _split_oversized(paragraph, max_tokens):
            tokens = estimate_tokens(piece)
            if current and current_tokens + tokens > max_tokens:
                chunks.append("\n\n".join(current))
                current = []
                current_tokens = 0
            current.append(piece)
            current_tokens += tokens
            if current_tokens >= max_tokens:
                chunks.append("\n\n".join(current))
                current = []
                current_tokens = 0
    if current:
        chunks.append("\n\n".join(current))

    # Avoid a tiny tail when it can be folded into the previous chunk.
    if len(chunks) > 1:
        tail = chunks[-1]
        tail_tokens = estimate_tokens(tail)
        if tail_tokens < min_tokens:
            previous_tokens = estimate_tokens(chunks[-2])
            if previous_tokens + tail_tokens <= max_tokens:
                chunks[-2] = f"{chunks[-2]}\n\n{tail}"
                chunks.pop()
    return chunks


def build_chunks(
    group: TopicGroup,
    *,
    min_tokens: int,
    max_tokens: int,
) -> list[tuple[str, int]]:
    header = f"NCERT · Class {group.grade} · {group.subject}\nTopic: {group.topic}"
    header_tokens = estimate_tokens(header)
    body_max = max(200, max_tokens - header_tokens)
    body_min = max(0, min_tokens - header_tokens)

    paragraphs: list[str] = []
    for explanation in group.explanations:
        paragraphs.append(f"Explanation: {explanation}")
    if group.prerequisites:
        paragraphs.append(f"Prerequisites: {'; '.join(group.prerequisites)}")
    for question, answer in group.qa_pairs:
        if question and answer:
            paragraphs.append(f"Q: {question}\nA: {answer}")
        elif question:
            paragraphs.append(f"Q: {question}")
        elif answer:
            paragraphs.append(f"A: {answer}")

    if not paragraphs:
        return []

    bodies = pack_paragraphs(paragraphs, min_tokens=body_min, max_tokens=body_max)
    result: list[tuple[str, int]] = []
    for body in bodies:
        content = f"{header}\n\n{body}".strip()
        if len(content) > 1:
            result.append((content, estimate_tokens(content)))
    return result


def concept_metadata(group: TopicGroup) -> dict[str, Any]:
    metadata: dict[str, Any] = {
        "dataset": "NCERT_Dataset",
        "rag_only": True,
        "original_subject": group.subject,
        "grade": group.grade,
        "topic": group.topic,
        "question_count": len(group.qa_pairs),
        "difficulties": dict(group.difficulties),
        "student_levels": dict(group.student_levels),
        "question_types": dict(group.question_types),
    }
    if group.prerequisites:
        metadata["prerequisites"] = group.prerequisites
    if group.average_minutes is not None:
        metadata["average_minutes"] = round(group.average_minutes, 1)
    return metadata


def concept_description(group: TopicGroup) -> str:
    if group.explanations:
        text = group.explanations[0]
        if len(text) > 1500:
            return text[:1497].rstrip() + "…"
        return text
    return (
        f"NCERT {group.subject} topic '{group.topic}' for Class {group.grade}, "
        f"with {len(group.qa_pairs)} question-answer pairs."
    )


async def upsert_concept(conn, group: TopicGroup) -> UUID:
    row = await conn.fetchrow(
        """
        insert into concepts (
          slug, title, subject, grade, chapter, description, difficulty, metadata
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8)
        on conflict (slug) do update set
          title = excluded.title,
          subject = excluded.subject,
          grade = excluded.grade,
          chapter = excluded.chapter,
          description = excluded.description,
          difficulty = excluded.difficulty,
          metadata = excluded.metadata
        returning id
        """,
        concept_slug(group),
        group.topic[:300],
        db_subject(group.subject),
        group.grade,
        f"NCERT Class {group.grade} · {group.subject}",
        concept_description(group),
        group.difficulty,
        concept_metadata(group),
    )
    assert row is not None
    return row["id"]


def vector_literal(values: list[float]) -> str:
    return "[" + ",".join(f"{value:.7f}" for value in values) + "]"


async def flush_batch(
    conn,
    llm: LLMClient,
    batch: list[ChunkSpec],
    *,
    allow_hash_embeddings: bool,
    stats: IngestStats,
    progress_every: int,
) -> None:
    if not batch:
        return
    result = await llm.embed([chunk.content for chunk in batch])
    if len(result.vectors) != len(batch):
        raise RuntimeError(
            f"embedding provider returned {len(result.vectors)} vectors for {len(batch)} chunks"
        )
    if result.degraded and not allow_hash_embeddings:
        raise RuntimeError(
            "embedding provider degraded to hash vectors; start Ollama/Gemini or pass "
            "--allow-hash-embeddings for a non-semantic smoke run"
        )

    rows = [
        (
            chunk.chunk_id,
            chunk.concept_id,
            SOURCE,
            f"Class {_grade_from_metadata(chunk.metadata)} · {chunk.metadata['original_subject']}",
            str(chunk.metadata["topic"])[:400],
            chunk.content,
            vector_literal(vector),
            result.model,
            {**chunk.metadata, "embedding_provider": result.model},
        )
        for chunk, vector in zip(batch, result.vectors, strict=True)
    ]

    async with conn.transaction():
        await conn.executemany(
            """
            insert into curriculum_chunks (
              id, concept_id, source, chapter, section, content,
              embedding, embedding_model, metadata
            )
            values ($1, $2, $3, $4, $5, $6, ($7)::extensions.vector, $8, $9)
            on conflict (id) do update set
              concept_id = excluded.concept_id,
              source = excluded.source,
              chapter = excluded.chapter,
              section = excluded.section,
              content = excluded.content,
              embedding = excluded.embedding,
              embedding_model = excluded.embedding_model,
              metadata = excluded.metadata
            """,
            rows,
        )

    stats.embedded += len(batch)
    stats.embedding_model = result.model
    if stats.embedded == len(batch) or stats.embedded % progress_every < len(batch):
        rate = stats.embedded / max(stats.elapsed, 0.001)
        logger.info(
            "embedded %s/%s chunks (%.1f%%) · %.1f chunks/s · model=%s",
            stats.embedded,
            stats.chunks,
            stats.embedded / max(stats.chunks, 1) * 100,
            rate,
            result.model,
        )


def _grade_from_metadata(metadata: dict[str, Any]) -> Any:
    return metadata.get("grade", "")


def _resolve_csv_path(raw: str) -> Path:
    return Path(raw).expanduser().resolve()


async def run(args: argparse.Namespace) -> int:
    csv_path = await asyncio.to_thread(_resolve_csv_path, args.csv)
    if not await asyncio.to_thread(csv_path.exists):
        raise FileNotFoundError(f"dataset not found: {csv_path}")

    subjects = {item.strip().casefold() for item in (args.subject or []) if item.strip()}
    grades = {int(item) for item in (args.grade or [])}
    groups = load_groups(csv_path, subjects=subjects, grades=grades)
    if args.limit_topics:
        groups = groups[: args.limit_topics]

    if not groups:
        logger.error("no topic groups matched the filters")
        return 1

    planned = 0
    for group in groups:
        planned += len(
            build_chunks(group, min_tokens=args.min_tokens, max_tokens=args.max_tokens)
        )
    logger.info(
        "loaded %s topic groups · %s chunks planned (target %s-%s tokens) from %s",
        len(groups),
        planned,
        args.min_tokens,
        args.max_tokens,
        csv_path,
    )

    if args.dry_run:
        sample = groups[0]
        sample_chunks = build_chunks(
            sample, min_tokens=args.min_tokens, max_tokens=args.max_tokens
        )
        logger.info(
            "dry run sample: %s / Class %s / %s -> %s chunk(s), token estimates %s",
            sample.subject,
            sample.grade,
            sample.topic,
            len(sample_chunks),
            [estimate_tokens(content) for content, _ in sample_chunks],
        )
        return 0

    settings = Settings(_env_file=(str(REPO_ROOT / ".env"), str(BACKEND_ROOT / ".env")))
    if not args.allow_hash_embeddings:
        settings.allow_hash_embeddings = False

    pool = await create_pool(settings)
    stats = IngestStats(groups=len(groups), chunks=planned)
    try:
        if not args.skip_migrations:
            await init_database(pool, settings)

        async with httpx.AsyncClient() as http:
            llm = LLMClient(settings, http)
            async with pool.acquire() as conn:
                batch: list[ChunkSpec] = []
                for index, group in enumerate(groups, start=1):
                    concept_id = await upsert_concept(conn, group)
                    metadata = concept_metadata(group)
                    topic_chunks = build_chunks(
                        group, min_tokens=args.min_tokens, max_tokens=args.max_tokens
                    )
                    total = len(topic_chunks)
                    for chunk_index, (content, tokens) in enumerate(topic_chunks, start=1):
                        batch.append(
                            ChunkSpec(
                                concept_id=concept_id,
                                chunk_id=uuid5(
                                    CHUNK_NAMESPACE, f"{concept_slug(group)}:{chunk_index}"
                                ),
                                content=content,
                                metadata={
                                    **metadata,
                                    "chunk_index": chunk_index,
                                    "chunk_total": total,
                                    "token_estimate": tokens,
                                },
                                token_estimate=tokens,
                            )
                        )
                        if len(batch) >= args.batch_size:
                            await flush_batch(
                                conn,
                                llm,
                                batch,
                                allow_hash_embeddings=args.allow_hash_embeddings,
                                stats=stats,
                                progress_every=args.progress_every,
                            )
                            batch = []
                    if index % args.progress_every_topics == 0:
                        logger.info(
                            "processed %s/%s topic groups · %s chunks embedded",
                            index,
                            len(groups),
                            stats.embedded,
                        )
                await flush_batch(
                    conn,
                    llm,
                    batch,
                    allow_hash_embeddings=args.allow_hash_embeddings,
                    stats=stats,
                    progress_every=args.progress_every,
                )
    finally:
        await pool.close()

    logger.info(
        "done: %s concepts / %s chunks ingested in %.1fs using %s",
        stats.groups,
        stats.embedded,
        stats.elapsed,
        stats.embedding_model,
    )
    return 0


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--csv", default=str(DEFAULT_CSV), help="path to NCERT_Dataset.csv")
    parser.add_argument("--batch-size", type=int, default=32, help="chunks per embedding request")
    parser.add_argument(
        "--limit-topics",
        type=int,
        default=None,
        help="only ingest the first N topic groups (useful for a smoke run)",
    )
    parser.add_argument(
        "--subject",
        action="append",
        default=None,
        help="case-insensitive exact subject filter; repeat for multiple subjects",
    )
    parser.add_argument(
        "--grade",
        action="append",
        default=None,
        help="grade filter; repeat for multiple grades (for example --grade 10)",
    )
    parser.add_argument("--min-tokens", type=int, default=500)
    parser.add_argument("--max-tokens", type=int, default=1000)
    parser.add_argument("--progress-every", type=int, default=1000)
    parser.add_argument("--progress-every-topics", type=int, default=500)
    parser.add_argument(
        "--allow-hash-embeddings",
        action="store_true",
        help="permit the deterministic hash fallback (not semantic; dev smoke only)",
    )
    parser.add_argument("--skip-migrations", action="store_true")
    parser.add_argument("--dry-run", action="store_true", help="parse and chunk without DB writes")
    return parser.parse_args()


def main() -> int:
    args = parse_args()
    try:
        return asyncio.run(run(args))
    except KeyboardInterrupt:
        return 130
    except Exception as exc:  # noqa: BLE001 - CLI surface
        logger.exception("NCERT ingestion failed: %s", exc)
        return 1


if __name__ == "__main__":
    sys.exit(main())
