from __future__ import annotations

import json
import re
from typing import Any
from uuid import UUID

from app.agents.events import emit, node_event
from app.agents.prompts import ASSESSMENT_SYSTEM, GRADING_SCHEMA
from app.agents.state import LearnerSessionState
from app.services.bkt import brier_score, clamp01
from app.services.llm import extract_json
from app.services.rag import context_block
from app.services.runtime import Runtime
from app.tools import math_tool

_STOP = {
    "that", "with", "this", "from", "have", "when", "what", "which", "your", "their",
    "there", "about", "into", "also", "then", "than", "them", "they", "will", "would",
    "each", "both", "such", "more", "most", "some", "only", "over", "under", "because",
    "using", "used", "make", "made", "does", "doesn", "isn", "are", "the", "and", "for",
    "but", "not", "you", "can", "all", "any", "our", "out", "how", "why",
}
_REASONING = {"because", "therefore", "since", "first", "then", "step", "means", "so", "check"}


def _terms(text: str) -> set[str]:
    return {
        token
        for token in re.findall(r"[a-zA-Z]{4,}", (text or "").lower())
        if token not in _STOP
    }


def heuristic_grade(
    *,
    response: str,
    concept_description: str,
    context: str,
    math_result: dict[str, Any] | None,
) -> dict[str, Any]:
    response_terms = _terms(response)
    source_terms = _terms(f"{concept_description} {context}")
    overlap = response_terms & source_terms
    coverage = min(1.0, len(overlap) / max(5.0, min(14.0, len(source_terms) * 0.35)))
    words = len(response.split())
    length_score = min(1.0, words / 90.0)
    reasoning_hits = len({word for word in response_terms if word in _REASONING})
    reasoning_score = min(1.0, reasoning_hits / 3.0)

    math_bonus = 0.0
    if math_result and math_result.get("ok"):
        values = [str(v) for v in math_result.get("result") or []]
        if any(value and value in response for value in values):
            math_bonus = 0.08

    score = 100 * clamp01(
        0.28 + 0.38 * coverage + 0.20 * length_score + 0.14 * reasoning_score + math_bonus
    )
    score = round(min(100.0, score), 1)

    strengths: list[str] = []
    gaps: list[str] = []
    if overlap:
        strengths.append("Uses curriculum vocabulary: " + ", ".join(sorted(overlap)[:4]))
    if reasoning_hits:
        strengths.append("Shows reasoning with connecting words.")
    if words >= 60:
        strengths.append("Develops the explanation beyond a one-line answer.")
    if not strengths:
        strengths.append("Attempts the question; the next step is to make the reasoning explicit.")

    if coverage < 0.35:
        gaps.append("Connect the response more explicitly to the concept definition.")
    if words < 35:
        gaps.append("Explain the steps in your own words rather than only stating a result.")
    if reasoning_hits < 2:
        gaps.append("Add why each step follows, using because/since/therefore.")
    if not gaps:
        gaps.append("Push the same idea into a second example to test transfer.")

    feedback = (
        f"This reads like a {int(score)}/100 explanation. "
        f"{strengths[0]} "
        f"Next, {gaps[0][0].lower() + gaps[0][1:]}"
    )
    return {
        "score": score,
        "accuracy": round(100 * clamp01(0.2 + 0.7 * coverage), 1),
        "reasoning": round(100 * reasoning_score, 1),
        "transfer": round(100 * clamp01(0.2 + 0.55 * coverage + 0.25 * length_score), 1),
        "clarity": round(100 * clamp01(0.3 + 0.5 * length_score + 0.2 * reasoning_score), 1),
        "strengths": strengths[:3],
        "gaps": gaps[:3],
        "feedback": feedback,
        "source": "heuristic",
    }


