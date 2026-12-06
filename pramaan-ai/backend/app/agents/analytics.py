from __future__ import annotations

from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.agents.events import emit, node_event
from app.agents.state import LearnerSessionState
from app.services.bkt import (
    BKTParams,
    brier_score,
    composite_mastery,
    hake_gain,
    update_bkt,
)
from app.services.fsrs_service import schedule_review
from app.services.runtime import Runtime


def build(runtime: Runtime):
    async def analytics(state: LearnerSessionState) -> dict[str, Any]:
        node_event("analytics", "start")
        assessment = state.get("assessment") or {}
        if not assessment:
            node_event("analytics", "end", skipped=True)
            return {"analytics": {"skipped": True}}

        learner_id = UUID(state["learner_id"])
        concept_id = UUID(state["concept_id"])
        session_id = UUID(state["session_id"])
        assessment_id = UUID(assessment["id"]) if assessment.get("id") else None
        row = await runtime.repo.get_state(learner_id, concept_id)

        now = datetime.now(UTC)
        score = float(assessment.get("score", 0))
        confidence = float(assessment.get("confidence", 0.5))
        correct = bool(assessment.get("correct", score >= 60))
        kind = assessment.get("kind", "transfer")

        params = BKTParams(
            p_known=row["p_known"],
            p_transit=row["p_transit"],
            p_slip=row["p_slip"],
            p_guess=row["p_guess"],
        )
        bkt = update_bkt(params, correct)
        brier = brier_score(confidence, correct)

        fsrs = schedule_review(
            stability=row["stability"],
            difficulty=row["difficulty"],
            fsrs_state=row["fsrs_state"],
            fsrs_step=row["fsrs_step"],
            due=row["fsrs_due"],
            last_review=row["last_review"],
            score=score,
            now=now,
            enable_fuzzing=False,
        )

        before = row["composite_mastery"]
        performance = score / 100.0
        gain = hake_gain(before, performance)
        composite = composite_mastery(
            p_known=bkt.p_known,
            retrievability=fsrs.retrievability_pre,
            performance=performance,
            brier=brier,
        )

        transfer = performance if kind == "transfer" else None
        teachback = performance if kind == "teach_back" else None
        saved = await runtime.repo.apply_review(
            learner_id=learner_id,
            concept_id=concept_id,
            session_id=session_id,
            assessment_id=assessment_id,
            p_known=bkt.p_known,
            stability=fsrs.stability,
            difficulty=fsrs.difficulty,
            retrievability=fsrs.retrievability_pre,
            fsrs_state=fsrs.state,
            fsrs_step=fsrs.step,
            fsrs_due=fsrs.due,
            last_review=now,
            rating=fsrs.rating,
            lapsed=fsrs.lapsed,
            transfer=transfer,
            teachback=teachback,
            composite=composite,
            brier=brier,
            confidence=confidence,
            hake_gain=gain,
            payload={
                "assessment_id": str(assessment_id) if assessment_id else None,
                "score": score,
                "kind": kind,
                "fsrs_interval_days": fsrs.interval_days,
                "source": (assessment.get("rubric") or {}).get("source"),
            },
        )

        payload = {
            "mastery_before": round(float(before), 4),
            "mastery_after": round(float(saved["composite_mastery"]), 4),
            "p_known": round(float(saved["p_known"]), 4),
            "bkt_prior": round(bkt.prior, 4),
            "bkt_posterior": round(bkt.posterior, 4),
            "hake_gain": round(gain, 4),
            "brier": round(brier, 4),
            "confidence": round(confidence, 4),
            "rating": fsrs.rating,
            "lapsed": fsrs.lapsed,
            "stability": round(fsrs.stability, 3),
            "difficulty": round(fsrs.difficulty, 3),
            "retrievability": round(fsrs.retrievability_pre, 4),
            "interval_days": fsrs.interval_days,
            "next_review": fsrs.due.isoformat(),
            "fsrs_state": fsrs.state,
            "reps": saved["reps"],
            "lapses": saved["lapses"],
        }
        emit({"type": "analytics", **payload})
        node_event("analytics", "end", mastered=payload["mastery_after"])

        return {
            "analytics": payload,
            "degraded": list(state.get("degraded") or []),
        }

    return analytics
