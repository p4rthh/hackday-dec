"""Run one road audit end to end: fetch, measure, gate, write the artefacts.

The returned dict (also written to ``result.json``) has the contract objects under
``aoi``, ``change``, ``terrain`` and ``gate``; everything else is under ``detail``.
"""

from __future__ import annotations

import json
import time
from concurrent.futures import ThreadPoolExecutor
from dataclasses import asdict
from datetime import date
from pathlib import Path

from shapely.geometry import LineString, mapping
from shapely.ops import substring

from backend.contract import (
    AOI,
    ChangeResult,
    GateResult,
    Geometry,
    Metric,
    ProfilePoint,
    Scene,
    TerrainResult,
    VerdictValue,
)

from ..core import gate
from ..core.stac import S2, fetch_composite, fetch_dem
from ..core.types import Composite, Dem
from .corridor import (
    CorridorChange,
    GradientProfile,
    analyse_corridor,
    gradient_profile,
    mean_slope_deg,
    segments_geojson,
    to_lonlat,
    to_utm,
)
from .render import write_pngs

UNRELIABLE_NOTE = (
    "Ground beside the road changed almost as often as a new road would: the two dates differ by "
    "season, so this pair of images cannot tell. Compare the same green-crop season."
)
UNSEEN_NOTE = (
    "More than half of the line is inconclusive or has no clear view, so the length showing new "
    "surface is not a measure of how much was built."
)
MAX_UNSEEN_SHARE = 0.5
# Room around the corridor for the background (offset) comparison and visual context.
FETCH_BUFFER_M = 400.0


def audit_road(
    centreline: LineString,
    before_window: tuple[str, str],
    after_window: tuple[str, str],
    *,
    out_dir: Path,
    aoi_id: str = "adhoc-road",
    claim_id: str = "adhoc",
    name: str = "Road",
    url_prefix: str | None = None,
    claimed_km: float | None = None,
    claim_date: str | date | None = None,
    half_width_m: float = 15.0,
    road_width_m: float | None = None,
    use_cache: bool = True,
) -> dict:
    """Audit a lon/lat centreline and write result.json, segments.geojson and PNGs to ``out_dir``."""
    out_dir = Path(out_dir)
    started = time.perf_counter()
    line_utm, crs = to_utm(centreline)
    corridor = to_lonlat(line_utm.buffer(half_width_m, cap_style="flat"), crs)

    with ThreadPoolExecutor(max_workers=3) as pool:
        jobs = [
            pool.submit(fetch_composite, corridor, window, buffer_m=FETCH_BUFFER_M, use_cache=use_cache)
            for window in (before_window, after_window)
        ]
        dem_job = pool.submit(fetch_dem, corridor, buffer_m=FETCH_BUFFER_M, use_cache=use_cache)
        before, after = (job.result() for job in jobs)
        dem = dem_job.result()
    fetched = time.perf_counter()

    change = analyse_corridor(centreline, before, after, half_width_m=half_width_m, claimed_km=claimed_km)
    terrain = gradient_profile(centreline, dem)
    gate_result = gate.check(
        feature_width_m=road_width_m,
        cloud_fraction=max(before.cloud_fraction, after.cloud_fraction),
        after_date=after.latest_date,
        claim_date=claim_date,
    )
    note = reliability_note(change)
    if note:
        gate_result = _cannot_tell(gate_result)
    files = write_pngs(out_dir, before, after, centreline, change)
    files["segments"] = "segments.geojson"
    (out_dir / files["segments"]).write_text(json.dumps(segments_geojson(centreline, change)))
    done = time.perf_counter()

    def url(key):
        return f"{url_prefix}/{files[key]}" if url_prefix else None

    min_lon, min_lat, max_lon, max_lat = centreline.bounds
    result = {
        "aoi": AOI(
            id=aoi_id,
            claim_id=claim_id,
            name=name,
            geometry=Geometry(**mapping(centreline)),
            bbox=(min_lon, min_lat, max_lon, max_lat),
            origin="osm",
            width_m=road_width_m,
        ),
        "change": _change_result(aoi_id, centreline, change, terrain, before, after, url),
        "terrain": _terrain_result(aoi_id, centreline, dem, terrain),
        "gate": gate_result,
    }
    result = {key: model.model_dump(mode="json") for key, model in result.items()}
    result["detail"] = {
        "claim_date": str(claim_date) if claim_date else None,
        "reliability_note": note,
        "windows": {"before": list(before.window), "after": list(after.window)},
        "scenes": {"before": before.scenes, "after": after.scenes},
        "thresholds": change.thresholds,
        "gaps": change.gaps,
        "segments": [asdict(s) for s in change.segments],
        "gradient_profile": terrain.profile,
        "gradient_baseline_m": terrain.grade_baseline_m,
        "terrain_note": terrain.note,
        "image_corners": before.grid.corners_lonlat(),
        "files": files,
        "timings_s": {
            "fetch": round(fetched - started, 1),
            "compute": round(done - fetched, 1),
            "total": round(done - started, 1),
        },
    }
    (out_dir / "result.json").write_text(json.dumps(result, indent=1))
    return result


