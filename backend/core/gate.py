"""The honesty gate: when satellite data cannot answer, say so and say why.

Returns the contract's ``GateResult``. A check only appears when its inputs are known;
an unknown input is never reported as passed.
"""

from __future__ import annotations

from datetime import date

from backend.contract import GateCheck, GateResult, VerdictValue

MIN_WIDTH_M = 20.0  # two 10 m pixels
MAX_CLOUD_FRACTION = 0.30
MIN_DAYS_AFTER_CLAIM = 60  # imagery must be at least this long after the claimed completion
DEM_RESOLUTION_M = 30.0

# Weakest first: the gate allows the weakest cap among the failed checks.
_CAPS = [VerdictValue.CANNOT_TELL, VerdictValue.PARTLY_VISIBLE, VerdictValue.VERIFIED]


def _as_date(value: date | str) -> date:
    return value if isinstance(value, date) else date.fromisoformat(value[:10])


def check(
    *,
    feature_width_m: float | None = None,
    cloud_fraction: float | None = None,
    after_date: date | str | None = None,
    claim_date: date | str | None = None,
    dem_required_resolution_m: float | None = None,
    dem_resolution_m: float = DEM_RESOLUTION_M,
) -> GateResult:
    """``after_date`` is the latest scene used for the "after" composite."""
    checks: list[GateCheck] = []
    caps = [VerdictValue.VERIFIED]

    def add(name, passed, detail, value, threshold, cap):
        checks.append(GateCheck(name=name, passed=passed, detail=detail, value=value, threshold=threshold))
        if not passed:
            caps.append(cap)

    if feature_width_m is not None:
        ok = feature_width_m >= MIN_WIDTH_M
        add(
            "feature_width", ok,
            f"The feature is about {feature_width_m:.1f} m wide; 10 m satellite pixels need at "
            f"least {MIN_WIDTH_M:.0f} m.",
            round(feature_width_m, 1), MIN_WIDTH_M, VerdictValue.CANNOT_TELL,
        )
    if cloud_fraction is not None:
        ok = cloud_fraction <= MAX_CLOUD_FRACTION
        add(
            "cloud_cover", ok,
            f"{cloud_fraction:.0%} of the area has no clear view; the limit is {MAX_CLOUD_FRACTION:.0%}.",
            round(cloud_fraction * 100, 1), MAX_CLOUD_FRACTION * 100, VerdictValue.CANNOT_TELL,
        )
    if after_date is not None and claim_date is not None:
        after, claimed = _as_date(after_date), _as_date(claim_date)
        gap = (after - claimed).days
        if gap < 0:
            detail = f"The latest clear image ({after}) is older than the claimed completion date ({claimed})."
        else:
            detail = (
                f"The latest clear image is {gap} days after the claimed completion; "
                f"at least {MIN_DAYS_AFTER_CLAIM} days are needed."
            )
        add(
            "recency", gap >= MIN_DAYS_AFTER_CLAIM, detail, float(gap), float(MIN_DAYS_AFTER_CLAIM),
            VerdictValue.CANNOT_TELL if gap < 0 else VerdictValue.PARTLY_VISIBLE,
        )
    if dem_required_resolution_m is not None:
        add(
            "dem_resolution", dem_resolution_m <= dem_required_resolution_m,
            f"The question needs terrain detail of {dem_required_resolution_m:.0f} m; the free "
            f"elevation model is {dem_resolution_m:.0f} m.",
            dem_resolution_m, dem_required_resolution_m, VerdictValue.PARTLY_VISIBLE,
        )
    return GateResult(
        passed=all(c.passed for c in checks),
        max_verdict=min(caps, key=_CAPS.index),
        checks=checks,
    )
