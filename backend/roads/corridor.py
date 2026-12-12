"""Corridor change and gradient along a road centreline. Deterministic; no network, no LLM.

``audit.py`` maps these internal results onto ``backend.contract``.

A pixel counts as **new paved-like surface** only if all of these hold between the
"before" and "after" composites (``Thresholds``):

* NDBI rose by at least 0.10        (surface became more built-up / bare)
* NDVI fell by at least 0.15        (vegetation that was there is gone)
* after NDVI is at most 0.25        (nothing green is left)
* after brightness is at least 0.07 (not water or shadow)

Brightness is a floor, not a required rise: finished asphalt is darker than dry
soil, so demanding a rise misses finished road.

A 100 m segment "shows change" when at least 35% of its clear pixels pass.

**A missing signal is not evidence by itself.** A segment is reported as ``unchanged``
(a gap) only when there is positive evidence that nothing was built: at least half
of it was growing vegetation "before" and is **still growing it "after"** (NDVI at
least 0.35 on both dates). Otherwise it is ``inconclusive``: ground that was
already bare, or a finished road whose grassed verges blur the signal, looks like
neither.

A "changed" result is only trustworthy when the same test stays quiet on control
strips 250 m either side. If more than 25% of their segments pass, the two dates
differ by season, ``reliable`` is False and the gate caps the verdict at "Cannot
tell from space". Compare the same green-crop season (in north India, January to
mid-March) for a usable result.

What this cannot do: at 10 m, fresh asphalt, concrete and bare compacted earth look
alike, so a "changed" segment means new paved-like or cleared surface, not a
finished road.
"""

from __future__ import annotations

from dataclasses import asdict, dataclass, field

import numpy as np
from pyproj import Transformer
from shapely.geometry import LineString, mapping
from shapely.ops import substring, transform as shp_transform

from ..core.indices import area_ha, compute_indices, delta_maps, utm_crs_for
from ..core.stac import inside_mask, project_aoi
from ..core.types import Composite, Dem

CHANGED, UNCHANGED, INCONCLUSIVE, NO_DATA = "changed", "unchanged", "inconclusive", "no_data"
DEM_NOTE = (
    "Copernicus GLO-30 was surveyed in 2011-2015 at 30 m, so this is the gradient of the ground "
    "along the alignment (including any vegetation or buildings then), not of the finished road."
)


@dataclass(frozen=True)
class Thresholds:
    d_ndbi_min: float = 0.10
    d_ndvi_max: float = -0.15
    after_ndvi_max: float = 0.25
    after_brightness_min: float = 0.07
    segment_changed_fraction: float = 0.35
    min_valid_fraction: float = 0.5
    green_ndvi: float = 0.35  # growing vegetation
    still_green_fraction: float = 0.5  # share green on both dates before a gap is reported
    background_max: float = 0.25  # share of control segments passing before the pair is unreliable


@dataclass
class Segment:
    index: int
    from_m: float
    to_m: float
    status: str
    changed_fraction: float | None
    still_green_fraction: float | None = None  # share of clear pixels green on both dates
    mean_d_ndbi: float | None = None
    mean_d_ndvi: float | None = None
    mean_d_brightness: float | None = None


@dataclass
class CorridorChange:
    total_km: float
    claimed_km: float
    changed_km: float
    unchanged_km: float
    inconclusive_km: float
    unobserved_km: float
    reliable: bool  # False when the control strips change as if the season, not the works, moved
    changed_area_ha: float
    corridor_area_ha: float
    corridor_half_width_m: float
    background_changed_fraction: float | None  # same test on lines offset to both sides
    background_segment_fraction: float | None  # share of those offset segments that pass
    thresholds: dict
    gaps: list[dict] = field(default_factory=list)
    segments: list[Segment] = field(default_factory=list)

    def to_dict(self) -> dict:
        return asdict(self)


@dataclass
class GradientProfile:
    max_grade_pct: float
    mean_grade_pct: float
    min_elevation_m: float
    max_elevation_m: float
    profile: list[dict]  # {distance_m, elevation_m, grade_pct}
    grade_baseline_m: float
    dem_source: str = "cop-dem-glo-30"
    note: str = DEM_NOTE

    def to_dict(self) -> dict:
        return asdict(self)


def to_utm(line: LineString) -> tuple[LineString, str]:
    crs = utm_crs_for(line)
    return project_aoi(line, crs), crs


def to_lonlat(geom, crs: str):
    back = Transformer.from_crs(crs, "EPSG:4326", always_xy=True)
    return shp_transform(back.transform, geom)


def split_line(line_utm: LineString, segment_m: float = 100.0) -> list[tuple[float, float, LineString]]:
    """Consecutive (from_m, to_m, geometry) pieces; a stub under 1 m is dropped."""
    pieces, start = [], 0.0
    while line_utm.length - start >= 1.0:
        end = min(start + segment_m, line_utm.length)
        pieces.append((start, end, substring(line_utm, start, end)))
        start = end
    return pieces


