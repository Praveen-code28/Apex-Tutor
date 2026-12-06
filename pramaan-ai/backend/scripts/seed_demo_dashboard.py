"""Seed Apex Tutor with demo learners, mastery history and receipt chains.

Run from the repository root once Postgres/Supabase is up::

    backend\\.venv\\Scripts\\python.exe backend\\scripts\\seed_demo_dashboard.py

or from ``backend/``::

    .venv\\Scripts\\python.exe scripts/seed_demo_dashboard.py

The script talks to Postgres over ``DATABASE_URL`` — the same raw asyncpg path
the API uses. A Supabase service-role key is not involved: it authorises
PostgREST and Storage, not a direct Postgres session, so the connection string
is the credential that matters here.

It is safe to re-run. Only the fixed demo learner IDs and names below are
deleted and rebuilt, and every migration is idempotent, so a rerun refreshes
the demo without touching another learner's rows.
"""

from __future__ import annotations

import argparse
import asyncio
import hashlib
import json
import logging
import random
import sys
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID, uuid5

import httpx

BACKEND_ROOT = Path(__file__).resolve().parents[1]
REPO_ROOT = BACKEND_ROOT.parent
for candidate in (BACKEND_ROOT, REPO_ROOT):
    if str(candidate) not in sys.path:
        sys.path.insert(0, str(candidate))

from app.config import Settings  # noqa: E402
from app.db import apply_migrations, create_pool, seed_if_empty  # noqa: E402
from app.services.llm import LLMClient  # noqa: E402
from app.services.receipts import RECEIPT_VERSION  # noqa: E402

logging.basicConfig(level=logging.INFO, format="%(levelname)s %(message)s")
logger = logging.getLogger("apex.seed")

SESSION_NAMESPACE = uuid5(UUID(int=0), "https://apex-tutor.local/demo-session")

# ── learners, concepts and trajectories ───────────────────────
# Grade 8 and 9 concepts are added here (originally the curated demo only had
# Class 10) so the second and third learners have an age-appropriate graph.
@dataclass(frozen=True)
class ConceptSpec:
    id: UUID
    slug: str
    title: str
    grade: int
    chapter: str
    description: str
    difficulty: float
    chunks: tuple[tuple[str, str], ...]


@dataclass(frozen=True)
class Track:
    slug: str
    start: float
    end: float
    count: int
    span_days: int


@dataclass(frozen=True)
class LearnerSpec:
    id: UUID
    name: str
    rng_seed: int
    tracks: tuple[Track, ...]
    receipt_slugs: tuple[str, ...]


