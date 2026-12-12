import pytest

from backend.contract import VerdictValue
from backend.core import gate


@pytest.mark.parametrize("width,passed", [(19.9, False), (20.0, True)])
def test_feature_width_threshold(width, passed):
    result = gate.check(feature_width_m=width)
    assert result.passed is passed
    assert result.max_verdict == (VerdictValue.VERIFIED if passed else VerdictValue.CANNOT_TELL)


@pytest.mark.parametrize("cloud,passed", [(0.30, True), (0.31, False)])
def test_cloud_threshold(cloud, passed):
    result = gate.check(cloud_fraction=cloud)
    assert result.passed is passed
    assert result.checks[0].value == round(cloud * 100, 1)


@pytest.mark.parametrize(
    "after,verdict",
    [
        ("2026-03-31", VerdictValue.CANNOT_TELL),  # older than the claim
        ("2026-05-30", VerdictValue.PARTLY_VISIBLE),  # 59 days
        ("2026-05-31", VerdictValue.VERIFIED),  # 60 days
    ],
)
def test_recency(after, verdict):
    assert gate.check(after_date=after, claim_date="2026-04-01").max_verdict == verdict


def test_coarse_dem_downgrades_and_the_weakest_cap_wins():
    assert gate.check(dem_required_resolution_m=5).max_verdict == VerdictValue.PARTLY_VISIBLE
    both = gate.check(dem_required_resolution_m=5, cloud_fraction=0.9)
    assert both.max_verdict == VerdictValue.CANNOT_TELL
    assert [c.name for c in both.checks] == ["cloud_cover", "dem_resolution"]


def test_unknown_inputs_are_not_reported_as_passed():
    assert gate.check().checks == []
