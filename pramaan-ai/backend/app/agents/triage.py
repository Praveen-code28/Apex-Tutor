from __future__ import annotations

from typing import Any

from app.agents.events import node_event
from app.agents.state import LearnerSessionState
from app.services.runtime import Runtime

HINT_WORDS = {"hint", "clue", "nudge", "stuck", "confused", "don't know", "dont know"}
AFFECT_WORDS = {
    "tired", "anxious", "scared", "give up", "giving up", "hate", "frustrated",
    "cry", "overwhelmed", "can't do", "cant do", "failed", "fail", "demotivated",
}
DIAGNOSTIC_WORDS = {
    "where do i start", "what should i learn", "diagnose", "diagnostic",
    "which topic", "what first", "roadmap",
}


def classify_intent(state: LearnerSessionState) -> str:
    requested = state.get("intent", "auto")
    if requested and requested != "auto":
        if requested == "assess" and not state.get("assessment_id"):
            return "tutor"
        return requested

    message = (state.get("message") or "").lower().strip()
    if any(word in message for word in DIAGNOSTIC_WORDS):
        return "diagnostic"
    if any(word in message for word in AFFECT_WORDS):
        return "reflect"
    if any(word in message for word in HINT_WORDS):
        return "hint"
    return "tutor"


def build(runtime: Runtime):
    async def triage(state: LearnerSessionState) -> dict[str, Any]:
        node_event("triage", "start")
        intent = classify_intent(state)
        node_event("triage", "end", intent=intent)
        return {
            "intent": intent,
            "answer_forbidden": intent == "hint",
            "retries": int(state.get("retries", 0)),
            "hint_level": int(state.get("hint_level", 0)),
        }

    return triage
