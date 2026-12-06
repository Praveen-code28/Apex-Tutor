from __future__ import annotations

from typing import Any
from uuid import UUID

from app.agents.events import emit, node_event
from app.agents.prompts import socratic_prompt
from app.agents.state import LearnerSessionState
from app.services.rag import citations, context_block
from app.services.runtime import Runtime
from app.tools import math_tool


def _fallback(state: LearnerSessionState) -> str:
    hint = math_tool.socratic_hint(state.get("message", ""))
    if hint:
        return f"{hint}\n\nWhat would you try first?"
    return (
        "Let's slow down and name the idea, not the answer. "
        "Which quantity or relationship in the question is already known, "
        "and which one is unknown? "
        "Tell me those two, and I will point to the next step."
    )


def build(runtime: Runtime):
    async def socratic(state: LearnerSessionState) -> dict[str, Any]:
        node_event("socratic", "start")
        level = min(3, int(state.get("hint_level", 0)) + 1)
        message = state.get("message", "")
        chunks, embedding_model, degraded = await runtime.rag.retrieve(
            concept_id=UUID(state["concept_id"]),
            query=f"{message} prerequisite hint",
            limit=4,
        )
        math_result = math_tool.analyze(message)
        math_hint = math_tool.socratic_hint(message) or ""

        system = socratic_prompt(
            level=level,
            concept_title=state.get("concept_title", ""),
            message=message,
            context=context_block(chunks),
            math_hint=math_hint,
        )
        messages = [
            {"role": turn.get("role", "user"), "content": turn.get("content", "")}
            for turn in (state.get("history") or [])[-6:]
            if turn.get("content")
        ]
        messages.append({"role": "user", "content": message})

        result = await runtime.llm.generate(
            system=system,
            messages=messages,
            fallback=_fallback(state),
            temperature=0.35,
            max_tokens=280,
        )
        citation_list = citations(chunks)
        emit({"type": "citations", "items": citation_list, "embedding_model": embedding_model})
        node_event("socratic", "end", level=level, provider=result.provider)

        degraded_list = list(state.get("degraded") or [])
        if degraded:
            degraded_list.append("retrieval:embeddings")
        if result.degraded:
            degraded_list.append(f"llm:{result.provider}")

        return {
            "draft": result.text,
            "context_chunks": chunks,
            "citations": citation_list,
            "math": math_result,
            "hint_level": level,
            "answer_forbidden": True,
            "degraded": degraded_list,
        }

    return socratic
