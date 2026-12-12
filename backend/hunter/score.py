"""Deterministic rule-based checkability scorer (no LLM)."""

from __future__ import annotations

import datetime as dt
import re
from typing import Callable

from backend.agent import geometry
from backend.contract import AOI, CandidateClaim, Checkability, Claim, ClaimType, Source

FIRST_SENTINEL2_YEAR = 2017
MIN_WIDTH_M = 20.0
MIN_DAYS_AGO = 60

_NARROW_OR_BURIED_RE = re.compile(
    r"\b("
    r"buried|underground|piped|sewer|box\s*drain|culvert|"
    r"covered\s+(?:drain|nala|nallah|nullah|canal|sewer|culvert|trench|channel)|"
    r"footpath|alley|gali|single[- ]lane|1[- ]lane|small\s*drain|narrow\s*drain"
    r")\b",
    re.I,
)
_WIDE_ROAD_RE = re.compile(
    r"\b("
    r"expressway|national\s*highway|state\s*highway|highway|\bnh[- ]?\d+\w?|\bsh[- ]?\d+\w?|"
    r"bypass|ring\s*road|flyover|"
    r"(?:2|two|3|three|4|four|6|six|8|eight)[- ]?lanes?"
    r")\b",
    re.I,
)
_LANE_COUNT_RE = re.compile(r"\b(\d+)\s*-?\s*lanes?\b", re.I)
_SUPPORTED_TYPES = frozenset(ClaimType)
_AUDIT_GEOM_TYPES = frozenset({"LineString", "MultiLineString", "Polygon", "MultiPolygon"})


def to_audit_claim(candidate: CandidateClaim) -> Claim:
    """Build a structured Claim for the auditor agent with ZERO raw article text."""
    qty = f"{candidate.quantity.value:g} {candidate.quantity.unit} " if candidate.quantity else ""
    label = candidate.type.value.replace("_", " ")
    date_part = f", completed {candidate.completion_date.isoformat()}" if candidate.completion_date else ""
    structured_text = f"{qty}{label} at {candidate.place}{date_part}"
    claim_id = (
        candidate.id.replace("cand-", "claim-", 1)
        if candidate.id.startswith("cand-")
        else f"claim-{candidate.id}"
    )
    return Claim(
        id=claim_id,
        type=candidate.type,
        text=structured_text,
        place=candidate.place,
        quantity=candidate.quantity,
        completion_date=candidate.completion_date,
        sources=[Source(title=candidate.source.title[:120], url=candidate.source.url)],
    )


def _expected_width(
    candidate: CandidateClaim,
    osm_width_m: float | None,
) -> tuple[bool, float | None, str]:
    context_text = f"{candidate.text} {candidate.snippet}"
    if _NARROW_OR_BURIED_RE.search(context_text):
        return False, osm_width_m or 4.0, "Feature appears narrow (< 20 m) or buried/covered."

    if candidate.type == ClaimType.ROAD:
        lane_match = _LANE_COUNT_RE.search(context_text)
        lanes = int(lane_match.group(1)) if lane_match else None
        wide_road = _WIDE_ROAD_RE.search(context_text) is not None
        if osm_width_m is not None:
            if osm_width_m >= MIN_WIDTH_M:
                return True, float(osm_width_m), f"OSM width ({osm_width_m:g} m) meets >= 20 m requirement."
            if osm_width_m >= 7.0 and (wide_road or (lanes is not None and lanes >= 2)):
                est = max(MIN_WIDTH_M, round(osm_width_m * 2, 1) if "expressway" in context_text.lower() else MIN_WIDTH_M)
                return (
                    True,
                    est,
                    f"Highway/expressway ({osm_width_m:g} m per carriageway in OSM) meets >= 20 m corridor width.",
                )
            return False, float(osm_width_m), f"OSM width ({osm_width_m:g} m) is below 20 m Sentinel-2 limit."
        if lanes is not None:
            est = round(max(lanes * 3.5, MIN_WIDTH_M if lanes >= 2 else 4.0), 1)
            if lanes >= 2:
                return True, est, f"Expected width >= 20 m ({lanes}-lane road corridor)."
            return False, est, f"Single-lane road ({lanes} lane) is below 20 m Sentinel-2 width."
        if wide_road:
            est = 22.5 if "expressway" in context_text.lower() else MIN_WIDTH_M
            return True, est, "Expected width >= 20 m (highway/expressway/multi-lane road)."
        return False, None, "Road width is unknown and text does not indicate >= 2 lanes or highway."

    if osm_width_m is not None:
        if osm_width_m >= MIN_WIDTH_M:
            return True, float(osm_width_m), f"OSM width ({osm_width_m:g} m) meets >= 20 m requirement."
        return False, float(osm_width_m), f"OSM width ({osm_width_m:g} m) is below 20 m Sentinel-2 limit."

    if candidate.type in (ClaimType.LAKE_RESTORATION, ClaimType.DESILTING):
        return True, 100.0, "Lakes and tanks are 2D basins typically >= 20 m across."

    return False, None, f"{candidate.type.value.replace('_', ' ').capitalize()} is typically narrower than 20 m or requires sub-30 m DEM."


