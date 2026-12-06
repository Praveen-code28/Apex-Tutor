from __future__ import annotations

from app.agents.critic import heuristic_leakage, route_after_critic, safe_hint


def test_detects_direct_answer_phrase():
    leaked, reason = heuristic_leakage("The answer is x = -2 and x = -3", None)
    assert leaked
    assert reason


def test_detects_computed_result():
    math_result = {
        "ok": True,
        "operation": "solve",
        "result": ["-3", "-2"],
        "result_text": "-3, -2",
    }
    leaked, _ = heuristic_leakage("So the roots are -3, -2", math_result)
    assert leaked


def test_conceptual_hint_is_clean():
    leaked, reason = heuristic_leakage(
        "Which pair of numbers multiplies to 6 and adds to 5? Try writing them down.",
        None,
    )
    assert not leaked
    assert reason is None


def test_safe_hint_hides_roots():
    hint = safe_hint({"message": "Solve x^2 + 5x + 6 = 0", "concept_title": "Quadratics"})
    assert "-2" not in hint and "-3" not in hint


def test_router_allows_one_revision():
    state = {"critique": {"leaked": True}, "retries": 1, "intent": "tutor"}
    assert route_after_critic(state) == "revise"
    state["retries"] = 2
    assert route_after_critic(state) == "end"
