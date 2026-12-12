"""Road audit API: a live audit, the cached cases, and their image/GeoJSON files."""

from __future__ import annotations

import json
import uuid
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field
from shapely.geometry import LineString

from backend.contract import Geometry
from backend.core.bounds import is_inside_india

from ..core.stac import cache_dir
from .audit import audit_road
from .corridor import to_utm

CASES_DIR = Path(__file__).resolve().parents[2] / "cases" / "roads"
MIN_LINE_KM, MAX_LINE_KM = 0.2, 20.0

router = APIRouter(prefix="/roads", tags=["roads"])


class AuditRequest(BaseModel):
    centreline: Geometry  # LineString
    before: tuple[date, date]
    after: tuple[date, date]
    claimed_km: float | None = Field(None, gt=0)
    claim_date: date | None = None
    half_width_m: float = Field(15.0, ge=10, le=60)
    road_width_m: float | None = Field(None, gt=0)


def _root(kind: str) -> Path:
    return CASES_DIR if kind == "cases" else cache_dir() / "audits"


def _line(geometry: Geometry) -> LineString:
    if geometry.type != "LineString":
        raise HTTPException(422, "centreline must be a LineString")
    try:
        line = LineString(geometry.coordinates)
        min_lon, min_lat, max_lon, max_lat = line.bounds
    except (ValueError, TypeError) as error:
        raise HTTPException(422, "centreline coordinates are not [longitude, latitude] pairs") from error
    if not (-180 <= min_lon <= max_lon <= 180 and -80 <= min_lat <= max_lat <= 84):
        raise HTTPException(422, "centreline coordinates must be [longitude, latitude]")
    if not is_inside_india(min_lon, min_lat, max_lon, max_lat):
        raise HTTPException(422, "centreline must be inside India")
    length_km = to_utm(line)[0].length / 1000
    if not MIN_LINE_KM <= length_km <= MAX_LINE_KM:
        raise HTTPException(
            422, f"centreline must be {MIN_LINE_KM} to {MAX_LINE_KM:.0f} km long, got {length_km:.2f}"
        )
    return line


@router.post("/audit")
def post_audit(request: AuditRequest) -> dict:
    line = _line(request.centreline)
    for window in (request.before, request.after):
        if window[0] > window[1]:
            raise HTTPException(422, "a date window starts after it ends")
    if request.before[1] >= request.after[0]:
        raise HTTPException(422, "the before window must end before the after window starts")

    slug = uuid.uuid4().hex[:12]
    try:
        return audit_road(
            line,
            tuple(d.isoformat() for d in request.before),
            tuple(d.isoformat() for d in request.after),
            out_dir=_root("audits") / slug,
            aoi_id=slug,
            url_prefix=f"/roads/files/audits/{slug}",
            claimed_km=request.claimed_km,
            claim_date=request.claim_date,
            half_width_m=request.half_width_m,
            road_width_m=request.road_width_m,
        )
    except LookupError as error:  # no usable scene or no elevation tile
        raise HTTPException(404, str(error)) from error


@router.get("/cases")
def get_cases() -> list[dict]:
    """Pre-computed cases, so the demo never depends on a live fetch."""
    return [json.loads(path.read_text()) for path in sorted(CASES_DIR.glob("*/result.json"))]


@router.get("/files/{kind}/{slug}/{name}")
def get_file(kind: Literal["cases", "audits"], slug: str, name: str) -> FileResponse:
    root = _root(kind).resolve()
    path = (root / slug / name).resolve()
    if not path.is_relative_to(root) or path.suffix not in (".png", ".geojson", ".json") or not path.is_file():
        raise HTTPException(404, "not found")
    return FileResponse(path)