def paved_change_mask(before_idx: dict, after_idx: dict, t: Thresholds = Thresholds()):
    """(changed, valid) boolean rasters for the whole grid."""
    delta = delta_maps(before_idx, after_idx)
    valid = np.all([np.isfinite(delta[k]) for k in ("ndbi", "ndvi", "brightness")], axis=0)
    with np.errstate(invalid="ignore"):
        changed = (
            valid
            & (delta["ndbi"] >= t.d_ndbi_min)
            & (delta["ndvi"] <= t.d_ndvi_max)
            & (after_idx["ndvi"] <= t.after_ndvi_max)
            & (after_idx["brightness"] >= t.after_brightness_min)
        )
    return changed, valid


def _mean(values: np.ndarray) -> float | None:
    values = values[np.isfinite(values)]
    return round(float(values.mean()), 4) if values.size else None


def _segment_stats(pieces, half_width_m, grid, changed, valid):
    for start, end, geom in pieces:
        mask = inside_mask(geom.buffer(half_width_m, cap_style="flat"), grid)
        n, n_valid = int(mask.sum()), int((mask & valid).sum())
        fraction = float((mask & changed).sum()) / n_valid if n_valid else None
        yield start, end, mask, n, n_valid, fraction


def _background(line_utm, half_width_m, segment_m, offset_m, grid, changed, valid, t):
    fractions, pixels_changed, pixels_valid = [], 0, 0
    for side in (offset_m, -offset_m):
        shifted = line_utm.offset_curve(side)
        parts = getattr(shifted, "geoms", [shifted])
        for part in parts:
            for _, _, mask, n, n_valid, fraction in _segment_stats(
                split_line(part, segment_m), half_width_m, grid, changed, valid
            ):
                if n and n_valid >= t.min_valid_fraction * n:
                    fractions.append(fraction)
                    pixels_changed += int((mask & changed).sum())
                    pixels_valid += n_valid
    if not fractions:
        return None, None
    passing = sum(f >= t.segment_changed_fraction for f in fractions) / len(fractions)
    return round(pixels_changed / pixels_valid, 3), round(passing, 3)


def _gaps(segments: list[Segment]) -> list[dict]:
    """Merge consecutive unchanged segments into stretches."""
    gaps: list[list[Segment]] = []
    previous = None
    for seg in segments:
        if seg.status == UNCHANGED:
            if previous is not None and previous.status == UNCHANGED:
                gaps[-1].append(seg)
            else:
                gaps.append([seg])
        previous = seg
    return [
        {
            "from_km": round(run[0].from_m / 1000, 3),
            "to_km": round(run[-1].to_m / 1000, 3),
            "length_m": round(run[-1].to_m - run[0].from_m, 1),
        }
        for run in gaps
    ]


def analyse_corridor(
    centreline: LineString,
    before: Composite,
    after: Composite,
    *,
    half_width_m: float = 15.0,
    segment_m: float = 100.0,
    claimed_km: float | None = None,
    thresholds: Thresholds = Thresholds(),
    background_offset_m: float = 250.0,
) -> CorridorChange:
    """``centreline`` is lon/lat; ``before`` and ``after`` must share one grid."""
    if before.grid != after.grid:
        raise ValueError("before and after composites are on different grids")
    grid = before.grid
    line_utm = project_aoi(centreline, grid.crs)
    before_idx, after_idx = compute_indices(before.bands), compute_indices(after.bands)
    delta = delta_maps(before_idx, after_idx)
    changed, valid = paved_change_mask(before_idx, after_idx, thresholds)

    bg_pixels, bg_segments = _background(
        line_utm, half_width_m, segment_m, background_offset_m, grid, changed, valid, thresholds
    )
    reliable = bg_segments is None or bg_segments <= thresholds.background_max
    with np.errstate(invalid="ignore"):
        still_green = (
            valid
            & (before_idx["ndvi"] >= thresholds.green_ndvi)
            & (after_idx["ndvi"] >= thresholds.green_ndvi)
        )

    segments: list[Segment] = []
    corridor = np.zeros(grid.shape, dtype=bool)
    pieces = split_line(line_utm, segment_m)
    for i, (start, end, mask, n, n_valid, fraction) in enumerate(
        _segment_stats(pieces, half_width_m, grid, changed, valid)
    ):
        corridor |= mask
        if not n or n_valid < thresholds.min_valid_fraction * n:
            segments.append(Segment(i, round(start, 1), round(end, 1), NO_DATA, None))
            continue
        green = float((mask & still_green).sum()) / n_valid
        if fraction >= thresholds.segment_changed_fraction:
            status = CHANGED
        elif green >= thresholds.still_green_fraction:
            status = UNCHANGED
        else:
            status = INCONCLUSIVE
        segments.append(Segment(
            i, round(start, 1), round(end, 1), status, round(fraction, 3),
            still_green_fraction=round(green, 3),
            mean_d_ndbi=_mean(delta["ndbi"][mask]),
            mean_d_ndvi=_mean(delta["ndvi"][mask]),
            mean_d_brightness=_mean(delta["brightness"][mask]),
        ))

    def km(status):
        return round(sum(s.to_m - s.from_m for s in segments if s.status == status) / 1000, 3)

    total_km = round(line_utm.length / 1000, 3)
    return CorridorChange(
        total_km=total_km,
        claimed_km=claimed_km if claimed_km is not None else total_km,
        changed_km=km(CHANGED),
        unchanged_km=km(UNCHANGED),
        inconclusive_km=km(INCONCLUSIVE),
        unobserved_km=km(NO_DATA),
        reliable=reliable,
        changed_area_ha=round(area_ha(changed & corridor, grid), 2),
        corridor_area_ha=round(area_ha(corridor, grid), 2),
        corridor_half_width_m=half_width_m,
        background_changed_fraction=bg_pixels,
        background_segment_fraction=bg_segments,
        thresholds=asdict(thresholds),
        gaps=_gaps(segments),
        segments=segments,
    )