DEMO_CONCEPTS = (
    ConceptSpec(
        id=UUID("11000000-0000-4000-8000-000000000001"),
        slug="rational_numbers",
        title="Rational Numbers",
        grade=8,
        chapter="Chapter 1",
        difficulty=0.35,
        description=(
            "Rational numbers as fractions p/q with a non-zero denominator, "
            "equivalent fractions, ordering on the number line, and the four "
            "operations on rational numbers."
        ),
        chunks=(
            (
                "Rational numbers on the number line",
                "A rational number is any number that can be written as p/q where p and q "
                "are integers and q is not zero. Equivalent fractions name the same point: "
                "1/2 = 2/4. To place a rational number on the number line, divide the unit "
                "interval into q equal parts and count p of them. Negative rational numbers "
                "sit to the left of zero, and their absolute value is the distance from zero.",
            ),
            (
                "Operations with rational numbers",
                "To add or subtract rational numbers, rewrite them with a common denominator, "
                "then combine the numerators. To multiply, multiply numerators and denominators; "
                "to divide, multiply by the reciprocal of the divisor. Reduce the result and "
                "keep the integer sign rules: a negative times a negative is positive.",
            ),
        ),
    ),
    ConceptSpec(
        id=UUID("11000000-0000-4000-8000-000000000002"),
        slug="linear_equations_one_variable",
        title="Linear Equations in One Variable",
        grade=8,
        chapter="Chapter 2",
        difficulty=0.42,
        description=(
            "Solving equations of the form ax + b = c by balancing both sides, "
            "including brackets and fractions, and checking the solution."
        ),
        chunks=(
            (
                "Balancing an equation",
                "An equation is a balance: whatever operation is applied to one side must be "
                "applied to the other. To solve ax + b = c, subtract b from both sides and "
                "then divide both sides by a. Simplify brackets first and clear fractions by "
                "multiplying every term by the least common denominator. Substitute the "
                "candidate value back into the original equation to check it.",
            ),
        ),
    ),
    ConceptSpec(
        id=UUID("11000000-0000-4000-8000-000000000003"),
        slug="squares_and_square_roots",
        title="Squares and Square Roots",
        grade=8,
        chapter="Chapter 6",
        difficulty=0.50,
        description=(
            "Perfect squares, properties of square numbers, and square roots found "
            "by prime factorisation or the long-division method."
        ),
        chunks=(
            (
                "Square roots by factorisation",
                "A perfect square is an integer n written as m x m. To find the square root of "
                "a perfect square, write its prime factorisation and pair identical factors; "
                "the square root is the product of one factor from each pair. For example, "
                "144 = 2^4 x 3^2, so sqrt(144) = 2^2 x 3 = 12. Square roots of non-perfect "
                "squares are irrational and can be estimated between two integers.",
            ),
        ),
    ),
    ConceptSpec(
        id=UUID("11000000-0000-4000-8000-000000000004"),
        slug="number_systems",
        title="Number Systems",
        grade=9,
        chapter="Chapter 1",
        difficulty=0.40,
        description=(
            "Natural, whole, integer, rational and irrational numbers, their decimal "
            "expansions, and the real numbers on the number line."
        ),
        chunks=(
            (
                "Rational and irrational numbers",
                "A rational number can be written as p/q with integers p and q, q not zero; "
                "its decimal expansion either terminates or repeats. An irrational number "
                "cannot be written this way, and its decimal expansion is non-terminating and "
                "non-repeating, as with sqrt(2) and pi. Together the rational and irrational "
                "numbers form the real numbers, and every real number has a point on the line.",
            ),
        ),
    ),
    ConceptSpec(
        id=UUID("11000000-0000-4000-8000-000000000005"),
        slug="polynomials_9",
        title="Polynomials",
        grade=9,
        chapter="Chapter 2",
        difficulty=0.46,
        description=(
            "Polynomials in one variable, degree, coefficients, the remainder theorem, "
            "and factorisation using algebraic identities."
        ),
        chunks=(
            (
                "Remainder theorem",
                "For a polynomial p(x) divided by a linear polynomial x - a, the remainder is "
                "p(a). This follows from writing p(x) = (x - a) q(x) + r, where r is a "
                "constant. If p(a) = 0 then x - a is a factor of p(x). The theorem turns a "
                "division problem into a substitution and is the basis of the factor theorem.",
            ),
        ),
    ),
)

LEARNERS = (
    LearnerSpec(
        id=UUID("21000000-0000-4000-8000-000000000001"),
        name="Rahul (Class 10)",
        rng_seed=101,
        tracks=(
            Track("quadratic_equations", 0.22, 0.95, 15, 44),
            Track("polynomials", 0.18, 0.88, 11, 38),
            Track("linear_equations", 0.25, 0.91, 12, 40),
            Track("trigonometry", 0.20, 0.84, 10, 32),
            Track("statistics", 0.30, 0.78, 8, 26),
            Track("probability", 0.27, 0.72, 7, 22),
        ),
        # Two receipts so the live chain shows prev_hash -> sha256.
        receipt_slugs=("quadratic_equations", "polynomials"),
    ),
    LearnerSpec(
        id=UUID("21000000-0000-4000-8000-000000000002"),
        name="Priya (Class 8)",
        rng_seed=202,
        tracks=(
            Track("rational_numbers", 0.20, 0.93, 13, 36),
            Track("linear_equations_one_variable", 0.24, 0.90, 12, 34),
            Track("squares_and_square_roots", 0.18, 0.86, 10, 28),
        ),
        receipt_slugs=("rational_numbers",),
    ),
    LearnerSpec(
        id=UUID("21000000-0000-4000-8000-000000000003"),
        name="Meera (Class 9)",
        rng_seed=303,
        tracks=(
            Track("number_systems", 0.20, 0.92, 12, 34),
            Track("polynomials_9", 0.22, 0.89, 11, 30),
        ),
        receipt_slugs=("number_systems",),
    ),
)

