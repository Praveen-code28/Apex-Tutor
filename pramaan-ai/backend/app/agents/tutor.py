from __future__ import annotations

from typing import Any
from uuid import UUID

from app.agents.events import emit, node_event
from app.agents.prompts import tutor_prompt
from app.agents.state import LearnerSessionState
from app.services.rag import citations, context_block
from app.services.runtime import Runtime
from app.tools import math_tool


def _fallback(state: LearnerSessionState, chunks: list[dict[str, Any]]) -> str:
    if chunks:
        lead = chunks[0].get("content", "").strip()
        source = f"{chunks[0].get('source', 'NCERT')} · {chunks[0].get('chapter', '')}"
        return (
            f"Let's anchor this in your curriculum. {lead}\n\n"
            f"Source: {source}.\n\n"
            "Which part of that reasoning feels least obvious to you: "
            "the setup, the operation, or the check?"
        )
    return (
        f"Let's work from the definition: {state.get('concept_description', '')}\n\n"
        "Tell me the first step you would try, and I will check the reasoning "
        "with you before we compute anything."
    )


def build(runtime: Runtime):
    async def tutor(state: LearnerSessionState) -> dict[str, Any]:
        node_event("tutor", "start")
        message = state.get("message", "")
        chunks, embedding_model, degraded = await runtime.rag.retrieve(
            concept_id=UUID(state["concept_id"]),
            query=message,
            limit=5,
        )
        math_result = math_tool.analyze(message)
        mastery = float((state.get("mastery") or {}).get("p_known", 0.3))

        system = tutor_prompt(
            concept_title=state.get("concept_title", ""),
            concept_slug=state.get("concept_slug", ""),
            concept_description=state.get("concept_description", ""),
            mastery=mastery,
            context=context_block(chunks),
            math=(
                f"{math_result.get('operation')}: {math_result.get('result_text')}"
                if math_result and math_result.get("ok")
                else "No math tool result."
            ),
        )
        messages = [
            {"role": turn.get("role", "user"), "content": turn.get("content", "")}
            for turn in (state.get("history") or [])[-8:]
            if turn.get("content")
        ]
        messages.append({"role": "user", "content": message})

        result = await runtime.llm.generate(
            system=system,
            messages=messages,
            fallback=_fallback(state, chunks),
            temperature=0.45,
            max_tokens=900,
        )
        if result.degraded:
            degraded = True

        citation_list = citations(chunks)
        emit({"type": "citations", "items": citation_list, "embedding_model": embedding_model})
        node_event(
            "tutor",
            "end",
            provider=result.provider,
            chunks=len(chunks),
            math=bool(math_result and math_result.get("ok")),
        )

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
            "answer_forbidden": False,
            "degraded": degraded_list,
        }

    return tutor
