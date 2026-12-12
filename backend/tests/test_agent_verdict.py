import datetime as dt

import pytest

from backend.agent.context import default_windows
from backend.agent.verdict import decide
from backend.contract import ChangeResult, Claim, GateCheck, GateResult, Metric, TimePoint, VerdictValue

SCENE = {"date": "2026-02-01", "collection": "sentinel-2-l2a", "cloud_cover_pct": 0}
OPEN_GATE = GateResult(passed=True, max_verdict=VerdictValue.VERIFIED, checks=[])


def claim(kind="road", km=None):
    return Claim(id="c", type=kind, text="t", place="p", completion_date="2025-03-31",
                 quantity={"value": km, "unit": "km"} if km else None)


def road(fraction, unchanged=0.0, total=4.0):
    return ChangeResult(
        aoi_id="a", before=SCENE, after=SCENE, changed_fraction=fraction, changed_length_km=fraction * total,
        metrics=[Metric(name="audited_length_km", value=total, unit="km"),
                 Metric(name="unchanged_length_km", value=unchanged, unit="km")],
    )


@pytest.mark.parametrize("change,expected", [
    (road(1.0), VerdictValue.VERIFIED),
    (road(0.3), VerdictValue.PARTLY_VISIBLE),
    (road(0.0, unchanged=3.0), VerdictValue.NO_EVIDENCE),
    (road(0.0, unchanged=0.5), VerdictValue.CANNOT_TELL),  # a missing signal is not evidence
])
def test_road_rules(change, expected):
    assert decide(claim(km=4), change=change, flow=None, gate=OPEN_GATE, width_m=24).value == expected


def test_gate_and_coverage_cap_the_verdict():
    recent = GateResult(passed=False, max_verdict=VerdictValue.PARTLY_VISIBLE, checks=[
        GateCheck(name="recency", passed=False, detail="too recent")])
    assert decide(claim(), change=road(1.0), flow=None, gate=recent, width_m=24).value == VerdictValue.PARTLY_VISIBLE
    # a negative finding is withheld, not softened
    held = decide(claim(), change=road(0.0, unchanged=4.0), flow=None, gate=recent, width_m=24)
    assert held.value == VerdictValue.CANNOT_TELL and "too recent" in held.reasons
    part = decide(claim(km=594), change=road(1.0), flow=None, gate=OPEN_GATE, width_m=24)
    assert part.value == VerdictValue.PARTLY_VISIBLE
    assert decide(claim(), change=road(1.0), flow=None, gate=OPEN_GATE).value == VerdictValue.PARTLY_VISIBLE


def test_two_snapshots_cannot_verify_a_lake():
    def lake(series):
        return ChangeResult(aoi_id="a", before=SCENE, after=SCENE, changed_fraction=0.4, water_area_series=[
            TimePoint(date=dt.date(2020 + i, 1, 1), value=v) for i, v in enumerate(series)])

    two = decide(claim("lake_restoration"), change=lake([10, 40]), flow=None, gate=OPEN_GATE)
    history = decide(claim("lake_restoration"), change=lake([10, 11, 40]), flow=None, gate=OPEN_GATE)
    assert (two.value, history.value) == (VerdictValue.PARTLY_VISIBLE, VerdictValue.VERIFIED)
    flat_two = decide(claim("lake_restoration"), change=lake([10, 10]), flow=None, gate=OPEN_GATE)
    flat_history = decide(claim("lake_restoration"), change=lake([10, 11, 10]), flow=None, gate=OPEN_GATE)
    assert (flat_two.value, flat_history.value) == (VerdictValue.CANNOT_TELL, VerdictValue.NO_EVIDENCE)


def test_nothing_measured_cannot_tell():
    assert decide(claim("drain"), change=None, flow=None, gate=OPEN_GATE).value == VerdictValue.CANNOT_TELL


def test_date_windows_share_a_season_and_respect_the_claim():
    before, after = default_windows(dt.date(2025, 3, 31), dt.date(2026, 12, 12))
    assert after == ("2026-01-15", "2026-03-10") or after[1] == "2026-12-12"
    assert before[0][5:] == after[0][5:] and before[0] < "2025-03-31"
    before, after = default_windows(dt.date(2024, 3, 31), dt.date(2026, 12, 12))
    assert after == ("2026-01-15", "2026-03-10") and before == ("2020-01-15", "2020-03-10")