def _check_date(completion_date: dt.date | None, ref_today: dt.date) -> tuple[bool, str]:
    if completion_date is None:
        return False, "No completion date stated; recency cannot be verified."
    if completion_date.year <= FIRST_SENTINEL2_YEAR:
        return False, f"Completion date {completion_date} is not after 2017 (Sentinel-2 baseline)."
    days_ago = (ref_today - completion_date).days
    if days_ago < 0:
        return False, f"Completion date {completion_date} is in the future."
    if days_ago < MIN_DAYS_AGO:
        return False, f"Completion date {completion_date} is only {days_ago} days ago (need >= {MIN_DAYS_AGO})."
    return True, f"Completion date {completion_date} is {days_ago} days ago and after 2017."


_UNSET = object()


def score_candidate(
    candidate: CandidateClaim,
    *,
    locate_fn: Callable[[Claim], tuple[AOI, str]] | None | object = _UNSET,
    today: dt.date | None = None,
) -> tuple[Checkability, tuple[float, float, float, float] | None]:
    """Deterministically score whether a validated candidate claim can be audited from space."""
    resolved_locate = geometry.locate if locate_fn is _UNSET else locate_fn
    reasons: list[str] = []
    type_supported = candidate.type in _SUPPORTED_TYPES
    reasons.append(
        f"Supported claim type: {candidate.type.value}."
        if type_supported
        else f"Unsupported claim type: {candidate.type}."
    )

    osm_located = False
    osm_geom_type: str | None = None
    osm_width_m: float | None = None
    bbox: tuple[float, float, float, float] | None = None

    if resolved_locate is not None:
        try:
            aoi, note = resolved_locate(to_audit_claim(candidate))
            osm_geom_type = aoi.geometry.type
            osm_width_m = aoi.width_m
            bbox = aoi.bbox
            if osm_geom_type in _AUDIT_GEOM_TYPES:
                osm_located = True
                reasons.append(f"Located {osm_geom_type} in OpenStreetMap ({note}).")
            else:
                reasons.append(f"OpenStreetMap returned {osm_geom_type}, need LineString or Polygon.")
        except LookupError as error:
            reasons.append(f"Could not geocode to OSM polygon/line: {error}")
    else:
        reasons.append("OpenStreetMap lookup skipped.")

    expected_width_ok, expected_width_m, width_reason = _expected_width(candidate, osm_width_m)
    reasons.append(width_reason)

    ref_today = today or dt.date.today()
    date_ok, date_reason = _check_date(candidate.completion_date, ref_today)
    reasons.append(date_reason)

    score = round(
        (0.20 if type_supported else 0.0)
        + (0.30 if expected_width_ok else 0.0)
        + (0.25 if date_ok else 0.0)
        + (0.25 if osm_located else 0.0),
        2,
    )
    checkable = bool(type_supported and expected_width_ok and date_ok and osm_located)
    return (
        Checkability(
            claim_id=candidate.id,
            score=score,
            checkable=checkable,
            type_supported=type_supported,
            expected_width_ok=expected_width_ok,
            date_ok=date_ok,
            osm_located=osm_located,
            osm_geometry_type=osm_geom_type,
            expected_width_m=expected_width_m,
            reasons=reasons,
        ),
        bbox,
    )
