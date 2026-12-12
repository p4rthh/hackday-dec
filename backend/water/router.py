import json
import uuid
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel
from shapely.geometry import shape

from backend.agent import config
from backend.agent.geometry import NotLocated, validate_geometry
from backend.contract import Geometry
from backend.core import quota
from backend.core.stac import cache_dir
from backend.roads.corridor import to_utm
from .lakes import audit_lake
from .flow import audit_drain

router = APIRouter(prefix="/water", tags=["water"])


@router.get("")
def stub() -> None:
    raise HTTPException(status_code=501, detail="water: not implemented yet")


CASES_DIR = Path(__file__).resolve().parents[2] / "cases" / "water"


class LakeRequest(BaseModel):
    geometry: Geometry
    before: tuple[date, date]
    after: tuple[date, date]
    claim_date: date | None = None


class DrainRequest(BaseModel):
    geometry: Geometry
    buried: bool = False


def _validate_water_geometry(geometry: Geometry, expected: tuple[str, ...], label: str):
    if geometry.type not in expected:
        allowed = " or ".join(expected)
        raise HTTPException(422, f"{label} geometry must be a {allowed}")
    try:
        geom = shape(geometry.model_dump())
        if geom.is_empty or not geom.is_valid or not geom.bounds:
            raise ValueError(f"Invalid {label.lower()} geometry")
        validate_geometry(geometry)
    except (NotLocated, ValueError, TypeError, IndexError, AttributeError) as error:
        raise HTTPException(422, str(error)) from error
    return geom


def _acquire_raster(http_request: Request) -> quota.Lease:
    if config.demo():
        raise HTTPException(503, "Live raster audits are disabled in demo mode")
    lease, _ = quota.quota.acquire("raster", quota.client_ip(http_request))
    if lease is None:
        raise HTTPException(429, "Raster audit rate limit reached")
    return lease


@router.post("/flow/audit")
def drain_audit(request: DrainRequest, http_request: Request) -> dict:
    line = _validate_water_geometry(request.geometry, ("LineString",), "Drain")
    try:
        if line.length <= 0:
            raise ValueError("Drain line must have positive length")
        if to_utm(line)[0].length > 20000:
            raise ValueError("Drain line must be at most 20 km")
    except (ValueError, TypeError, IndexError) as error:
        raise HTTPException(422, str(error)) from error
    lease = _acquire_raster(http_request)
    slug = uuid.uuid4().hex[:12]
    try:
        return audit_drain(line, out_dir=cache_dir() / "water-audits" / slug, aoi_id=slug,
                           url_prefix=f"/water/files/audits/{slug}", buried=request.buried)
    except LookupError as error:
        raise HTTPException(404, str(error)) from error
    finally:
        lease.release()


@router.post("/lake/audit")
def lake_audit(request: LakeRequest, http_request: Request) -> dict:
    lake = _validate_water_geometry(request.geometry, ("Polygon", "MultiPolygon"), "Lake")
    west, south, east, north = lake.bounds
    if not (west < east and south < north and lake.area > 0):
        raise HTTPException(422, "Invalid lake geometry")
    if request.before[0] > request.before[1] or request.after[0] > request.after[1] or request.before[1] >= request.after[0]:
        raise HTTPException(422, "Date windows must be ordered and non-overlapping")
    lease = _acquire_raster(http_request)
    slug = uuid.uuid4().hex[:12]
    try:
        return audit_lake(lake, tuple(d.isoformat() for d in request.before),
                          tuple(d.isoformat() for d in request.after),
                          out_dir=cache_dir() / "water-audits" / slug, aoi_id=slug,
                          url_prefix=f"/water/files/audits/{slug}", claim_date=request.claim_date)
    except LookupError as error:
        raise HTTPException(404, str(error)) from error
    finally:
        lease.release()


@router.get("/cases")
def cases() -> list[dict]:
    return [json.loads(path.read_text(encoding="utf-8")) for path in sorted(CASES_DIR.glob("*/result.json"))]


@router.get("/files/{kind}/{slug}/{name}")
def file(kind: Literal["cases", "audits"], slug: str, name: str) -> FileResponse:
    root = (CASES_DIR if kind == "cases" else cache_dir() / "water-audits").resolve()
    path = (root / slug / name).resolve()
    if not path.is_relative_to(root) or path.suffix not in (".png", ".json", ".geojson") or not path.is_file():
        raise HTTPException(404, "not found")
    return FileResponse(path)
