from __future__ import annotations

from typing import Any
from uuid import UUID

from app.agents.events import emit, node_event, stream_tokens
from app.agents.state import LearnerSessionState
from app.services.runtime import Runtime


def build(runtime: Runtime):
    async def diagnostic(state: LearnerSessionState) -> dict[str, Any]:
        node_event("diagnostic", "start")
        learner_id = UUID(state["learner_id"])
        concept_id = UUID(state["concept_id"])
        graph = await runtime.repo.graph_for_learner(learner_id, concept_id)

        by_id = {node.id: node for node in graph.nodes}
        prereqs: dict[UUID, list[UUID]] = {}
        for edge in graph.edges:
            prereqs.setdefault(edge.target, []).append(edge.source)

        ancestors: set[UUID] = set()
        frontier = list(prereqs.get(concept_id, []))
        while frontier:
            current_id = frontier.pop()
            if current_id in ancestors:
                continue
            ancestors.add(current_id)
            frontier.extend(prereqs.get(current_id, []))

        current = by_id.get(concept_id)
        candidates = [by_id[cid] for cid in ancestors if cid in by_id]
        weak = [node for node in candidates if node.mastery < 0.55]
        weak.sort(key=lambda node: (node.mastery, node.difficulty))

        if weak:
            focus = weak[0]
            rationale = (
                f"Your target is {current.title if current else state['concept_title']}, "
                f"but the earliest gap is {focus.title} at {round(focus.mastery * 100)}% mastery. "
                "Strengthening it makes the target concept much easier."
            )
            next_slug = focus.slug
        elif current and current.mastery < 0.55:
            focus = current
            rationale = (
                f"Your prerequisites are in place. The best next step is {focus.title} "
                f"itself, currently at {round(focus.mastery * 100)}% mastery."
            )
            next_slug = focus.slug
        else:
            focus = current
            rationale = (
                "Your prerequisite chain is healthy. Move to a transfer task and a "
                "teach-back explanation to consolidate the concept."
            )
            next_slug = current.slug if current else state["concept_slug"]

        question = (
            f"Before we continue: in one line, what does '{focus.title}' let you do?"
            if focus
            else "What is the first step you would try?"
        )
        text = f"Diagnosis. {rationale}\n\n{question}"
        emit(
            {
                "type": "diagnostic",
                "focus": next_slug,
                "mastery": focus.mastery if focus else 0,
            }
        )
        stream_tokens(text)
        node_event("diagnostic", "end", focus=next_slug)

        return {
            "final_response": text,
            "diagnostic": {
                "recommended_concept_slug": next_slug,
                "recommended_concept_id": str(focus.id) if focus else None,
                "mastery": focus.mastery if focus else 0.0,
                "rationale": rationale,
            },
            "next_action": "diagnostic",
            "citations": [],
        }

    return diagnostic