PRACTICE_KINDS = (
    "diagnostic",
    "practice",
    "practice",
    "hint",
    "practice",
    "transfer",
    "practice",
    "review",
    "teach_back",
    "practice",
    "transfer",
    "review",
    "teach_back",
    "practice",
    "transfer",
)


# ── pure planning helpers ─────────────────────────────────────
@dataclass(frozen=True)
class Attempt:
    at: datetime
    kind: str
    score: float
    correct: bool
    confidence: float
    brier: float
    mastery_before: float
    mastery_after: float
    duration_seconds: int
    rating: int
    hake_gain: float


@dataclass
class TrackPlan:
    slug: str
    attempts: list[Attempt]
    final_mastery: float
    lapses: int
    stability: float
    difficulty: float
    retrievability: float
    due_at: datetime
    transfer: float
    teachback: float


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, value))


def clamp_range(value: float, low: float, high: float) -> float:
    return max(low, min(high, value))


def mastery_curve(start: float, end: float, count: int, rng: random.Random) -> list[float]:
    """Ease-out progression with one realistic lapse in the middle."""
    if count <= 1:
        return [end]
    values: list[float] = []
    for index in range(count):
        t = index / (count - 1)
        eased = 1.0 - (1.0 - t) ** 1.55
        value = start + (end - start) * eased
        if 0 < index < count - 1:
            value += rng.uniform(-0.03, 0.03)
        values.append(clamp01(value))
    values[0] = start
    values[-1] = end
    if count >= 6:
        dip = 2 + rng.randrange(count - 4)
        values[dip] = clamp01(values[dip - 1] - rng.uniform(0.08, 0.14))
    return values


def plan_track(track: Track, rng: random.Random, end: datetime) -> TrackPlan:
    curve = mastery_curve(track.start, track.end, track.count, rng)
    span = timedelta(days=track.span_days)
    attempts: list[Attempt] = []
    before = max(0.02, track.start - 0.03)

    for index, after in enumerate(curve):
        offset = span * (track.count - 1 - index) / max(1, track.count - 1)
        at = end - offset
        score = round(clamp_range(11 + 87 * after + rng.uniform(-5, 5), 4, 100), 1)
        correct = score >= 55
        confidence = round(clamp01(after + rng.uniform(-0.15, 0.18)), 3)
        brier = round((confidence - (1.0 if correct else 0.0)) ** 2, 4)
        duration = int(rng.uniform(40, 90) + (1 - after) * rng.uniform(60, 160))
        rating = 4 if score >= 85 else 3 if score >= 70 else 2 if score >= 50 else 1
        gain = 0.0 if before >= 1 else (after - before) / (1 - before)
        attempts.append(
            Attempt(
                at=at,
                kind=PRACTICE_KINDS[min(index, len(PRACTICE_KINDS) - 1)],
                score=score,
                correct=correct,
                confidence=confidence,
                brier=brier,
                mastery_before=round(before, 4),
                mastery_after=round(after, 4),
                duration_seconds=duration,
                rating=rating,
                hake_gain=round(gain, 4),
            )
        )
        before = after

    final = attempts[-1].mastery_after
    lapses = sum(1 for item in attempts[1:] if item.mastery_after < item.mastery_before)
    stability = round(1.5 + 38.0 * final + rng.uniform(0, 2.5), 2)
    difficulty = round(clamp_range(8.8 - 6.9 * final + rng.uniform(-0.3, 0.3), 1.0, 10.0), 2)
    return TrackPlan(
        slug=track.slug,
        attempts=attempts,
        final_mastery=final,
        lapses=lapses,
        stability=stability,
        difficulty=difficulty,
        retrievability=round(clamp01(0.76 + 0.22 * final), 3),
        due_at=attempts[-1].at + timedelta(days=max(1, round(1 + 26 * final))),
        transfer=round(clamp_range(final + rng.uniform(-0.03, 0.06), 0.0, 0.99), 3),
        teachback=round(clamp_range(final + rng.uniform(-0.06, 0.03), 0.0, 0.99), 3),
    )