def _normalise_grade(
    raw: dict[str, Any] | None,
    fallback: dict[str, Any],
) -> dict[str, Any]:
    if not isinstance(raw, dict) or "score" not in raw:
        return fallback
    try:
        def number(key: str, default: float) -> float:
            return round(max(0.0, min(100.0, float(raw.get(key, default)))), 1)

        feedback = str(raw.get("feedback") or "").strip()
        if not feedback:
            return fallback
        return {
            "score": number("score", float(fallback["score"])),
            "accuracy": number("accuracy", float(fallback["accuracy"])),
            "reasoning": number("reasoning", float(fallback["reasoning"])),
            "transfer": number("transfer", float(fallback["transfer"])),
            "clarity": number("clarity", float(fallback["clarity"])),
            "strengths": [str(item) for item in (raw.get("strengths") or [])][:4],
            "gaps": [str(item) for item in (raw.get("gaps") or [])][:4],
            "feedback": feedback,
            "source": "llm",
        }
    except (TypeError, ValueError):
        return fallback


async def grade_response(
    runtime: Runtime,
    *,
    concept_title: str,
    concept_description: str,
    kind: str,
    prompt: str,
    response: str,
    context_chunks: list[dict[str, Any]],
) -> dict[str, Any]:
    context = context_block(context_chunks)
    math_result = math_tool.analyze(response)
    heuristic = heuristic_grade(
        response=response,
        concept_description=concept_description,
        context=context,
        math_result=math_result,
    )
    system = ASSESSMENT_SYSTEM.format(
        kind=kind,
        concept_title=concept_title,
        concept_description=concept_description,
        prompt=prompt,
        context=context,
    )
    result = await runtime.llm.generate(
        system=system,
        messages=[{"role": "user", "content": response}],
        fallback=json.dumps(heuristic),
        json_schema=GRADING_SCHEMA,
        temperature=0.1,
        max_tokens=700,
    )
    grade = _normalise_grade(extract_json(result.text), heuristic)
    grade["provider"] = result.provider
    grade["degraded"] = result.degraded
    return grade


def build(runtime: Runtime):
    async def assessment(state: LearnerSessionState) -> dict[str, Any]:
        node_event("assessment", "start")
        response = state.get("message", "")
        kind = state.get("assessment_kind", "transfer")
        prompt = state.get("assessment_prompt") or "Explain the concept in your own words."
        confidence = state.get("confidence")
        confidence_value = float(confidence) if confidence is not None else 0.5

        chunks, _model, _degraded = await runtime.rag.retrieve(
            UUID(state["concept_id"]),
            query=prompt,
            limit=4,
        )
        grade = await grade_response(
            runtime,
            concept_title=state.get("concept_title", ""),
            concept_description=state.get("concept_description", ""),
            kind=kind,
            prompt=prompt,
            response=response,
            context_chunks=chunks,
        )
        correct = grade["score"] >= 60
        brier = brier_score(confidence_value, correct)

        assessment_id = state.get("assessment_id")
        if assessment_id:
            await runtime.repo.save_assessment_grade(
                UUID(assessment_id),
                response,
                float(grade["score"]),
                {
                    "accuracy": grade["accuracy"],
                    "reasoning": grade["reasoning"],
                    "transfer": grade["transfer"],
                    "clarity": grade["clarity"],
                    "strengths": grade["strengths"],
                    "gaps": grade["gaps"],
                    "source": grade["source"],
                    "provider": grade["provider"],
                },
                grade["feedback"],
                confidence_value,
                brier,
            )

        payload = {
            "id": assessment_id,
            "kind": kind,
            "prompt": prompt,
            "response": response,
            "score": float(grade["score"]),
            "accuracy": grade["accuracy"],
            "reasoning": grade["reasoning"],
            "transfer": grade["transfer"],
            "clarity": grade["clarity"],
            "rubric": {
                "accuracy": grade["accuracy"],
                "reasoning": grade["reasoning"],
                "transfer": grade["transfer"],
                "clarity": grade["clarity"],
                "strengths": grade["strengths"],
                "gaps": grade["gaps"],
                "source": grade["source"],
                "provider": grade["provider"],
            },
            "feedback": grade["feedback"],
            "strengths": grade["strengths"],
            "gaps": grade["gaps"],
            "confidence": confidence_value,
            "brier": brier,
            "correct": correct,
        }
        emit({"type": "grading", "assessment": payload})
        node_event("assessment", "end", score=payload["score"], source=grade["source"])

        return {
            "assessment": payload,
            "final_response": grade["feedback"],
            "degraded": list(state.get("degraded") or [])
            + (["grading:heuristic"] if grade.get("degraded") else []),
        }

    return assessment
