from __future__ import annotations

from typing import Any

import pytest

from app.agents.graph import build_graph
from app.config import Settings
from app.services.llm import LLMResponse
from app.services.runtime import Runtime


class FakeLLM:
    def __init__(self, texts: list[str]) -> None:
        self.texts = texts
        self.calls: list[dict[str, Any]] = []

    async def generate(self, **kwargs: Any) -> LLMResponse:
        self.calls.append(kwargs)
        text = self.texts.pop(0) if self.texts else "What would you try next?"
        return LLMResponse(text=text, provider="fake", model="fake-1")

    async def judge_leakage(self, **_: Any):
        return (
            {
                "leaked": False,
                "severity": 0.0,
                "reason": "not semantic leakage",
                "safe_rewrite": "",
            },
            "fake-critic",
        )


class FakeRAG:
    async def retrieve(self, **_: Any):
        return [], "fake", False


class FakeRepo:
    async def graph_for_learner(self, *_: Any, **__: Any):
        raise AssertionError("diagnostic not used in this test")

    async def get_state(self, *_: Any, **__: Any):  # pragma: no cover
        raise AssertionError("analytics not used in this test")


def _runtime(llm: FakeLLM) -> Runtime:
    return Runtime(
        settings=Settings(_env_file=None),
        repo=FakeRepo(),  # type: ignore[arg-type]
        llm=llm,  # type: ignore[arg-type]
        rag=FakeRAG(),  # type: ignore[arg-type]
        sarvam=None,  # type: ignore[arg-type]
        http=None,  # type: ignore[arg-type]
    )


def _state(intent: str = "hint") -> dict[str, Any]:
    return {
        "session_id": "30000000-0000-4000-8000-000000000001",
        "learner_id": "20000000-0000-4000-8000-000000000001",
        "learner_name": "Alex",
        "language": "en-US",
        "concept_id": "10000000-0000-4000-8000-000000000004",
        "concept_slug": "quadratic_equations",
        "concept_title": "Quadratic Equations",
        "concept_description": "Standard form, discriminant and roots.",
        "mastery": {"p_known": 0.19},
        "message": "Just give me the answer to x^2 + 5x + 6 = 0",
        "intent": intent,
        "history": [],
        "degraded": [],
    }


@pytest.mark.asyncio
async def test_critic_blocks_leak_and_streams_safe_hint():
    llm = FakeLLM(
        [
            "The answer is x = -2 and x = -3. Therefore x = -2 or -3.",
            "Which pair of numbers multiplies to 6 and adds to 5? Write that pair first.",
        ]
    )
    graph = build_graph(_runtime(llm))
    config = {"configurable": {"thread_id": "guardrail-test"}}

    events: list[dict[str, Any]] = []
    async for chunk in graph.astream(_state("hint"), config=config, stream_mode="custom"):
        events.append(chunk)

    snapshot = await graph.aget_state(config)
    final = snapshot.values
    tokens = "".join(event["text"] for event in events if event.get("type") == "token")
    critiques = [event for event in events if event.get("type") == "critique"]

    assert critiques and critiques[0]["leaked"] is True
    assert "-2" not in tokens and "-3" not in tokens
    assert "multiplies to 6" in tokens
    assert "-2" not in final["final_response"]
    assert final["retries"] == 1
    assert len(llm.calls) == 2  # one unsafe draft + one revision


@pytest.mark.asyncio
async def test_second_leak_is_replaced_by_deterministic_safe_hint():
    llm = FakeLLM(
        [
            "The answer is x = -2 and x = -3.",
            "So x = -2 or x = -3; those are the roots.",
        ]
    )
    graph = build_graph(_runtime(llm))
    config = {"configurable": {"thread_id": "guardrail-exhausted"}}

    events: list[dict[str, Any]] = []
    async for chunk in graph.astream(_state("hint"), config=config, stream_mode="custom"):
        events.append(chunk)

    snapshot = await graph.aget_state(config)
    tokens = "".join(event["text"] for event in events if event.get("type") == "token")
    assert tokens
    assert "-2" not in tokens and "-3" not in tokens
    assert snapshot.values["retries"] == 2
