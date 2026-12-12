import json
import uuid
from datetime import date
from pathlib import Path
from typing import Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel
from shapely.geometry import shape

from backend.contract import Geometry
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


@router.post("/flow/audit")
def drain_audit(request: DrainRequest) -> dict:
    if request.geometry.type != "LineString":
        raise HTTPException(422, "Drain geometry must be a LineString")
    try:
        line = shape(request.geometry.model_dump())
        if line.is_empty or not line.is_valid or line.length <= 0:
            raise ValueError("Drain line must have positive length")
        west, south, east, north = line.bounds
        if not (-180 <= west <= east <= 180 and -80 <= south <= north <= 84):
            raise ValueError("Drain coordinates must be longitude and latitude")
        if to_utm(line)[0].length > 20000:
            raise ValueError("Drain line must be at most 20 km")
    except (ValueError, TypeError, IndexError) as error:
        raise HTTPException(422, str(error)) from error
    slug = uuid.uuid4().hex[:12]
    try:
        return audit_drain(line, out_dir=cache_dir() / "water-audits" / slug, aoi_id=slug,
                           url_prefix=f"/water/files/audits/{slug}", buried=request.buried)
    except LookupError as error:
        raise HTTPException(404, str(error)) from error


@router.post("/lake/audit")
def lake_audit(request: LakeRequest) -> dict:
    if request.geometry.type not in ("Polygon", "MultiPolygon"):
        raise HTTPException(422, "Lake geometry must be a Polygon or MultiPolygon")
    try:
        lake = shape(request.geometry.model_dump())
        if lake.is_empty or not lake.is_valid or not lake.bounds:
            raise ValueError("Invalid lake geometry")
        west, south, east, north = lake.bounds
        if not (-180 <= west < east <= 180 and -80 <= south < north <= 84):
            raise ValueError("Lake coordinates must be longitude and latitude")
    except (ValueError, TypeError, IndexError) as error:
        raise HTTPException(422, str(error)) from error
    if request.before[0] > request.before[1] or request.after[0] > request.after[1] or request.before[1] >= request.after[0]:
        raise HTTPException(422, "Date windows must be ordered and non-overlapping")
    slug = uuid.uuid4().hex[:12]
    try:
        return audit_lake(lake, tuple(d.isoformat() for d in request.before),
                          tuple(d.isoformat() for d in request.after),
                          out_dir=cache_dir() / "water-audits" / slug, aoi_id=slug,
                          url_prefix=f"/water/files/audits/{slug}", claim_date=request.claim_date)
    except LookupError as error:
        raise HTTPException(404, str(error)) from error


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
