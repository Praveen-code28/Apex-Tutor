from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime

from fsrs import Card, Rating, Scheduler, State

from app.services.bkt import clamp01


@dataclass(frozen=True)
class ScheduledReview:
    stability: float
    difficulty: float
    retrievability_pre: float
    due: datetime
    state: int
    step: int
    rating: int
    lapsed: bool
    interval_days: float


def rating_for_score(score: float) -> Rating:
    if score >= 85:
        return Rating.Easy
    if score >= 70:
        return Rating.Good
    if score >= 50:
        return Rating.Hard
    return Rating.Again


def _state(value: int) -> State:
    try:
        return State(int(value))
    except ValueError:
        return State.Learning


def schedule_review(
    *,
    stability: float,
    difficulty: float,
    fsrs_state: int,
    fsrs_step: int,
    due: datetime | None,
    last_review: datetime | None,
    score: float,
    now: datetime | None = None,
    scheduler: Scheduler | None = None,
    enable_fuzzing: bool = False,
) -> ScheduledReview:
    """FSRS-6 review. py-fsrs defaults to the 21-weight FSRS-6 model."""
    now = (now or datetime.now(UTC)).astimezone(UTC)
    scheduler = scheduler or Scheduler(enable_fuzzing=enable_fuzzing)
    rating = rating_for_score(score)

    state = _state(fsrs_state)
    stability_value = float(stability) if stability and stability > 0 else None
    difficulty_value = float(difficulty) if difficulty and difficulty > 0 else None
    due_value = due.astimezone(UTC) if due else now
    last_value = last_review.astimezone(UTC) if last_review else None

    if state is State.Review and stability_value is None:
        state = State.Learning

    card = Card(
        state=state,
        step=max(0, int(fsrs_step)),
        stability=stability_value,
        difficulty=difficulty_value,
        due=due_value,
        last_review=last_value,
    )
    retrievability_pre = scheduler.get_card_retrievability(card, now)

    try:
        reviewed, _log = scheduler.review_card(card, rating, review_datetime=now)
    except (ValueError, TypeError):
        # Never let a malformed legacy row block a learner: restart the card.
        fresh = Card(due=now)
        reviewed, _log = scheduler.review_card(fresh, rating, review_datetime=now)
        retrievability_pre = 0.0

    interval_days = max(0.0, (reviewed.due - now).total_seconds() / 86400)
    lapsed = rating is Rating.Again and state is State.Review

    return ScheduledReview(
        stability=float(reviewed.stability or 0),
        difficulty=float(reviewed.difficulty or 0),
        retrievability_pre=clamp01(retrievability_pre),
        due=reviewed.due,
        state=int(reviewed.state),
        step=int(reviewed.step or 0),
        rating=int(rating),
        lapsed=lapsed,
        interval_days=round(interval_days, 3),
    )