def build_plans(now: datetime) -> list[tuple[LearnerSpec, list[TrackPlan]]]:
    plans: list[tuple[LearnerSpec, list[TrackPlan]]] = []
    for position, learner in enumerate(LEARNERS):
        rng = random.Random(learner.rng_seed)
        end = now - timedelta(hours=4 + position * 11)
        plans.append((learner, [plan_track(track, rng, end) for track in learner.tracks]))
    return plans


def digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def vector_literal(values: list[float]) -> str:
    return "[" + ",".join(f"{value:.7f}" for value in values) + "]"


def first_name(display_name: str) -> str:
    return display_name.split(" ", 1)[0]


# ── database work ─────────────────────────────────────────────
async def demo_learner_ids(conn) -> list[UUID]:
    rows = await conn.fetch(
        """
        select id from learners
        where id = any($1::uuid[])
           or lower(btrim(display_name)) = any($2::text[])
        """,
        [learner.id for learner in LEARNERS],
        [learner.name.lower() for learner in LEARNERS],
    )
    return [row["id"] for row in rows]


async def wipe_demo_rows(conn, learner_ids: list[UUID]) -> None:
    if not learner_ids:
        return
    for table in ("receipts", "review_events", "attempt_logs", "assessments"):
        await conn.execute(f"delete from {table} where learner_id = any($1::uuid[])", learner_ids)
    await conn.execute(
        """
        delete from session_turns
        where session_id in (
          select id from learning_sessions where learner_id = any($1::uuid[])
        )
        """,
        learner_ids,
    )
    await conn.execute(
        "delete from learning_sessions where learner_id = any($1::uuid[])", learner_ids
    )
    await conn.execute(
        "delete from learner_concept_state where learner_id = any($1::uuid[])", learner_ids
    )
    await conn.execute("delete from learners where id = any($1::uuid[])", learner_ids)


async def upsert_concepts(conn) -> dict[str, UUID]:
    concept_ids: dict[str, UUID] = {}
    for spec in DEMO_CONCEPTS:
        row = await conn.fetchrow(
            """
            insert into concepts (
              id, slug, title, subject, grade, chapter, description, difficulty, metadata
            )
            values ($1, $2, $3, 'mathematics', $4, $5, $6, $7, $8::jsonb)
            on conflict (slug) do update set
              title = excluded.title,
              chapter = excluded.chapter,
              description = excluded.description,
              difficulty = excluded.difficulty
            returning id
            """,
            spec.id,
            spec.slug,
            spec.title,
            spec.grade,
            spec.chapter,
            spec.description,
            spec.difficulty,
            {"demo": True, "seeded": True},
        )
        assert row is not None
        concept_ids[spec.slug] = row["id"]

    wanted = sorted({track.slug for learner in LEARNERS for track in learner.tracks})
    rows = await conn.fetch("select id, slug from concepts where slug = any($1::text[])", wanted)
    concept_ids.update({row["slug"]: row["id"] for row in rows})

    missing = sorted(set(wanted) - set(concept_ids))
    if missing:
        raise RuntimeError(f"missing concept slugs: {', '.join(missing)}")

    edges = (
        ("rational_numbers", "linear_equations_one_variable", 0.80),
        ("number_systems", "polynomials_9", 0.80),
    )
    for prerequisite, dependent, weight in edges:
        await conn.execute(
            """
            insert into concept_edges (prerequisite_id, dependent_id, weight)
            values ($1, $2, $3)
            on conflict do nothing
            """,
            concept_ids[prerequisite],
            concept_ids[dependent],
            weight,
        )
    return concept_ids


async def ensure_demo_chunks(conn, concept_ids: dict[str, UUID]) -> list[tuple[UUID, str]]:
    """Insert the small curated chunk set; return (chunk_id, content) to embed."""
    for spec in DEMO_CONCEPTS:
        concept_id = concept_ids[spec.slug]
        for section, content in spec.chunks:
            await conn.execute(
                """
                insert into curriculum_chunks (
                  concept_id, source, chapter, section, content, metadata
                )
                select $1, $2, $3, $4, $5, $6::jsonb
                where not exists (
                  select 1 from curriculum_chunks where concept_id = $1 and section = $4
                )
                """,
                concept_id,
                f"NCERT Class {spec.grade} Mathematics",
                spec.chapter,
                section,
                content,
                {"board": "NCERT", "grade": spec.grade, "language": "en", "seeded": True},
            )

    demo_ids = [concept_ids[spec.slug] for spec in DEMO_CONCEPTS]
    rows = await conn.fetch(
        """
        select id, content from curriculum_chunks
        where concept_id = any($1::uuid[]) and embedding is null
        order by concept_id, section
        """,
        demo_ids,
    )
    return [(row["id"], row["content"]) for row in rows]


