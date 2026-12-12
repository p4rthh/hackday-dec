"""Sample a claimed drain direction against the 30 m elevation model."""

import json
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw
from shapely.geometry import mapping

from backend.contract import FlowResult, GateCheck, GateResult, Geometry, ProfilePoint, VerdictValue
from backend.core.stac import fetch_dem, project_aoi
from backend.roads.corridor import _sample_bilinear


def sample_drain(line, dem):
    projected = project_aoi(line, dem.grid.crs)
    length = projected.length
    if length <= 0:
        raise ValueError("Drain line must have positive length")
    distance = np.linspace(0, length, max(int(np.ceil(length / 30)), 1) + 1)
    inverse = ~dem.grid.affine
    pixels = np.array([inverse * (p.x, p.y) for p in (projected.interpolate(d) for d in distance)]) - 0.5
    elevation = _sample_bilinear(dem.elevation, pixels[:, 0], pixels[:, 1])
    if not np.isfinite(elevation).all():
        raise LookupError("DEM has missing elevation along this drain")
    return distance, elevation


def audit_drain(line, *, out_dir, aoi_id="drain", url_prefix=None, buried=False):
    dem = fetch_dem(line, buffer_m=300)
    distance, elevation = sample_drain(line, dem)
    length = float(distance[-1])
    # One metre is a display threshold, not a measurement uncertainty estimate.
    rises = np.diff(elevation) > 1.0
    uphill_length = float(np.diff(distance)[rises].sum())
    resolvable = length >= 300 and buried is False
    profile = [ProfilePoint(distance_m=round(float(d), 2), elevation_m=round(float(z), 2)) for d, z in zip(distance, elevation)]
    flow = FlowResult(aoi_id=aoi_id, runs_downhill=bool(not rises.any()) if resolvable else None,
                      uphill_length_m=uphill_length if resolvable else None, profile=profile)
    detail = ("Burial status is unknown; surface elevation does not establish the drain bed elevation." if buried is None else
              "A surface elevation model cannot reveal the elevation of a buried drain." if buried else
              "The 30 m elevation model is too coarse for a drain shorter than 300 m." if length < 300 else
              "Coordinates define assumed flow direction. DEM elevations can be influenced by buildings, vegetation and noise; outlet connectivity is not assessed.")
    gate = GateResult(passed=resolvable, max_verdict=VerdictValue.PARTLY_VISIBLE if resolvable else VerdictValue.CANNOT_TELL,
                      checks=[GateCheck(name="dem_resolution", passed=resolvable, detail=detail,
                                        value=round(length, 1), threshold=300)])
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    image = Image.new("RGB", (900, 320), "white")
    draw = ImageDraw.Draw(image)
    low, high = float(elevation.min()), float(elevation.max())
    span = max(high - low, 1.0)
    points = [(50 + 800 * float(d) / length, 270 - 210 * (float(z) - low) / span) for d, z in zip(distance, elevation)]
    draw.line(points, fill="#176f9d", width=3)
    draw.text((50, 12), f"Drain elevation profile: {length:.0f} m, {low:.1f}-{high:.1f} m", fill="black")
    draw.text((50, 285), "Start (assumed upstream)", fill="black")
    draw.text((650, 285), "End (assumed downstream)", fill="black")
    image.save(out_dir / "profile.png")
    (out_dir / "drain.geojson").write_text(json.dumps({"type": "Feature", "properties": {}, "geometry": mapping(line)}), encoding="utf-8")
    result = {"flow": flow.model_dump(mode="json"), "gate": gate.model_dump(mode="json"),
              "detail": {"dem": dem.source, "resolution_m": dem.resolution_m, "length_m": length, "buried": buried,
                         "uphill_threshold_m": 1.0, "note": detail,
                         "uphill_segments": [{"from_m": round(float(distance[i]), 2), "to_m": round(float(distance[i + 1]), 2),
                                               "rise_m": round(float(elevation[i + 1] - elevation[i]), 2)}
                                              for i in np.flatnonzero(rises)] if resolvable else [],
                         "profile_url": f"{url_prefix}/profile.png" if url_prefix else None}}
    (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result
