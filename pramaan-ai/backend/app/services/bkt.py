from __future__ import annotations

from dataclasses import dataclass


@dataclass(frozen=True)
class BKTParams:
    p_known: float = 0.30
    p_transit: float = 0.15
    p_slip: float = 0.10
    p_guess: float = 0.20


@dataclass(frozen=True)
class BKTUpdate:
    prior: float
    posterior: float
    p_known: float
    correct: bool

    @property
    def evidence_gain(self) -> float:
        return self.p_known - self.prior


def clamp01(value: float) -> float:
    return max(0.0, min(1.0, float(value)))


def update_bkt(params: BKTParams, correct: bool) -> BKTUpdate:
    """One Bayesian Knowledge Tracing update followed by the learning transition.

    P(L_t | obs) = P(obs | L) P(L) / P(obs)
    P(L_{t+1})  = P(L_t | obs) + (1 - P(L_t | obs)) * P(transit)
    """
    p = clamp01(params.p_known)
    slip = clamp01(params.p_slip)
    guess = clamp01(params.p_guess)
    transit = clamp01(params.p_transit)

    if correct:
        numerator = p * (1 - slip)
        denominator = numerator + (1 - p) * guess
    else:
        numerator = p * slip
        denominator = numerator + (1 - p) * (1 - guess)

    posterior = numerator / denominator if denominator > 1e-12 else p
    posterior = clamp01(posterior)
    next_p = clamp01(posterior + (1 - posterior) * transit)
    return BKTUpdate(prior=p, posterior=posterior, p_known=next_p, correct=correct)


def brier_score(confidence: float, correct: bool) -> float:
    """Brier score for a binary outcome. 0 = perfectly calibrated, 1 = worst."""
    outcome = 1.0 if correct else 0.0
    return clamp01((clamp01(confidence) - outcome) ** 2)


def calibration_from_brier(brier: float) -> float:
    return clamp01(1.0 - brier)


def hake_gain(pre: float, post: float) -> float:
    """Normalised gain: (post - pre) / (1 - pre)."""
    pre = clamp01(pre)
    post = clamp01(post)
    if pre >= 0.999:
        return 0.0
    return round(max(-1.0, min(1.0, (post - pre) / (1.0 - pre))), 12)


def composite_mastery(
    *,
    p_known: float,
    retrievability: float,
    performance: float,
    brier: float | None,
) -> float:
    """Composite Mastery Score.

    45% BKT belief, 25% FSRS recall probability, 20% transfer/teach-back
    performance, 10% calibration. Weights sum to 1.
    """
    calibration = calibration_from_brier(brier) if brier is not None else 0.5
    score = (
        0.45 * clamp01(p_known)
        + 0.25 * clamp01(retrievability)
        + 0.20 * clamp01(performance)
        + 0.10 * calibration
    )
    return round(clamp01(score), 12)
