from __future__ import annotations

import json
from datetime import datetime
from typing import Any
from uuid import UUID

import asyncpg

from app.schemas import (
    DEFAULT_LANGUAGE,
    AssessmentCreate,
    ConceptOut,
    GraphEdgeOut,
    GraphNodeOut,
    GraphOut,
    LearnerOut,
    MasteryOut,
    SessionDetailOut,
    SessionOut,
    TurnOut,
)


def _mastery(row: asyncpg.Record | None) -> MasteryOut:
    if row is None or row["p_known"] is None:
        return MasteryOut()
    return MasteryOut(
        p_known=float(row["p_known"]),
        composite=float(row["composite_mastery"]),
        stability=float(row["stability"]),
        difficulty=float(row["difficulty"]),
        retrievability=float(row["retrievability"]),
        due_at=row["fsrs_due"],
        last_review=row["last_review"],
        reps=row["reps"],
        lapses=row["lapses"],
        transfer=row["transfer_score"],
        teachback=row["teachback_score"],
        brier=row["brier_last"],
        confidence=row["confidence_last"],
        state=row["fsrs_state"],
    )


def _concept(row: asyncpg.Record) -> ConceptOut:
    return ConceptOut(
        id=row["concept_id"],
        slug=row["slug"],
        title=row["title"],
        subject=row["subject"],
        grade=row["grade"],
        chapter=row["chapter"],
        description=row["description"],
        difficulty=float(row["concept_difficulty"]),
    )


def _learner(row: asyncpg.Record) -> LearnerOut:
    return LearnerOut(
        id=row["learner_id"],
        display_name=row["display_name"],
        language=row["language"],
        brier_score=float(row["brier_score"]),
        brier_n=row["brier_n"],
    )


def _session(row: asyncpg.Record) -> SessionOut:
    return SessionOut(
        id=row["session_id"],
        status=row["status"],
        mode=row["session_mode"],
        language=row["session_language"],
        created_at=row["session_created_at"],
        learner=_learner(row),
        concept=_concept(row),
        mastery=_mastery(row),
    )