def segments_geojson(centreline: LineString, change: CorridorChange) -> dict:
    """Corridor segment polygons in lon/lat with their status."""
    line_utm, crs = to_utm(centreline)
    features = []
    for seg in change.segments:
        polygon = substring(line_utm, seg.from_m, seg.to_m).buffer(
            change.corridor_half_width_m, cap_style="flat"
        )
        features.append({
            "type": "Feature",
            "geometry": mapping(to_lonlat(polygon, crs)),
            "properties": asdict(seg),
        })
    return {"type": "FeatureCollection", "features": features}


def _sample_bilinear(array: np.ndarray, cols: np.ndarray, rows: np.ndarray) -> np.ndarray:
    """Sample at fractional pixel-centre coordinates, clamped to the array edge."""
    cols = np.clip(cols, 0, array.shape[1] - 1)
    rows = np.clip(rows, 0, array.shape[0] - 1)
    c0, r0 = np.floor(cols).astype(int), np.floor(rows).astype(int)
    c1 = np.minimum(c0 + 1, array.shape[1] - 1)
    r1 = np.minimum(r0 + 1, array.shape[0] - 1)
    fc, fr = cols - c0, rows - r0
    top = array[r0, c0] * (1 - fc) + array[r0, c1] * fc
    bottom = array[r1, c0] * (1 - fc) + array[r1, c1] * fc
    return top * (1 - fr) + bottom * fr


def gradient_profile(
    centreline: LineString,
    dem: Dem,
    *,
    step_m: float = 30.0,
    smooth_samples: int = 5,
    baseline_m: float = 300.0,
) -> GradientProfile:
    """Elevation and grade along the line. Grade is taken over ``baseline_m`` to damp DEM noise."""
    line_utm = project_aoi(centreline, dem.grid.crs)
    count = max(int(round(line_utm.length / step_m)), 1) + 1
    distance = np.linspace(0, line_utm.length, count)
    points = [line_utm.interpolate(d) for d in distance]
    inverse = ~dem.grid.affine
    pixel = np.array([inverse * (p.x, p.y) for p in points]) - 0.5
    elevation = _sample_bilinear(dem.elevation, pixel[:, 0], pixel[:, 1])
    finite = np.isfinite(elevation)
    if not finite.any():
        raise LookupError("The elevation model has no data along this line")
    elevation = np.interp(distance, distance[finite], elevation[finite])

    pad = smooth_samples // 2
    kernel = np.ones(smooth_samples) / smooth_samples
    smooth = np.convolve(np.pad(elevation, pad, mode="edge"), kernel, mode="valid")[:count]

    spacing = distance[1] - distance[0]
    span = min(max(int(round(baseline_m / spacing)), 1), count - 1)
    start = np.clip(np.arange(count) - span // 2, 0, count - 1 - span)
    grade = (smooth[start + span] - smooth[start]) / (distance[start + span] - distance[start]) * 100

    return GradientProfile(
        max_grade_pct=round(float(np.abs(grade).max()), 2),
        mean_grade_pct=round(float(np.abs(grade).mean()), 2),
        min_elevation_m=round(float(smooth.min()), 1),
        max_elevation_m=round(float(smooth.max()), 1),
        profile=[
            {"distance_m": round(float(d), 1), "elevation_m": round(float(z), 2), "grade_pct": round(float(g), 2)}
            for d, z, g in zip(distance, smooth, grade)
        ],
        grade_baseline_m=round(float(span * spacing), 1),
    )


def mean_slope_deg(centreline: LineString, dem: Dem, half_width_m: float = 30.0) -> float:
    """Mean terrain slope of the DEM pixels along the corridor."""
    corridor = project_aoi(centreline, dem.grid.crs).buffer(half_width_m, cap_style="flat")
    dz_dy, dz_dx = np.gradient(dem.elevation.astype("float64"), abs(dem.grid.affine.e), dem.grid.affine.a)
    slope = np.degrees(np.arctan(np.hypot(dz_dx, dz_dy)))
    values = slope[inside_mask(corridor, dem.grid, all_touched=True) & np.isfinite(slope)]
    return round(float(values.mean()), 2) if values.size else 0.0
