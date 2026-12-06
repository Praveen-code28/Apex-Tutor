from __future__ import annotations

import re
from typing import Any

from langgraph.config import get_stream_writer


def emit(payload: dict[str, Any]) -> None:
    """Emit a custom SSE event from inside a LangGraph node."""
    try:
        writer = get_stream_writer()
        writer(payload)
    except Exception:  # pragma: no cover - outside a streaming graph (tests)
        return


def node_event(node: str, status: str, **detail: Any) -> None:
    emit({"type": "node", "node": node, "status": status, **detail})


def stream_tokens(text: str, chunk_size: int = 3) -> None:
    """Release already-approved text to the client in small token events.

    The critic deliberately runs before this function: no model token reaches
    the browser before the answer-leakage guardrail has cleared it.
    """
    if not text:
        return
    pieces = re.findall(r"\S+\s*", text)
    for index in range(0, len(pieces), chunk_size):
        emit({"type": "token", "text": "".join(pieces[index : index + chunk_size])})
