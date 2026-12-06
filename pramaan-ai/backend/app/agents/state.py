from __future__ import annotations

from typing import Any, TypedDict


class LearnerSessionState(TypedDict, total=False):
    """Serializable state passed between LangGraph nodes.

    Durable history lives in Postgres (`session_turns`); this state is the
    per-turn working memory. No secrets or provider handles are stored here.
    """

    session_id: str
    learner_id: str
    learner_name: str
    language: str

    concept_id: str
    concept_slug: str
    concept_title: str
    concept_description: str
    mastery: dict[str, Any]

    intent: str
    message: str
    confidence: float | None
    history: list[dict[str, str]]

    context_chunks: list[dict[str, Any]]
    citations: list[dict[str, Any]]
    math: dict[str, Any] | None
    draft: str
    final_response: str
    answer_forbidden: bool

    critique: dict[str, Any]
    retries: int
    hint_level: int

    assessment_id: str | None
    assessment_kind: str
    assessment_prompt: str | None
    assessment: dict[str, Any]

    analytics: dict[str, Any]
    diagnostic: dict[str, Any]
    motivation: dict[str, Any]
    next_action: str

    degraded: list[str]
    errors: list[str]
