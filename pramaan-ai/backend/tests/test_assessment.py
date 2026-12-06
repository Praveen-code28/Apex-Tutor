from __future__ import annotations

from app.agents.assessment import heuristic_grade


def test_strong_answer_scores_higher_than_empty_answer():
    strong = heuristic_grade(
        response=(
            "A quadratic equation has the form ax^2 + bx + c = 0. First I identify the "
            "coefficients, then I compute the discriminant b^2 - 4ac because it tells me "
            "how many real roots exist. If the discriminant is zero there is one repeated "
            "root, so I check the result by substituting it back into the equation."
        ),
        concept_description="Standard form, discriminant and roots of quadratic equations.",
        context="The discriminant D = b^2 - 4ac decides the nature of the roots.",
        math_result=None,
    )
    weak = heuristic_grade(
        response="I don't know.",
        concept_description="Standard form, discriminant and roots of quadratic equations.",
        context="The discriminant D = b^2 - 4ac decides the nature of the roots.",
        math_result=None,
    )
    assert strong["score"] > weak["score"]
    assert 0 <= weak["score"] <= 100
    assert 0 <= strong["score"] <= 100
    assert strong["strengths"]
    assert strong["gaps"]
