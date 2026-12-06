from __future__ import annotations

from app.services.bkt import (
    BKTParams,
    brier_score,
    calibration_from_brier,
    composite_mastery,
    hake_gain,
    update_bkt,
)


def test_correct_evidence_increases_belief():
    update = update_bkt(BKTParams(p_known=0.3), True)
    assert update.posterior > 0.3
    assert update.p_known > update.posterior


def test_incorrect_evidence_decreases_belief():
    update = update_bkt(BKTParams(p_known=0.8), False)
    assert update.posterior < 0.8
    assert 0 <= update.p_known <= 1


def test_bkt_is_bounded_for_extreme_parameters():
    for p in (0.0, 0.5, 1.0):
        for correct in (True, False):
            update = update_bkt(
                BKTParams(p_known=p, p_transit=0.99, p_slip=0.99, p_guess=0.99), correct
            )
            assert 0 <= update.p_known <= 1


def test_brier_and_calibration():
    assert brier_score(1.0, True) == 0
    assert brier_score(1.0, False) == 1
    assert brier_score(0.5, True) == 0.25
    assert calibration_from_brier(0.2) == 0.8


def test_hake_gain_normalises():
    assert hake_gain(0.4, 0.7) == 0.5
    assert hake_gain(1.0, 1.0) == 0
    assert hake_gain(0.7, 0.4) < 0


def test_composite_mastery_weights_sum_to_one():
    perfect = composite_mastery(p_known=1, retrievability=1, performance=1, brier=0)
    assert perfect == 1
    zero = composite_mastery(p_known=0, retrievability=0, performance=0, brier=1)
    assert zero == 0
