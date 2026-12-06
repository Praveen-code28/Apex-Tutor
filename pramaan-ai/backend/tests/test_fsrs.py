from __future__ import annotations

from datetime import UTC, datetime, timedelta

from app.services.fsrs_service import rating_for_score, schedule_review


def test_rating_thresholds():
    assert rating_for_score(90) == 4
    assert rating_for_score(75) == 3
    assert rating_for_score(55) == 2
    assert rating_for_score(20) == 1


def test_new_card_schedules_into_future():
    now = datetime(2026, 1, 1, tzinfo=UTC)
    review = schedule_review(
        stability=0,
        difficulty=0,
        fsrs_state=1,
        fsrs_step=0,
        due=None,
        last_review=None,
        score=90,
        now=now,
        enable_fuzzing=False,
    )
    assert review.stability > 0
    assert review.difficulty > 0
    assert review.due >= now
    assert review.rating == 4
    assert 0 <= review.retrievability_pre <= 1
    assert review.state in (1, 2, 3)


def test_mature_review_keeps_valid_state():
    now = datetime(2026, 1, 1, tzinfo=UTC)
    review = schedule_review(
        stability=12.0,
        difficulty=4.0,
        fsrs_state=2,
        fsrs_step=0,
        due=now,
        last_review=now - timedelta(days=7),
        score=75,
        now=now,
        enable_fuzzing=False,
    )
    assert review.stability > 0
    assert review.interval_days >= 0
    assert review.lapsed is False


def test_lapse_is_detected():
    now = datetime(2026, 1, 1, tzinfo=UTC)
    review = schedule_review(
        stability=10.0,
        difficulty=4.0,
        fsrs_state=2,
        fsrs_step=0,
        due=now,
        last_review=now - timedelta(days=20),
        score=10,
        now=now,
        enable_fuzzing=False,
    )
    assert review.rating == 1
    assert review.lapsed is True