async def seed_learner(conn, learner: LearnerSpec, plans: list[TrackPlan]) -> None:
    attempts = [attempt for plan in plans for attempt in plan.attempts]
    mean_brier = sum(item.brier for item in attempts) / len(attempts)
    await conn.execute(
        """
        insert into learners (id, display_name, language, brier_score, brier_n)
        values ($1, $2, 'en-US', $3, $4)
        """,
        learner.id,
        learner.name,
        round(mean_brier, 4),
        len(attempts),
    )


async def seed_track(
    conn,
    learner: LearnerSpec,
    plan: TrackPlan,
    concept_ids: dict[str, UUID],
    concept_rows: dict[str, dict],
) -> tuple[UUID, UUID]:
    concept = concept_rows[plan.slug]
    concept_id = concept_ids[plan.slug]
    session_id = uuid5(SESSION_NAMESPACE, f"{learner.id}/{plan.slug}")

    await conn.execute(
        """
        insert into learning_sessions (id, learner_id, concept_id, status, mode, language)
        values ($1, $2, $3, 'active', 'guided', 'en-US')
        """,
        session_id,
        learner.id,
        concept_id,
    )

    percent = round(plan.final_mastery * 100)
    welcome = (
        f"Welcome back, {first_name(learner.name)}. You are at {percent}% mastery on "
        f"{concept['title']} after {len(plan.attempts)} logged attempts. I will keep the "
        "next step small: explain the first move in your own words, then I will give you a "
        "transfer task."
    )
    turns = (
        (
            "assistant",
            "tutor",
            welcome,
            {"seeded": True, "phase": "welcome"},
        ),
        (
            "learner",
            None,
            "I will start with the step I remember and check it as I go.",
            {"seeded": True, "confidence": round(plan.attempts[-1].confidence, 3)},
        ),
        (
            "assistant",
            "tutor",
            "Good. Name the first step, then apply it to one example. I will check the "
            "reasoning, not just the answer.",
            {"seeded": True, "phase": "prompt"},
        ),
    )
    for role, agent, content, metadata in turns:
        await conn.execute(
            "select * from append_session_turn($1, $2, $3, $4, $5::jsonb)",
            session_id,
            role,
            agent,
            content,
            metadata,
        )

    await conn.executemany(
        """
        insert into attempt_logs (
          learner_id, concept_id, session_id, attempt_no, kind, correct, score,
          confidence, brier, mastery_before, mastery_after, duration_seconds,
          metadata, created_at
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)
        """,
        [
            (
                learner.id,
                concept_id,
                session_id,
                index,
                attempt.kind,
                attempt.correct,
                attempt.score,
                attempt.confidence,
                attempt.brier,
                attempt.mastery_before,
                attempt.mastery_after,
                attempt.duration_seconds,
                {
                    "seeded": True,
                    "source": "dashboard-seed",
                    "hake_gain": attempt.hake_gain,
                },
                attempt.at,
            )
            for index, attempt in enumerate(plan.attempts, start=1)
        ],
    )

    await conn.executemany(
        """
        insert into review_events (
          learner_id, concept_id, session_id, rating, p_known_prior,
          p_known_posterior, stability, difficulty, retrievability,
          composite_mastery, hake_gain, brier, payload, created_at
        )
        values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13::jsonb, $14)
        """,
        [
            (
                learner.id,
                concept_id,
                session_id,
                attempt.rating,
                attempt.mastery_before,
                attempt.mastery_after,
                plan.stability,
                plan.difficulty,
                plan.retrievability,
                attempt.mastery_after,
                attempt.hake_gain,
                attempt.brier,
                {"seeded": True, "kind": attempt.kind},
                attempt.at,
            )
            for attempt in plan.attempts
        ],
    )

    await conn.execute(
        """
        insert into learner_concept_state (
          learner_id, concept_id, p_known, stability, difficulty, retrievability,
          fsrs_state, fsrs_step, fsrs_due, last_review, reps, lapses,
          transfer_score, teachback_score, composite_mastery, confidence_last, brier_last
        )
        values ($1, $2, $3, $4, $5, $6, $7, 0, $8, $9, $10, $11, $12, $13, $14, $15, $16)
        """,
        learner.id,
        concept_id,
        plan.final_mastery,
        plan.stability,
        plan.difficulty,
        plan.retrievability,
        3 if len(plan.attempts) >= 5 else 2,
        plan.due_at,
        plan.attempts[-1].at,
        len(plan.attempts),
        plan.lapses,
        plan.transfer,
        plan.teachback,
        plan.final_mastery,
        plan.attempts[-1].confidence,
        plan.attempts[-1].brier,
    )

    score = round(plan.final_mastery * 100, 1)
    prompt = (
        f"Explain {concept['title']} to a Novice AI peer in your own words. "
        "Include one worked example and one common mistake to avoid."
    )
    response = (
        f"{concept['title']} means {concept['description']} A worked example is the "
        "quickest check: pick a small case, apply each rule in order, and verify the "
        "result. The common mistake is skipping that check, so I always substitute the "
        "value back before I trust it."
    )
    rubric = {
        "accuracy": min(100, score + 0.5),
        "reasoning": min(100, score + 1.0),
        "transfer": max(0, score - 2.0),
        "clarity": min(100, score + 2.0),
    }
    feedback = (
        f"You explained {concept['title']} clearly and connected the rule to an example. "
        "Next, add one sentence about why the rule works, not only how to use it."
    )
    row = await conn.fetchrow(
        """
        insert into assessments (
          session_id, learner_id, concept_id, kind, prompt, response, score, rubric,
          feedback, confidence, brier, created_at, graded_at
        )
        values ($1, $2, $3, 'teach_back', $4, $5, $6, $7::jsonb, $8, $9, $10, $11, $11)
        returning id
        """,
        session_id,
        learner.id,
        concept_id,
        prompt,
        response,
        score,
        rubric,
        feedback,
        plan.attempts[-1].confidence,
        plan.attempts[-1].brier,
        min(plan.attempts[-1].at + timedelta(minutes=8), datetime.now(UTC)),
    )
    assert row is not None
    return session_id, row["id"]


