"""Road centrelines from OpenStreetMap via the Overpass API."""

from __future__ import annotations

import time

import httpx
from shapely.geometry import LineString
from shapely.ops import substring

from ..core.indices import utm_crs_for
from ..core.stac import project_aoi
from .corridor import to_lonlat

OVERPASS_URL = "https://overpass-api.de/api/interpreter"
USER_AGENT = "geoaudit-hackday/0.1"


def fetch_way(way_id: int, timeout: float = 90) -> LineString:
    """Geometry of one OSM way as a lon/lat LineString."""
    for attempt in range(3):  # the public server often answers 502/504 when busy
        response = httpx.post(
            OVERPASS_URL,
            data={"data": f"[out:json][timeout:60];way({int(way_id)});out geom;"},
            headers={"User-Agent": USER_AGENT},
            timeout=timeout,
        )
        if response.status_code < 500 and response.status_code != 429:
            break
        time.sleep(5 * (attempt + 1))
    response.raise_for_status()
    elements = response.json().get("elements", [])
    if not elements:
        raise LookupError(f"OSM way {way_id} not found")
    return LineString([(p["lon"], p["lat"]) for p in elements[0]["geometry"]])


def cut_km(line: LineString, start_km: float, end_km: float) -> LineString:
    """The stretch of a lon/lat line between two distances along it."""
    crs = utm_crs_for(line)
    return to_lonlat(substring(project_aoi(line, crs), start_km * 1000, end_km * 1000), crs)
