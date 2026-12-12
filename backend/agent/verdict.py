"""The verdict is decided here, from tool results and the honesty gate. Gemini has no say."""

from __future__ import annotations

from backend.contract import (
    ChangeResult, Claim, ClaimType, FlowResult, GateResult, Verdict, VerdictValue,
)

VERIFIED, PARTLY = VerdictValue.VERIFIED, VerdictValue.PARTLY_VISIBLE
NONE, CANNOT = VerdictValue.NO_EVIDENCE, VerdictValue.CANNOT_TELL
LINEAR = (ClaimType.ROAD, ClaimType.DRAIN)


def metric(change: ChangeResult | None, name: str) -> float | None:
    return next((m.value for m in change.metrics if m.name == name), None) if change else None


def _road(claim: Claim, change: ChangeResult, reasons: list[str]) -> tuple[VerdictValue, str]:
    changed = change.changed_length_km
    if changed is None:
        return CANNOT, "Satellite evidence does not show how much of the road was built."
    audited = metric(change, "audited_length_km") or (changed / change.changed_fraction if change.changed_fraction else None)
    unchanged = metric(change, "unchanged_length_km") or 0.0
    claimed = claim.quantity.value if claim.quantity and claim.quantity.unit == "km" else None
    of = f"{audited:g} km audited" if audited else "the audited line"
    if change.changed_fraction >= 0.85:
        value, text = VERIFIED, f"Satellite evidence shows new surface on {changed:g} km of the {of}."
    elif change.changed_fraction >= 0.15:
        value, text = PARTLY, f"Satellite evidence shows new surface on only {changed:g} km of the {of}."
    elif audited and unchanged >= 0.5 * audited:
        value, text = NONE, (
            f"Satellite evidence does not show new surface: {unchanged:g} km of the {of} is still vegetated."
        )
    else:
        value, text = CANNOT, f"Satellite evidence does not show either way whether the {of} was built."
    if not claimed:
        reasons.append("The claim states no length, so this covers only the line that was audited.")
    if claimed and audited and claimed > 1.2 * audited:
        reasons.append(f"Only {audited:g} km of the claimed {claimed:g} km was audited.")
        value = PARTLY if value == VERIFIED else value
    return value, text


def _water(claim: Claim, change: ChangeResult, reasons: list[str]) -> tuple[VerdictValue, str]:
    before = metric(change, "water_area_before_ha")
    after = metric(change, "water_area_after_ha")
    if before is None and len(change.water_area_series) > 1:
        before, after = change.water_area_series[0].value, change.water_area_series[-1].value
    if before is None or after is None:
        return CANNOT, "Satellite evidence does not show a comparable water spread for both dates."
    gain = (after - before) / before if before else (1.0 if after else 0.0)
    shows = f"Satellite evidence shows open water of {before:g} ha before and {after:g} ha after."
    flat = f"Satellite evidence does not show a larger water spread: {before:g} ha before, {after:g} ha after."
    reasons.append("Water spread also changes with rainfall and season, and floating weeds hide water.")
    if claim.type == ClaimType.LAKE_RESTORATION:
        if gain >= 0.25:
            if len(change.water_area_series) > 2:
                return VERIFIED, shows
            reasons.append("Two snapshots without a water history cannot verify a restoration.")
            return PARTLY, shows
        if gain >= 0.05:
            return PARTLY, shows
        if len(change.water_area_series) > 2:
            return NONE, flat
        reasons.append("Two snapshots without a water history cannot rule a restoration out.")
        return CANNOT, flat
    reasons.append("Depth cannot be measured from space.")
    return (PARTLY, shows) if gain >= 0.05 else (CANNOT, flat)


def _structure(claim: Claim, change: ChangeResult | None, flow: FlowResult | None,
               reasons: list[str]) -> tuple[VerdictValue, str]:
    """Check dams and drains: terrain says whether it could work, only imagery says it was built."""
    if flow:
        if flow.on_drainage_line is False:
            reasons.append("Terrain evidence does not show a drainage line at this location.")
        if flow.runs_downhill is False:
            reasons.append("Terrain evidence does not show a continuous downhill run.")
    seen = change is not None and change.changed_fraction >= (0.5 if claim.type == ClaimType.DRAIN else 0.05)
    if seen:
        return PARTLY, "Satellite evidence shows surface change at the site, but not what was built."
    return CANNOT, "Satellite evidence does not show whether this structure was built."


def decide(
    claim: Claim,
    *,
    change: ChangeResult | None,
    flow: FlowResult | None,
    gate: GateResult,
    width_m: float | None = None,
    notes: list[str] | None = None,
) -> Verdict:
    reasons: list[str] = []
    if claim.type == ClaimType.ROAD and change:
        value, summary = _road(claim, change, reasons)
    elif claim.type in (ClaimType.LAKE_RESTORATION, ClaimType.DESILTING) and change:
        value, summary = _water(claim, change, reasons)
    elif claim.type in (ClaimType.CHECK_DAM, ClaimType.DRAIN) and (change or flow):
        value, summary = _structure(claim, change, flow, reasons)
    else:
        value, summary = CANNOT, "Satellite evidence does not show anything here: no measurement was made."

    order = [CANNOT, PARTLY, VERIFIED]
    cap = gate.max_verdict
    if claim.type in LINEAR and width_m is None:
        reasons.append("The width of the feature is unknown, so full verification is not possible.")
        cap = min(cap, PARTLY, key=order.index)
    if claim.completion_date is None:
        reasons.append("The claim gives no completion date.")
        cap = min(cap, PARTLY, key=order.index)
    reasons += [c.detail for c in gate.checks if not c.passed]
    reasons += notes or []
    capped = value
    if value == NONE:
        # A negative finding is only reported when nothing about the evidence was in doubt.
        if cap == CANNOT or not gate.passed:
            capped = CANNOT
    elif order.index(value) > order.index(cap):
        capped = cap
    if capped != value:
        value = capped
        if value == CANNOT:
            summary = "Satellite evidence does not show enough to judge this claim."

    failed = sum(not c.passed for c in gate.checks)
    confidence = 0.2 if value == CANNOT else {VERIFIED: 0.85, PARTLY: 0.65, NONE: 0.7}[value] - 0.1 * failed
    return Verdict(
        claim_id=claim.id, value=value, confidence=round(max(0.1, confidence), 2),
        summary=summary, reasons=reasons,
    )
