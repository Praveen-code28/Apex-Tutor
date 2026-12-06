from __future__ import annotations

from datetime import UTC, datetime

from app.schemas import ConceptOut, LearnerOut, MasteryOut, SessionOut, TurnOut
from app.services.receipts import build_payload, canonical


def _session() -> SessionOut:
    return SessionOut(
        id="30000000-0000-4000-8000-000000000001",
        status="active",
        mode="guided",
        language="en-US",
        created_at=datetime.now(UTC),
        learner=LearnerOut(
            id="20000000-0000-4000-8000-000000000001",
            display_name="Alex",
            language="en-US",
        ),
        concept=ConceptOut(
            id="10000000-0000-4000-8000-000000000004",
            slug="quadratic_equations",
            title="Quadratic Equations",
            subject="mathematics",
            grade=10,
            chapter="Chapter 4",
            description="Standard form and roots.",
            difficulty=0.62,
        ),
        mastery=MasteryOut(p_known=0.5, composite=0.4),
    )


def _turns() -> list[TurnOut]:
    return [
        TurnOut(
            id="40000000-0000-4000-8000-000000000001",
            seq=1,
            role="learner",
            content="I split the middle term.",
            created_at=datetime.now(UTC),
        )
    ]


def test_receipt_payload_is_deterministic_and_hashed():
    payload = build_payload(
        session=_session(),
        state={"p_known": 0.6, "stability": 3.2, "difficulty": 4.1, "retrievability": 0.8},
        assessment={
            "id": "50000000-0000-4000-8000-000000000001",
            "kind": "transfer",
            "prompt": "A garden is 5 m longer than it is wide.",
            "response": "Let width be x, then x(x+5)=150.",
            "score": 78,
            "rubric": {"accuracy": 80},
            "feedback": "Good setup.",
            "confidence": 0.7,
            "brier": 0.09,
        },
        analytics={
            "mastery_before": 0.4,
            "mastery_after": 0.62,
            "hake_gain": 0.3,
            "next_review": "2026-12-10T00:00:00+00:00",
            "rating": 3,
        },
        turns=_turns(),
        curriculum=[{"chunk_id": "abc", "source": "NCERT", "section": "Roots"}],
    )
    first = canonical(payload)
    second = canonical({**payload, "issued_at": payload["issued_at"]})
    assert first == second
    assert payload["version"] == "apex.receipt/v1"
    assert len(payload["agent_trace"]["transcript_sha256"]) == 64
    assert payload["evidence"]["prompt_sha256"] != payload["evidence"]["response_sha256"]

    changed = canonical({**payload, "assessment_id": "different"})
    assert changed != first
