from __future__ import annotations

from typing import Any

from app.agents.events import node_event, stream_tokens
from app.agents.prompts import motivation_prompt
from app.agents.state import LearnerSessionState
from app.services.runtime import Runtime

_FALLBACK = (
    "Feeling stuck is information, not a verdict. It usually means the next step is "
    "too large. Shrink it: write down one thing you already know about this concept, "
    "even a definition fragment. That is your restart point."
)


def build(runtime: Runtime):
    async def motivation(state: LearnerSessionState) -> dict[str, Any]:
        node_event("motivation", "start")
        system = motivation_prompt()
        messages = [{"role": "user", "content": state.get("message", "")}]
        result = await runtime.llm.generate(
            system=system,
            messages=messages,
            fallback=_FALLBACK,
            temperature=0.5,
            max_tokens=220,
        )
        text = result.text.strip() or _FALLBACK
        stream_tokens(text)
        node_event("motivation", "end", provider=result.provider)
        return {
            "final_response": text,
            "motivation": {
                "provider": result.provider,
                "degraded": result.degraded,
                "language": "en-US",
            },
            "degraded": list(state.get("degraded") or [])
            + (["motivation:offline"] if result.degraded else []),
        }

    return motivation
