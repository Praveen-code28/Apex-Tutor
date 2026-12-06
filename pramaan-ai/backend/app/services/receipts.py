from __future__ import annotations

import hashlib
import json
from datetime import UTC, datetime
from typing import Any
from uuid import UUID

from app.schemas import SessionOut, TurnOut
from app.services.repo import Repository

RECEIPT_VERSION = "apex.receipt/v1"


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode("utf-8")).hexdigest()


def build_payload(
    *,
    session: SessionOut,
    state: dict[str, Any],
    assessment: dict[str, Any],
    analytics: dict[str, Any],
    turns: list[TurnOut],
    curriculum: list[dict[str, Any]],
) -> dict[str, Any]:
    transcript = "\n".join(f"{turn.role}:{turn.content}" for turn in turns)
    payload: dict[str, Any] = {
        "version": RECEIPT_VERSION,
        "issued_at": datetime.now(UTC).isoformat(),
        "assessment_id": str(assessment["id"]),
        "session_id": str(session.id),
        "learner": {
            "id": str(session.learner.id),
            "display_name": session.learner.display_name,
            "language": session.learner.language,
        },
        "concept": {
            "id": str(session.concept.id),
            "slug": session.concept.slug,
            "title": session.concept.title,
            "subject": session.concept.subject,
            "grade": session.concept.grade,
            "chapter": session.concept.chapter,
        },
        "evidence": {
            "kind": assessment["kind"],
            "prompt_sha256": _digest(assessment["prompt"]),
            "response_sha256": _digest(assessment.get("response") or ""),
            "score": float(assessment["score"]),
            "rubric": assessment.get("rubric") or {},
            "feedback": assessment.get("feedback") or "",
            "confidence": assessment.get("confidence"),
            "brier": assessment.get("brier"),
        },
        "mastery": {
            "before": analytics.get("mastery_before"),
            "after": analytics.get("mastery_after"),
            "p_known": state.get("p_known"),
            "stability": state.get("stability"),
            "difficulty": state.get("difficulty"),
            "retrievability": state.get("retrievability"),
            "next_review": analytics.get("next_review"),
        },
        "analytics": {
            "hake_gain": analytics.get("hake_gain"),
            "bkt_prior": analytics.get("bkt_prior"),
            "bkt_posterior": analytics.get("bkt_posterior"),
            "rating": analytics.get("rating"),
            "lapsed": analytics.get("lapsed"),
        },
        "curriculum": curriculum,
        "agent_trace": {
            "turn_count": len(turns),
            "transcript_sha256": _digest(transcript),
            "agents": sorted({turn.agent for turn in turns if turn.agent}),
        },
    }
    return payload


def canonical(payload: dict[str, Any]) -> str:
    return json.dumps(payload, sort_keys=True, separators=(",", ":"), default=str)


async def mint_receipt(
    repo: Repository,
    *,
    session: SessionOut,
    state: dict[str, Any],
    assessment: dict[str, Any],
    analytics: dict[str, Any],
    turns: list[TurnOut],
    curriculum: list[dict[str, Any]],
) -> dict[str, Any]:
    existing = await repo.receipt_for_assessment(UUID(str(assessment["id"])))
    if existing:
        return existing

    payload = build_payload(
        session=session,
        state=state,
        assessment=assessment,
        analytics=analytics,
        turns=turns,
        curriculum=curriculum,
    )
    text = canonical(payload)
    row = await repo.append_receipt(session.id, session.learner.id, payload, text)
    return {
        **row,
        "id": row.get("receipt_id") or row.get("id"),
        "payload": payload,
        "canonical": text,
    }