async def mint_demo_receipt(
    conn,
    *,
    learner: LearnerSpec,
    plan: TrackPlan,
    concept: dict,
    session_id: UUID,
    assessment_id: UUID,
    chunks: list[dict],
    issued_at: datetime,
) -> None:
    attempts = plan.attempts
    transcript = (
        f"assistant:{concept['title']} checkpoint\n"
        f"learner:{'correct' if attempts[-1].correct else 'incorrect'} "
        f"at {attempts[-1].score:.1f}%"
    )
    payload = {
        "version": RECEIPT_VERSION,
        "issued_at": issued_at.isoformat(),
        "assessment_id": str(assessment_id),
        "session_id": str(session_id),
        "learner": {
            "id": str(learner.id),
            "display_name": learner.name,
            "language": "en-US",
        },
        "concept": {
            "id": str(concept["id"]),
            "slug": concept["slug"],
            "title": concept["title"],
            "subject": concept["subject"],
            "grade": concept["grade"],
            "chapter": concept["chapter"],
        },
        "evidence": {
            "kind": "teach_back",
            "prompt_sha256": digest(
                f"Explain {concept['title']} to a Novice AI peer in your own words. "
                "Include one worked example and one common mistake to avoid."
            ),
            "response_sha256": digest(f"seed-response:{learner.id}/{plan.slug}"),
            "score": attempts[-1].score,
            "rubric": {
                "accuracy": attempts[-1].score,
                "reasoning": attempts[-1].score,
                "transfer": max(0.0, attempts[-1].score - 2),
                "clarity": min(100.0, attempts[-1].score + 2),
            },
            "feedback": "Seeded demo evidence: clear explanation with one worked example.",
            "confidence": attempts[-1].confidence,
            "brier": attempts[-1].brier,
        },
        "mastery": {
            "before": attempts[0].mastery_before,
            "after": plan.final_mastery,
            "p_known": plan.final_mastery,
            "stability": plan.stability,
            "difficulty": plan.difficulty,
            "retrievability": plan.retrievability,
            "next_review": plan.due_at.isoformat(),
        },
        "analytics": {
            "hake_gain": attempts[-1].hake_gain,
            "bkt_prior": attempts[0].mastery_before,
            "bkt_posterior": plan.final_mastery,
            "rating": attempts[-1].rating,
            "lapsed": plan.lapses > 0,
        },
        "curriculum": [
            {"section": chunk["section"], "content": chunk["content"][:240]}
            for chunk in chunks[:2]
        ],
        "agent_trace": {
            "turn_count": 3,
            "transcript_sha256": digest(transcript),
            "agents": ["tutor", "assessment", "analytics"],
        },
    }
    canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
    await conn.fetchrow(
        "select * from append_learning_receipt($1::uuid, $2::uuid, $3::jsonb, $4::text)",
        session_id,
        learner.id,
        payload,
        canonical,
    )