class Repository:
    def __init__(self, pool: asyncpg.Pool) -> None:
        self.pool = pool

    # ── health ────────────────────────────────────────────────
    async def ping(self) -> bool:
        try:
            async with self.pool.acquire() as conn:
                return bool(await conn.fetchval("select 1"))
        except Exception:
            return False

    # ── learners & concepts ───────────────────────────────────
    async def get_or_create_learner(self, display_name: str) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                insert into learners (display_name, language)
                values ($1, $2)
                on conflict do nothing
                returning *
                """,
                display_name.strip(),
                DEFAULT_LANGUAGE,
            )
            if row is None:
                row = await conn.fetchrow(
                    """
                    select * from learners
                    where lower(btrim(display_name)) = lower(btrim($1))
                    """,
                    display_name,
                )
        if row is None:  # pragma: no cover - unique index race
            raise LookupError("could not create learner")
        return dict(row)

    async def get_learner(self, learner_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow("select * from learners where id = $1", learner_id)
        return dict(row) if row else None

    async def get_concept_by_slug(self, slug: str) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow("select * from concepts where slug = $1", slug)
        return dict(row) if row else None

    async def get_concept(self, concept_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow("select * from concepts where id = $1", concept_id)
        return dict(row) if row else None

    async def list_concepts(self) -> list[dict[str, Any]]:
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                """
                select * from concepts
                where metadata->>'rag_only' is distinct from 'true'
                order by grade, chapter nulls last, title
                """
            )
        return [dict(row) for row in rows]

    # ── sessions ──────────────────────────────────────────────
    async def create_session(
        self,
        learner_id: UUID,
        concept_id: UUID,
        mode: str,
    ) -> SessionOut:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                insert into learning_sessions (learner_id, concept_id, language, mode)
                values ($1, $2, $3, $4)
                returning id
                """,
                learner_id,
                concept_id,
                DEFAULT_LANGUAGE,
                mode,
            )
        assert row is not None
        session = await self.get_session(row["id"])
        assert session is not None
        return session

    async def get_session(self, session_id: UUID) -> SessionOut | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select
                  s.id as session_id, s.status, s.mode as session_mode,
                  s.language as session_language, s.created_at as session_created_at,
                  l.id as learner_id, l.display_name, l.language, l.brier_score, l.brier_n,
                  c.id as concept_id, c.slug, c.title, c.subject, c.grade, c.chapter,
                  c.description, c.difficulty as concept_difficulty,
                  st.p_known, st.composite_mastery, st.stability, st.difficulty,
                  st.retrievability, st.fsrs_due, st.last_review, st.reps, st.lapses,
                  st.transfer_score, st.teachback_score, st.brier_last, st.confidence_last,
                  st.fsrs_state
                from learning_sessions s
                join learners l on l.id = s.learner_id
                join concepts c on c.id = s.concept_id
                left join learner_concept_state st
                  on st.learner_id = s.learner_id and st.concept_id = s.concept_id
                where s.id = $1
                """,
                session_id,
            )
        return _session(row) if row else None

    async def get_session_detail(self, session_id: UUID) -> SessionDetailOut | None:
        session = await self.get_session(session_id)
        if session is None:
            return None
        turns = await self.list_turns(session_id)
        return SessionDetailOut(**session.model_dump(), turns=turns)

    async def list_turns(self, session_id: UUID) -> list[TurnOut]:
        async with self.pool.acquire() as conn:
            rows = await conn.fetch(
                "select * from session_turns where session_id = $1 order by seq asc",
                session_id,
            )
        return [
            TurnOut(
                id=row["id"],
                seq=row["seq"],
                role=row["role"],
                agent=row["agent"],
                content=row["content"],
                metadata=row["metadata"] or {},
                created_at=row["created_at"],
            )
            for row in rows
        ]

    async def append_turn(
        self,
        session_id: UUID,
        role: str,
        agent: str | None,
        content: str,
        metadata: dict[str, Any] | None = None,
    ) -> TurnOut:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                "select * from append_session_turn($1, $2, $3, $4, $5)",
                session_id,
                role,
                agent,
                content,
                metadata or {},
            )
        assert row is not None
        return TurnOut(
            id=row["id"],
            seq=row["seq"],
            role=row["role"],
            agent=row["agent"],
            content=row["content"],
            metadata=row["metadata"] or {},
            created_at=row["created_at"],
        )

    async def set_session_status(self, session_id: UUID, status: str) -> None:
        async with self.pool.acquire() as conn:
            await conn.execute(
                "update learning_sessions set status = $2 where id = $1",
                session_id,
                status,
            )

    async def set_graph_state(self, session_id: UUID, state: dict[str, Any]) -> None:
        async with self.pool.acquire() as conn:
            await conn.execute(
                "update learning_sessions set graph_state = $2 where id = $1",
                session_id,
                state,
            )

    # ── knowledge state ───────────────────────────────────────
    async def get_state(self, learner_id: UUID, concept_id: UUID) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select * from learner_concept_state
                where learner_id = $1 and concept_id = $2
                """,
                learner_id,
                concept_id,
            )
            if row is None:
                await conn.execute(
                    """
                    insert into learner_concept_state (learner_id, concept_id)
                    values ($1, $2) on conflict do nothing
                    """,
                    learner_id,
                    concept_id,
                )
                row = await conn.fetchrow(
                    """
                    select * from learner_concept_state
                    where learner_id = $1 and concept_id = $2
                    """,
                    learner_id,
                    concept_id,
                )
        assert row is not None
        return {
            "p_known": float(row["p_known"]),
            "p_transit": float(row["p_transit"]),
            "p_slip": float(row["p_slip"]),
            "p_guess": float(row["p_guess"]),
            "stability": float(row["stability"]),
            "difficulty": float(row["difficulty"]),
            "retrievability": float(row["retrievability"]),
            "fsrs_state": int(row["fsrs_state"]),
            "fsrs_step": int(row["fsrs_step"]),
            "fsrs_due": row["fsrs_due"],
            "last_review": row["last_review"],
            "reps": int(row["reps"]),
            "lapses": int(row["lapses"]),
            "transfer_score": row["transfer_score"],
            "teachback_score": row["teachback_score"],
            "composite_mastery": float(row["composite_mastery"]),
            "confidence_last": row["confidence_last"],
            "brier_last": row["brier_last"],
        }

    async def graph_for_learner(
        self,
        learner_id: UUID,
        current_concept_id: UUID,
    ) -> GraphOut:
        async with self.pool.acquire() as conn:
            nodes = await conn.fetch(
                """
                select c.id, c.slug, c.title, c.subject, c.chapter, c.description,
                       c.difficulty,
                       coalesce(s.composite_mastery, 0) as mastery,
                       coalesce(s.p_known, 0.3) as p_known
                from concepts c
                left join learner_concept_state s
                  on s.concept_id = c.id and s.learner_id = $1
                where c.metadata->>'rag_only' is distinct from 'true'
                   or c.id = $2
                order by c.chapter nulls last, c.title
                """,
                learner_id,
                current_concept_id,
            )
            edges = await conn.fetch(
                """
                select e.prerequisite_id, e.dependent_id, e.weight
                from concept_edges e
                join concepts pc on pc.id = e.prerequisite_id
                join concepts dc on dc.id = e.dependent_id
                where (pc.metadata->>'rag_only' is distinct from 'true' or pc.id = $1)
                  and (dc.metadata->>'rag_only' is distinct from 'true' or dc.id = $1)
                """,
                current_concept_id,
            )

        mastery_by_id = {row["id"]: float(row["mastery"]) for row in nodes}
        prereqs: dict[UUID, list[UUID]] = {}
        for edge in edges:
            prereqs.setdefault(edge["dependent_id"], []).append(edge["prerequisite_id"])

        out_nodes: list[GraphNodeOut] = []
        for row in nodes:
            incoming = prereqs.get(row["id"], [])
            prereq_met = all(mastery_by_id.get(pid, 0) >= 0.55 for pid in incoming)
            mastery = float(row["mastery"])
            is_current = row["id"] == current_concept_id
            if is_current:
                status = "current"
            elif mastery >= 0.75:
                status = "mastered"
            elif not prereq_met:
                status = "locked"
            elif mastery > 0.05:
                status = "learning"
            else:
                status = "available"
            out_nodes.append(
                GraphNodeOut(
                    id=row["id"],
                    slug=row["slug"],
                    title=row["title"],
                    subject=row["subject"],
                    chapter=row["chapter"],
                    description=row["description"],
                    difficulty=float(row["difficulty"]),
                    mastery=mastery,
                    p_known=float(row["p_known"]),
                    status=status,
                    is_current=is_current,
                    prereq_met=prereq_met,
                )
            )

        out_edges = [
            GraphEdgeOut(
                id=f"{edge['prerequisite_id']}:{edge['dependent_id']}",
                source=edge["prerequisite_id"],
                target=edge["dependent_id"],
                weight=float(edge["weight"]),
            )
            for edge in edges
        ]
        return GraphOut(nodes=out_nodes, edges=out_edges)

    # ── curriculum retrieval ──────────────────────────────────
    async def retrieve_chunks(
        self,
        concept_id: UUID,
        query: str,
        embedding: list[float] | None,
        limit: int = 5,
    ) -> list[dict[str, Any]]:
        async with self.pool.acquire() as conn:
            if embedding:
                literal = "[" + ",".join(f"{value:.7f}" for value in embedding) + "]"
                rows = await conn.fetch(
                    """
                    select * from match_curriculum_chunks(($1)::extensions.vector, $2, $3, $4)
                    """,
                    literal,
                    concept_id,
                    limit,
                    0.05,
                )
                if rows:
                    return [dict(row) for row in rows]

            if query.strip():
                rows = await conn.fetch(
                    """
                    with scope as (
                      select $1::uuid as concept_id
                      union
                      select concept_id from concept_prerequisites($1::uuid)
                    )
                    select c.id as chunk_id, c.concept_id, c.source, c.chapter, c.section,
                           c.content,
                           ts_rank(c.tsv, plainto_tsquery('simple', $2)) as similarity
                    from curriculum_chunks c
                    join scope on scope.concept_id = c.concept_id
                    where c.tsv @@ plainto_tsquery('simple', $2)
                    order by (c.concept_id = $1::uuid) desc, similarity desc
                    limit $3
                    """,
                    concept_id,
                    query,
                    limit,
                )
            else:
                rows = await conn.fetch(
                    """
                    select id as chunk_id, concept_id, source, chapter, section, content,
                           0.0::double precision as similarity
                    from curriculum_chunks
                    where concept_id = $1
                    order by created_at
                    limit $2
                    """,
                    concept_id,
                    limit,
                )
                if not rows:
                    rows = await conn.fetch(
                        """
                        select id as chunk_id, concept_id, source, chapter, section, content,
                               0.0::double precision as similarity
                        from curriculum_chunks
                        order by created_at
                        limit $1
                        """,
                        limit,
                    )
        return [dict(row) for row in rows]

    # ── assessments ───────────────────────────────────────────
    async def create_assessment(
        self,
        session_id: UUID,
        learner_id: UUID,
        concept_id: UUID,
        payload: AssessmentCreate,
        prompt: str,
    ) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                insert into assessments (session_id, learner_id, concept_id, kind, prompt)
                values ($1, $2, $3, $4, $5)
                returning *
                """,
                session_id,
                learner_id,
                concept_id,
                payload.kind,
                prompt,
            )
        assert row is not None
        return dict(row)

    async def get_assessment(self, assessment_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow("select * from assessments where id = $1", assessment_id)
        return dict(row) if row else None

    async def save_assessment_grade(
        self,
        assessment_id: UUID,
        response: str,
        score: float,
        rubric: dict[str, Any],
        feedback: str,
        confidence: float,
        brier: float,
    ) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                update assessments
                set response = $2, score = $3, rubric = $4, feedback = $5,
                    confidence = $6, brier = $7, graded_at = now()
                where id = $1
                returning *
                """,
                assessment_id,
                response,
                score,
                rubric,
                feedback,
                confidence,
                brier,
            )
        assert row is not None
        return dict(row)

    async def latest_assessment(self, session_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select * from assessments
                where session_id = $1 and graded_at is not null
                order by graded_at desc limit 1
                """,
                session_id,
            )
        return dict(row) if row else None

    # ── review projection ─────────────────────────────────────
    async def apply_review(
        self,
        *,
        learner_id: UUID,
        concept_id: UUID,
        session_id: UUID,
        assessment_id: UUID | None,
        p_known: float,
        stability: float,
        difficulty: float,
        retrievability: float,
        fsrs_state: int,
        fsrs_step: int,
        fsrs_due: datetime | None,
        last_review: datetime | None,
        rating: int,
        lapsed: bool,
        transfer: float | None,
        teachback: float | None,
        composite: float,
        brier: float | None,
        confidence: float | None,
        hake_gain: float | None,
        payload: dict[str, Any] | None = None,
    ) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select * from apply_learning_review(
                  $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                  $15, $16, $17, $18, $19, $20, $21
                )
                """,
                learner_id,
                concept_id,
                session_id,
                assessment_id,
                p_known,
                stability,
                difficulty,
                retrievability,
                fsrs_state,
                fsrs_step,
                fsrs_due,
                last_review,
                rating,
                lapsed,
                transfer,
                teachback,
                composite,
                brier,
                confidence,
                hake_gain,
                payload or {},
            )
        assert row is not None
        return dict(row)

    # ── receipts ──────────────────────────────────────────────
    async def append_receipt(
        self,
        session_id: UUID,
        learner_id: UUID,
        payload: dict[str, Any],
        canonical: str,
    ) -> dict[str, Any]:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                "select * from append_learning_receipt($1, $2, $3, $4)",
                session_id,
                learner_id,
                payload,
                canonical,
            )
        assert row is not None
        return dict(row)

    async def get_receipt(self, receipt_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select r.*, s.concept_id, l.display_name, l.language, l.brier_score, l.brier_n,
                       c.slug, c.title, c.subject, c.grade, c.chapter, c.description,
                       c.difficulty as concept_difficulty
                from receipts r
                join learning_sessions s on s.id = r.session_id
                join learners l on l.id = r.learner_id
                join concepts c on c.id = s.concept_id
                where r.id = $1
                """,
                receipt_id,
            )
        return dict(row) if row else None

    async def verify_receipt_chain(self, learner_id: UUID) -> list[dict[str, Any]]:
        async with self.pool.acquire() as conn:
            rows = await conn.fetch("select * from verify_receipt_chain($1)", learner_id)
        return [dict(row) for row in rows]

    async def receipt_for_assessment(self, assessment_id: UUID) -> dict[str, Any] | None:
        async with self.pool.acquire() as conn:
            row = await conn.fetchrow(
                """
                select id, session_id, learner_id, seq, prev_hash, sha256, payload, canonical,
                       created_at
                from receipts
                where payload ->> 'assessment_id' = $1
                order by seq desc limit 1
                """,
                str(assessment_id),
            )
        return dict(row) if row else None

    @staticmethod
    def canonical_json(payload: dict[str, Any]) -> str:
        return json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)
