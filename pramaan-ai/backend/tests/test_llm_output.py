"""Regression tests for local-model output hygiene.

Covers two failure modes seen with the local Ollama model:
1. Prompt templates that are passed through ``str.format()`` must not contain
   unescaped literal braces, or rendering raises ``KeyError`` at request time.
2. The model may wrap JSON in prose or markdown fences; ``extract_json`` must
   recover the payload regardless.
"""

from __future__ import annotations

import pytest

from app.agents.prompts import (
    ASSESSMENT_SYSTEM,
    CRITIC_SYSTEM,
    SOCRATIC_SYSTEM,
    TUTOR_SYSTEM,
)
from app.services.llm import extract_json


def test_assessment_system_renders_without_key_error():
    """ASSESSMENT_SYSTEM is a format template; literal braces must be escaped."""
    rendered = ASSESSMENT_SYSTEM.format(
        kind="transfer",
        concept_title="Quadratic Equations",
        concept_description="Standard form and factorisation.",
        prompt="Find k in 2t^2 - 10t + k = 0 given t = 4.",
        context="Standard form is ax^2 + bx + c = 0.",
    )
    assert "Quadratic Equations" in rendered
    assert "Return ONLY valid JSON" in rendered
    # The escaped braces must render as single braces in the final prompt.
    assert "first character must be `{`" in rendered
    assert "last character must be `}`" in rendered
    assert "{{" not in rendered
    assert "}}" not in rendered


def test_all_format_templates_render_with_placeholder_kwargs():
    """Every template that gets .format() must tolerate representative kwargs."""
    assert "Concept:" in TUTOR_SYSTEM.format(
        concept_title="Polynomials",
        concept_slug="polynomials",
        concept_description="Factorisation.",
        mastery=0.42,
        context="Excerpts.",
        math="",
    )
    assert "Level 2" in SOCRATIC_SYSTEM.format(
        level=2,
        concept_title="Polynomials",
        message="How do I start?",
        context="Excerpts.",
        math_hint="",
    )


def test_critic_system_is_not_a_format_template():
    """CRITIC_SYSTEM is passed to the LLM raw, so it must keep single braces."""
    assert "first character must be `{`" in CRITIC_SYSTEM
    assert "{{" not in CRITIC_SYSTEM
    assert "}}" not in CRITIC_SYSTEM


@pytest.mark.parametrize(
    ("raw", "expected"),
    [
        ('{"score": 90}', {"score": 90}),
        ('Here is the output:\n{"score": 90}', {"score": 90}),
        ('```json\n{"score": 90}\n```', {"score": 90}),
        ('```JSON\n{"score": 90}\n```', {"score": 90}),
        ('Sure!\n```json\n{"score": 90}\n```\nHope this helps!', {"score": 90}),
        ('{"score": 90}\nLet me know if you need changes.', {"score": 90}),
        ('{} {"score": 90}', {"score": 90}),
        ('<|im_end|>{"score": 90}<|endoftext|>', {"score": 90}),
    ],
)
def test_extract_json_strips_filler_and_fences(raw: str, expected: object):
    assert extract_json(raw) == expected


def test_extract_json_ignores_braces_inside_strings():
    raw = '{"feedback": "use {x} and \\"quotes\\"", "score": 88}'
    assert extract_json(raw) == {"feedback": 'use {x} and "quotes"', "score": 88}


def test_extract_json_returns_none_for_non_json():
    assert extract_json("I cannot grade this response.") is None
    assert extract_json("") is None
