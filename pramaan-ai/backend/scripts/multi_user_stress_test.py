"""Concurrent multi-user stress test against the live Docker API.

Run from ``backend/``:

    python -m scripts.multi_user_stress_test
    python -m scripts.multi_user_stress_test --learners 5 --timeout 240

The script is a black-box test: it only uses the public HTTP API, so it
exercises the real stack (FastAPI -> LangGraph -> local Ollama -> Postgres)
exactly as a browser would.

Phases:
  1. START   - ``POST /api/v1/sessions`` for every learner, all at once.
  2. TURN    - ``POST /api/v1/sessions/{id}/messages`` for every learner,
                all at once, with a math question that should make the tutor
                answer in LaTeX. The response is an SSE stream.
  3. VERIFY  - ``GET /api/v1/sessions/{id}`` to confirm the learner turn and
                the assistant turn were both persisted (no dropped writes,
                no lock loss).

Exit code is 0 only when every phase succeeded for every learner.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
import time
from dataclasses import dataclass, field
from typing import Any

import httpx

DEFAULT_BASE_URL = "http://localhost:8000"
API_PREFIX = "/api/v1"

# A question the tutor should answer with LaTeX rather than refusing.
MATH_QUESTION = (
    "In the equation $x^2 - 5x + 6 = 0$, what does the discriminant tell us "
    "before we solve it, and what does each possible case mean?"
)

CONCEPT_SLUG = "quadratic_equations"


@dataclass
class LearnerResult:
    """Per-learner outcome across all three phases."""

    name: str
    session_id: str | None = None
    start_seconds: float = 0.0
    turn_seconds: float = 0.0
    answer: str = ""
    events: list[str] = field(default_factory=list)
    tokens: int = 0
    saw_done: bool = False
    degraded: list[str] = field(default_factory=list)
    error: str | None = None
    turns_persisted: int = 0
    persisted_ok: bool = False

    @property
    def ok(self) -> bool:
        return (
            self.error is None
            and self.session_id is not None
            and self.saw_done
            and self.persisted_ok
        )


def _parse_sse_lines(lines: list[str]) -> list[tuple[str, dict[str, Any]]]:
    """Parse a raw SSE frame list into ``(event, payload)`` pairs."""
    events: list[tuple[str, dict[str, Any]]] = []
    name = "message"
    data: list[str] = []

    def flush() -> None:
        if not data:
            return
        try:
            payload = json.loads("\n".join(data))
        except json.JSONDecodeError:
            payload = {}
        if isinstance(payload, dict):
            events.append((name, payload))

    for line in lines:
        if not line:
            flush()
            name = "message"
            data = []
        elif line.startswith("event:"):
            name = line[6:].strip()
        elif line.startswith("data:"):
            data.append(line[5:].removeprefix(" "))
    flush()
    return events


async def _read_sse(response: httpx.Response) -> list[tuple[str, dict[str, Any]]]:
    """Consume a ``text/event-stream`` response into parsed events."""
    lines: list[str] = []
    async for line in response.aiter_lines():
        lines.append(line)
    return _parse_sse_lines(lines)


async def start_session(client: httpx.AsyncClient, result: LearnerResult) -> LearnerResult:
    """Phase 1: create a session for this learner."""
    started = time.perf_counter()
    try:
        response = await client.post(
            f"{API_PREFIX}/sessions",
            json={
                "concept_slug": CONCEPT_SLUG,
                "learner_name": result.name,
                "mode": "guided",
            },
        )
        if response.status_code != 201:
            result.error = f"start_session HTTP {response.status_code}: {response.text[:300]}"
            return result
        result.session_id = response.json()["id"]
    except Exception as exc:  # noqa: BLE001 - report any transport failure
        result.error = f"start_session raised {type(exc).__name__}: {exc}"
    finally:
        result.start_seconds = time.perf_counter() - started
    return result


async def send_turn(client: httpx.AsyncClient, result: LearnerResult) -> LearnerResult:
    """Phase 2: ask a math question and consume the tutor's SSE stream."""
    if result.session_id is None:
        return result
    started = time.perf_counter()
    try:
        response = await client.post(
            f"{API_PREFIX}/sessions/{result.session_id}/messages",
            json={"message": MATH_QUESTION, "confidence": 0.6, "intent": "auto"},
            headers={"Accept": "text/event-stream"},
        )
        if response.status_code != 200:
            result.error = f"send_turn HTTP {response.status_code}: {response.text[:300]}"
            return result

        events = await _read_sse(response)
        chunks: list[str] = []
        for name, payload in events:
            result.events.append(name)
            if name == "token":
                chunks.append(str(payload.get("text", "")))
                result.tokens += 1
            elif name == "error":
                result.error = f"stream error event: {payload.get('message')}"
            elif name == "done":
                result.saw_done = True
                final = payload.get("final") or {}
                result.degraded = list(final.get("degraded") or [])
        result.answer = "".join(chunks).strip()
        if not result.saw_done and result.error is None:
            result.error = "stream ended without a 'done' event"
    except Exception as exc:  # noqa: BLE001 - report any transport failure
        result.error = f"send_turn raised {type(exc).__name__}: {exc}"
    finally:
        result.turn_seconds = time.perf_counter() - started
    return result


