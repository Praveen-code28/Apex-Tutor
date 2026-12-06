from __future__ import annotations

import re
from typing import Any

from app.agents.events import emit, node_event, stream_tokens
from app.agents.prompts import CRITIC_SCHEMA, CRITIC_SYSTEM, critic_prompt
from app.agents.state import LearnerSessionState
from app.services.runtime import Runtime
from app.tools import math_tool

_LEAK_PHRASES = (
    "the answer is",
    "final answer",
    "the roots are",
    "roots are",
    "therefore x =",
    "so x =",
    "x equals",
    "hence x =",
    "answer:",
)
_SOLUTION_PATTERN = re.compile(r"\bx\s*=\s*-?\d+(?:\.\d+)?", re.IGNORECASE)


def heuristic_leakage(text: str, math_result: dict[str, Any] | None) -> tuple[bool, str | None]:
    """Fast, deterministic guardrail. Runs even when every LLM is unreachable."""
    lower = (text or "").lower()
    for phrase in _LEAK_PHRASES:
        if phrase in lower:
            return True, f"contains leak phrase '{phrase}'"
    if _SOLUTION_PATTERN.search(text or ""):
        return True, "states a solved variable value"

    if math_result and math_result.get("ok"):
        result_text = str(math_result.get("result_text") or "")
        values = math_result.get("result") or []
        if len(result_text) > 1 and result_text.lower() in lower:
            return True, "contains the math tool's computed result"
        for value in values:
            value = str(value).strip()
            if len(value) < 2:
                continue
            if re.search(rf"(?<![\w.]){re.escape(value)}(?![\w.])", text or ""):
                return True, f"contains computed value {value}"
    return False, None


def safe_hint(state: LearnerSessionState) -> str:
    hint = math_tool.socratic_hint(state.get("message", ""))
    if hint:
        return f"{hint}\n\nTell me the pair or the step, and I will check it."
    return (
        "Let's keep the answer closed for one more step. "
        "Which prerequisite idea does this question depend on, and what is "
        "the first move you would make? "
        "I will check your reasoning before we compute anything."
    )


def build(runtime: Runtime):
    async def critic(state: LearnerSessionState) -> dict[str, Any]:
        node_event("critic", "start")
        draft = (state.get("draft") or "").strip()
        forbidden = bool(state.get("answer_forbidden"))
        heuristic_leaked, heuristic_reason = heuristic_leakage(draft, state.get("math"))

        semantic: dict[str, Any] | None = None
        provider: str | None = None
        if forbidden and draft:
            semantic, provider = await runtime.llm.judge_leakage(
                system=CRITIC_SYSTEM,
                user=critic_prompt({**state, "draft": draft}),
                schema=CRITIC_SCHEMA,
            )

        semantic_leaked = bool(semantic and semantic.get("leaked"))
        leaked = heuristic_leaked or (forbidden and semantic_leaked)
        attempts = int(state.get("retries", 0)) + (1 if leaked else 0)
        degraded = list(state.get("degraded") or [])
        if forbidden and semantic is None:
            degraded.append("critic:heuristic-only")

        critique: dict[str, Any] = {
            "leaked": leaked,
            "attempts": attempts,
            "provider": provider or "heuristic",
            "heuristic": {"leaked": heuristic_leaked, "reason": heuristic_reason},
            "semantic": semantic,
        }

        if leaked:
            rewrite = str((semantic or {}).get("safe_rewrite") or "").strip()
            fallback = safe_hint(state)
            if rewrite and not heuristic_leakage(rewrite, state.get("math"))[0]:
                fallback = rewrite

            critique["reason"] = (
                heuristic_reason or (semantic or {}).get("reason") or "answer leakage"
            )
            critique["safe_rewrite"] = fallback
            emit({"type": "critique", **critique})

            if attempts >= 2:
                stream_tokens(fallback)
                node_event("critic", "end", leaked=True, blocked=True, attempts=attempts)
                return {
                    "draft": fallback,
                    "final_response": fallback,
                    "critique": critique,
                    "retries": attempts,
                    "degraded": degraded,
                }

            node_event("critic", "end", leaked=True, action="revise", attempts=attempts)
            return {
                "draft": fallback,
                "critique": critique,
                "retries": attempts,
                "degraded": degraded,
            }

        emit({"type": "critique", **critique})
        stream_tokens(draft)
        node_event("critic", "end", leaked=False, attempts=attempts)
        return {
            "final_response": draft,
            "critique": critique,
            "retries": attempts,
            "degraded": degraded,
        }

    return critic


def route_after_critic(state: LearnerSessionState) -> str:
    critique = state.get("critique") or {}
    if (
        critique.get("leaked")
        and int(state.get("retries", 0)) < 2
        and state.get("intent") in {"tutor", "hint"}
    ):
        return "revise"
    return "end"
