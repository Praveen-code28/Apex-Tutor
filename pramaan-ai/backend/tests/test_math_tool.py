from __future__ import annotations

from app.tools import math_tool


def test_solves_quadratic_equation():
    result = math_tool.analyze("Solve x^2 + 5x + 6 = 0")
    assert result is not None and result["ok"]
    assert set(result["result"]) == {"-3", "-2"}


def test_handles_implicit_multiplication():
    result = math_tool.analyze("factor 2x^2 + 7x + 3")
    assert result is not None and result["ok"]
    assert result["operation"] == "factor"


def test_rejects_code_injection():
    assert math_tool.analyze("solve __import__('os').system('echo hi')") is None
    assert math_tool.analyze("solve x; import os") is None


def test_non_math_returns_none():
    assert math_tool.analyze("Why do I keep forgetting the formula?") is None


def test_socratic_hint_never_contains_roots():
    hint = math_tool.socratic_hint("Solve x^2 + 5x + 6 = 0")
    assert hint is not None
    assert "-2" not in hint and "-3" not in hint
    assert "coefficients" in hint or "pair" in hint