async def verify_persistence(client: httpx.AsyncClient, result: LearnerResult) -> LearnerResult:
    """Phase 3: confirm both turns were written to Postgres."""
    if result.session_id is None:
        return result
    try:
        response = await client.get(f"{API_PREFIX}/sessions/{result.session_id}")
        if response.status_code != 200:
            result.error = result.error or f"verify HTTP {response.status_code}"
            return result
        turns = response.json().get("turns") or []
        result.turns_persisted = len(turns)
        roles = [turn.get("role") for turn in turns]
        result.persisted_ok = "learner" in roles and "assistant" in roles
        if not result.persisted_ok:
            result.error = result.error or f"turns not persisted correctly: {roles}"
    except Exception as exc:  # noqa: BLE001 - report any transport failure
        result.error = result.error or f"verify raised {type(exc).__name__}: {exc}"
    return result


async def run(base_url: str, learner_count: int, request_timeout: float) -> int:
    """Drive ``learner_count`` learners through the stack at once."""
    base = base_url.rstrip("/")
    limits = httpx.Limits(
        max_connections=max(learner_count + 4, 10),
        max_keepalive_connections=max(learner_count + 4, 10),
    )
    async with httpx.AsyncClient(
        base_url=base,
        timeout=httpx.Timeout(request_timeout, connect=15.0),
        limits=limits,
    ) as client:
        # Pre-flight: the stack must be up before we measure concurrency.
        health = await client.get(f"{API_PREFIX}/health")
        print(f"pre-flight  GET {API_PREFIX}/health -> {health.status_code}")
        if health.status_code != 200:
            print(f"ABORT: API not healthy at {base}")
            return 2

        names = [f"Stress Learner {index + 1}" for index in range(learner_count)]
        results: list[LearnerResult] = []

        # Phase 1: all learners start a session simultaneously.
        wall = time.perf_counter()
        started = await asyncio.gather(
            *(start_session(client, LearnerResult(name=name)) for name in names),
            return_exceptions=True,
        )
        for name, outcome in zip(names, started, strict=True):
            if isinstance(outcome, BaseException):
                reason = f"start raised {type(outcome).__name__}: {outcome}"
                results.append(LearnerResult(name=name, error=reason))
            else:
                results.append(outcome)
        print(
            f"phase 1     {learner_count} concurrent POST {API_PREFIX}/sessions "
            f"in {time.perf_counter() - wall:.2f}s"
        )

        # Phase 2 + 3: all learners send a math turn simultaneously, then verify.
        wall = time.perf_counter()
        turned = await asyncio.gather(
            *(send_turn(client, result) for result in results),
            return_exceptions=True,
        )
        for result, outcome in zip(results, turned, strict=True):
            if isinstance(outcome, BaseException):
                result.error = f"turn raised {type(outcome).__name__}: {outcome}"

        verified = await asyncio.gather(
            *(verify_persistence(client, result) for result in results),
            return_exceptions=True,
        )
        for result, outcome in zip(results, verified, strict=True):
            if isinstance(outcome, BaseException):
                result.error = result.error or f"verify raised {type(outcome).__name__}: {outcome}"
        print(
            f"phase 2+3   {learner_count} concurrent turn+verify "
            f"in {time.perf_counter() - wall:.2f}s"
        )

    # Report.
    print()
    print("=" * 78)
    print(f"{'LEARNER':<22} {'START':>8} {'TURN':>8} {'TOK':>5} {'TURNS':>6} {'RESULT':>10}")
    print("-" * 78)
    for result in results:
        print(
            f"{result.name:<22} "
            f"{result.start_seconds:>7.2f}s "
            f"{result.turn_seconds:>7.2f}s "
            f"{result.tokens:>5} "
            f"{result.turns_persisted:>6} "
            f"{'PASS' if result.ok else 'FAIL':>10}"
        )
    print("=" * 78)

    failures = 0
    for result in results:
        if result.ok:
            preview = result.answer.replace("\n", " ")[:90]
            print(f"\n[OK] {result.name}")
            print(f"     answer: {preview}{'...' if len(result.answer) > 90 else ''}")
            print(f"     has LaTeX delimiters: {'$' in result.answer}")
            if result.degraded:
                print(f"     degraded flags: {result.degraded}")
        else:
            failures += 1
            print(f"\n[FAIL] {result.name}: {result.error}")
            print(f"       session_id={result.session_id} events={result.events[:12]}")

    print()
    print(f"result: {len(results) - failures}/{len(results)} learners passed")
    return 0 if failures == 0 else 1


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", default=DEFAULT_BASE_URL)
    parser.add_argument("--learners", type=int, default=3)
    parser.add_argument("--timeout", type=float, default=240.0)
    args = parser.parse_args()

    if args.learners < 1:
        parser.error("--learners must be >= 1")

    try:
        return asyncio.run(run(args.base_url, args.learners, args.timeout))
    except KeyboardInterrupt:
        print("\ninterrupted")
        return 130

if __name__ == "__main__":
    sys.exit(main())