async def embed_chunks(
    pool, settings: Settings, targets: list[tuple[UUID, str]]
) -> int:
    if not targets:
        return 0
    http = httpx.AsyncClient()
    try:
        llm = LLMClient(settings, http)
        result = await llm.embed([content for _, content in targets])
        if result.degraded:
            logger.warning(
                "Ollama embeddings unavailable (%s); demo chunks keep NULL embeddings",
                result.model,
            )
            return 0
        updated = 0
        async with pool.acquire() as conn:
            for (chunk_id, _), vector in zip(targets, result.vectors, strict=True):
                await conn.execute(
                    """
                    update curriculum_chunks
                    set embedding = $2::vector, embedding_model = $3
                    where id = $1
                    """,
                    chunk_id,
                    vector_literal(vector),
                    result.model,
                )
                updated += 1
        return updated
    except Exception as exc:  # seeding must not fail when Ollama is down
        logger.warning("skipping demo embeddings: %s", exc)
        return 0
    finally:
        await http.aclose()


async def run(args: argparse.Namespace) -> int:
    settings = Settings()
    if args.database_url:
        settings = settings.model_copy(update={"database_url": args.database_url})

    pool = await create_pool(settings)
    try:
        if args.verify_only:
            return await verify_only(pool)

        await apply_migrations(pool, settings.migrations_dir)
        await seed_if_empty(pool, settings.seed_file)

        now = datetime.now(UTC).replace(microsecond=0)
        plans = build_plans(now)
        chunk_targets: list[tuple[UUID, str]] = []

        async with pool.acquire() as conn, conn.transaction():
            existing = await demo_learner_ids(conn)
            await wipe_demo_rows(conn, existing)

            concept_ids = await upsert_concepts(conn)
            chunk_targets = await ensure_demo_chunks(conn, concept_ids)
            concept_rows = {
                row["slug"]: dict(row)
                for row in await conn.fetch(
                    "select * from concepts where slug = any($1::text[])",
                    [plan.slug for _, learner_plans in plans for plan in learner_plans],
                )
            }

            sessions: dict[tuple[UUID, str], UUID] = {}
            assessments: dict[tuple[UUID, str], UUID] = {}

            for learner, learner_plans in plans:
                await seed_learner(conn, learner, learner_plans)
                for plan in learner_plans:
                    session_id, assessment_id = await seed_track(
                        conn, learner, plan, concept_ids, concept_rows
                    )
                    sessions[(learner.id, plan.slug)] = session_id
                    assessments[(learner.id, plan.slug)] = assessment_id

            for learner, learner_plans in plans:
                for plan in learner_plans:
                    if plan.slug not in learner.receipt_slugs:
                        continue
                    chunks = await conn.fetch(
                        """
                        select section, content from curriculum_chunks
                        where concept_id = $1
                        order by created_at, section
                        limit 2
                        """,
                        concept_ids[plan.slug],
                    )
                    await mint_demo_receipt(
                        conn,
                        learner=learner,
                        plan=plan,
                        concept=concept_rows[plan.slug],
                        session_id=sessions[(learner.id, plan.slug)],
                        assessment_id=assessments[(learner.id, plan.slug)],
                        chunks=[dict(row) for row in chunks],
                        issued_at=now,
                    )

        if chunk_targets and not args.skip_embeddings:
            embedded = await embed_chunks(pool, settings, chunk_targets)
            logger.info("embedded %s/%s demo chunks", embedded, len(chunk_targets))

        return await report(pool)
    finally:
        await pool.close()