def reliability_note(change: CorridorChange) -> str | None:
    """Why this pair of images cannot support a verdict, or None if it can."""
    if not change.reliable:
        return UNRELIABLE_NOTE
    if change.inconclusive_km + change.unobserved_km > MAX_UNSEEN_SHARE * change.total_km:
        return UNSEEN_NOTE
    return None


def _cannot_tell(result: GateResult) -> GateResult:
    """The contract has no check name for these cases, so cap the verdict directly."""
    return result.model_copy(update={"passed": False, "max_verdict": VerdictValue.CANNOT_TELL})


def _scene(composite: Composite, image_url: str | None) -> Scene:
    """A composite is described by its newest scene and its own cloud share."""
    return Scene(
        date=composite.latest_date,
        collection=S2,
        cloud_cover_pct=round(composite.cloud_fraction * 100, 2),
        image_url=image_url,
    )


def _change_result(
    aoi_id: str,
    centreline: LineString,
    change: CorridorChange,
    terrain: GradientProfile,
    before: Composite,
    after: Composite,
    url,
) -> ChangeResult:
    line_utm, crs = to_utm(centreline)
    observed = [s for s in change.segments if s.mean_d_ndbi is not None]

    def corridor_mean(attribute):
        length = sum(s.to_m - s.from_m for s in observed)
        if not length:
            return None
        return round(sum(getattr(s, attribute) * (s.to_m - s.from_m) for s in observed) / length, 4)

    numbers = [
        ("claimed_length_km", change.claimed_km, "km"),
        ("audited_length_km", change.total_km, "km"),
        ("changed_length_km", change.changed_km, "km"),
        ("unchanged_length_km", change.unchanged_km, "km"),
        ("inconclusive_length_km", change.inconclusive_km, "km"),
        ("unobserved_length_km", change.unobserved_km, "km"),
        ("corridor_half_width_m", change.corridor_half_width_m, "m"),
        ("corridor_area_ha", change.corridor_area_ha, "ha"),
        ("background_changed_fraction", change.background_changed_fraction, "fraction"),
        ("background_segment_fraction", change.background_segment_fraction, "fraction"),
        ("delta_ndbi", corridor_mean("mean_d_ndbi"), "index"),
        ("delta_ndvi", corridor_mean("mean_d_ndvi"), "index"),
        ("delta_brightness", corridor_mean("mean_d_brightness"), "reflectance"),
        ("mean_gradient_pct", terrain.mean_grade_pct, "%"),
    ]
    return ChangeResult(
        aoi_id=aoi_id,
        before=_scene(before, url("before")),
        after=_scene(after, url("after")),
        changed_fraction=round(min(change.changed_km / change.total_km, 1.0), 4),
        changed_area_ha=change.changed_area_ha,
        changed_length_km=change.changed_km,
        metrics=[Metric(name=n, value=v, unit=u) for n, v, u in numbers if v is not None],
        gaps=[
            Geometry(**mapping(to_lonlat(substring(line_utm, g["from_km"] * 1000, g["to_km"] * 1000), crs)))
            for g in change.gaps
        ],
        overlay_url=url("overlay"),
    )


def _terrain_result(
    aoi_id: str, centreline: LineString, dem: Dem, terrain: GradientProfile
) -> TerrainResult:
    return TerrainResult(
        aoi_id=aoi_id,
        dem=terrain.dem_source,
        resolution_m=dem.resolution_m,
        elevation_min_m=terrain.min_elevation_m,
        elevation_max_m=terrain.max_elevation_m,
        mean_slope_deg=mean_slope_deg(centreline, dem),
        max_gradient_pct=terrain.max_grade_pct,
        profile=[
            ProfilePoint(distance_m=p["distance_m"], elevation_m=p["elevation_m"]) for p in terrain.profile
        ],
    )