async def report(pool) -> int:
    learner_ids = [learner.id for learner in LEARNERS]
    async with pool.acquire() as conn:
        counts = await conn.fetchrow(
            """
            select
              (select count(*) from learners where id = any($1::uuid[])) as learners,
              (select count(*) from attempt_logs where learner_id = any($1::uuid[]))
                as attempts,
              (select count(*) from review_events where learner_id = any($1::uuid[]))
                as reviews,
              (select count(*) from receipts where learner_id = any($1::uuid[])) as receipts,
              (select count(*) from learning_sessions where learner_id = any($1::uuid[]))
                as sessions
            """,
            learner_ids,
        )
        assert counts is not None
        logger.info(
            "seeded %s learners, %s sessions, %s attempts, %s reviews, %s receipts",
            counts["learners"],
            counts["sessions"],
            counts["attempts"],
            counts["reviews"],
            counts["receipts"],
        )

        ok = True
        for learner in LEARNERS:
            chain = await conn.fetch("select * from verify_receipt_chain($1)", learner.id)
            valid = bool(chain) and all(bool(row["valid"]) for row in chain)
            ok = ok and valid
            logger.info(
                "%-18s latest mastery %.0f%%  receipt chain: %s (%s receipt rows)",
                learner.name,
                await latest_mastery(conn, learner.id) * 100,
                "valid" if valid else "INVALID",
                len(chain),
            )
        if not ok:
            logger.error("receipt chain verification failed")
            return 1

        rows = await conn.fetch(
            """
            select l.display_name, c.title, s.composite_mastery, s.reps
            from learner_concept_state s
            join learners l on l.id = s.learner_id
            join concepts c on c.id = s.concept_id
            where l.id = any($1::uuid[])
            order by l.display_name, s.composite_mastery desc
            """,
            learner_ids,
        )
        for row in rows:
            logger.info(
                "  %-18s %-26s %3.0f%%  (%s attempts)",
                row["display_name"],
                row["title"],
                row["composite_mastery"] * 100,
                row["reps"],
            )
    return 0


async def latest_mastery(conn, learner_id: UUID) -> float:
    value = await conn.fetchval(
        "select max(composite_mastery) from learner_concept_state where learner_id = $1",
        learner_id,
    )
    return float(value or 0.0)


async def verify_only(pool) -> int:
    async with pool.acquire() as conn:
        rows = await conn.fetch(
            """
            select id, display_name from learners
            where id = any($1::uuid[]) or lower(btrim(display_name)) = any($2::text[])
            """,
            [learner.id for learner in LEARNERS],
            [learner.name.lower() for learner in LEARNERS],
        )
        if not rows:
            logger.error("no demo learners found; run without --verify-only first")
            return 1
        ok = True
        for row in rows:
            chain = await conn.fetch("select * from verify_receipt_chain($1)", row["id"])
            valid = bool(chain) and all(bool(item["valid"]) for item in chain)
            ok = ok and valid
            logger.info(
                "%s: %s receipt rows, chain %s",
                row["display_name"],
                len(chain),
                "valid" if valid else "INVALID",
            )
        return 0 if ok else 1


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument(
        "--database-url",
        help="override DATABASE_URL (default: the value from the environment/.env)",
    )
    parser.add_argument(
        "--skip-embeddings",
        action="store_true",
        help="do not try to embed the small curated chunk set through Ollama",
    )
    parser.add_argument(
        "--verify-only",
        action="store_true",
        help="only verify the stored receipt chains, do not write anything",
    )
    return parser.parse_args()


def main() -> int:
    return asyncio.run(run(parse_args()))


if __name__ == "__main__":
    raise SystemExit(main())
