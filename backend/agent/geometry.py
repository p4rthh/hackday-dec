"""Locate the claimed site: Nominatim geocoding and OSM geometry via Overpass.

The geometry is chosen automatically and can be wrong, so a road or drain is only taken
when its OSM name or reference matches the claim. Otherwise the caller must supply one.
"""

from __future__ import annotations

import hashlib
import json
import math
import re
import threading
import time

import httpx
import shapely
from shapely.geometry import LineString, Point, box, mapping, shape
from shapely.ops import linemerge, polygonize, unary_union

from backend.contract import AOI, Claim, ClaimType, Geometry
from backend.core.bounds import MAX_AOI_AREA_M2, MAX_AOI_BBOX_AREA_M2, is_inside_india
from backend.core.indices import utm_crs_for
from backend.core.stac import project_aoi
from backend.roads.corridor import to_lonlat, to_utm
from backend.roads.osm import OVERPASS_URL, cut_km

from . import config

NOMINATIM_URL = "https://nominatim.openstreetmap.org/search"
USER_AGENT = "GeoAudit-hackathon"
MAX_ROAD_KM, MIN_LINE_KM = 20.0, 0.2
MAX_VERTICES = 2000
GENERIC = set(
    "the of a near at in lake road drain check dam tank canal highway expressway restoration stream "
    "nala nallah kere talab village district section stretch new".split()
)

_lock = threading.Lock()
_last_request = 0.0


class NotLocated(LookupError):
    pass


def _get_json(method: str, url: str, **kwargs):
    """Cached, polite request: at most one per second, with retries on a busy server."""
    global _last_request
    key = hashlib.sha1(json.dumps([method, url, kwargs], sort_keys=True).encode()).hexdigest()[:20]
    path = config.subdir("osm") / f"{key}.json"
    if path.is_file():
        return json.loads(path.read_text(encoding="utf-8"))
    for attempt in range(3):
        with _lock:
            time.sleep(max(0.0, 1.0 - (time.monotonic() - _last_request)))
            _last_request = time.monotonic()
        try:
            response = httpx.request(method, url, headers={"User-Agent": USER_AGENT}, timeout=30, **kwargs)
        except httpx.HTTPError as error:
            raise NotLocated(f"OpenStreetMap could not be reached ({type(error).__name__})") from error
        if response.status_code < 500 and response.status_code != 429:
            break
        time.sleep(3 * (attempt + 1))
    if response.status_code != 200:
        raise NotLocated(f"OpenStreetMap answered {response.status_code}")
    data = response.json()
    path.write_text(json.dumps(data), encoding="utf-8")
    return data


def geocode(query: str) -> list[dict]:
    return _get_json(
        "GET", NOMINATIM_URL,
        params={"q": query, "format": "jsonv2", "limit": 5, "polygon_geojson": 1, "countrycodes": "in"},
    )


def overpass(body: str) -> list[dict]:
    data = _get_json("POST", OVERPASS_URL, data={"data": f"[out:json][timeout:60];({body});out geom;"})
    return data.get("elements", [])


def name_words(place: str) -> list[str]:
    feature = place.split(",")[0]
    return [w for w in re.findall(r"[A-Za-z0-9]+", feature) if w.lower() not in GENERIC and len(w) > 1]


def _matches(tags: dict, words: list[str]) -> bool:
    label = " ".join(str(tags.get(k, "")) for k in ("name", "name:en", "ref", "alt_name")).lower()
    squashed = re.sub(r"[^a-z0-9]", "", label)
    return bool(words) and ("".join(words).lower() in squashed or all(w.lower() in label for w in words))


def _element_shape(element: dict):
    """An Overpass element with ``out geom`` as a shapely line, polygon or point."""
    if element["type"] == "node":
        return Point(element["lon"], element["lat"])
    if element["type"] == "way":
        line = [(p["lon"], p["lat"]) for p in element.get("geometry", [])]
        return LineString(line) if len(line) > 1 else None
    rings = [
        LineString([(p["lon"], p["lat"]) for p in m["geometry"]])
        for m in element.get("members", [])
        if m.get("role") != "inner" and len(m.get("geometry", [])) > 1
    ]
    polygons = list(polygonize(unary_union(rings))) if rings else []
    return unary_union(polygons) if polygons else None


def _anchor(claim: Claim) -> tuple[list[dict], float, float]:
    parts = [p.strip() for p in claim.place.split(",") if p.strip()]
    queries = [", ".join(parts)] + [", ".join(parts[i:]) for i in range(1, len(parts))]
    for query in queries:
        hits = geocode(query)
        if hits:
            return hits, float(hits[0]["lat"]), float(hits[0]["lon"])
    raise NotLocated(f"OpenStreetMap does not know the place '{claim.place}'")


def _regex(words: list[str]) -> str:
    return ".*".join(re.escape(w) for w in words).replace("\\", "\\\\").replace('"', "")


def _road(claim: Claim, lat: float, lon: float, words: list[str]) -> tuple[LineString, float | None, str]:
    if not words:
        raise NotLocated("The claim does not name the road; draw it on the map")
    pattern = _regex(words)
    ref = re.match(r"(NH|SH|MDR)\W*(\d+\w?)$", "".join(words), re.I)
    if ref:
        pattern = f"{ref[1].upper()} ?{ref[2]}"
    around = f"(around:15000,{lat},{lon})"
    ways = overpass(
        f'way["highway"]["name"~"{pattern}",i]{around};way["highway"]["ref"~"{pattern}",i]{around};'
    )
    lines = [s for s in map(_element_shape, ways) if isinstance(s, LineString)]
    if not lines:
        raise NotLocated(f"No road named like '{claim.place.split(',')[0]}' in OpenStreetMap there")
    merged = linemerge(lines)
    longest = max(getattr(merged, "geoms", [merged]), key=lambda g: g.length)
    length_km = to_utm(longest)[0].length / 1000
    limit = MAX_ROAD_KM
    if claim.quantity and claim.quantity.unit == "km":
        limit = min(MAX_ROAD_KM, max(claim.quantity.value, MIN_LINE_KM))
    if length_km < MIN_LINE_KM:
        raise NotLocated("The matching OpenStreetMap road is too short to audit")
    note = f"OSM road matched by name, {min(length_km, limit):.1f} km"
    if length_km > limit:
        longest = cut_km(longest, 0, limit)
        note += f" (first part of a {length_km:.1f} km line)"
    widths = [w for w in (_width(e.get("tags", {})) for e in ways) if w]
    return longest, _typical(widths), note


def _typical(widths: list[float]) -> float | None:
    """The median tagged width, so one narrow ramp does not rule out the whole road."""
    return sorted(widths)[len(widths) // 2] if widths else None


def _width(tags: dict) -> float | None:
    for key, factor in (("width", 1.0), ("lanes", 3.5)):
        found = re.match(r"\s*([\d.]+)", str(tags.get(key, "")))
        if found:
            return round(float(found[1]) * factor, 1)
    return None


def to_utm_area(geom) -> float:
    return project_aoi(geom, utm_crs_for(geom)).area


def _lake(claim: Claim, hits: list[dict], lat: float, lon: float, words: list[str]):
    for hit in hits:
        geo = hit.get("geojson") or {}
        water = hit.get("type") in ("water", "reservoir", "lake", "pond") or hit.get("category") == "water"
        if water and geo.get("type") in ("Polygon", "MultiPolygon"):
            return shape(geo), None, "OSM water polygon found by name"
    around = f"(around:3000,{lat},{lon})"
    elements = overpass(f'way["natural"="water"]{around};relation["natural"="water"]{around};')
    found = [(e, s) for e in elements if (s := _element_shape(e)) is not None and s.area > 0]
    named = [(e, s) for e, s in found if _matches(e.get("tags", {}), words)]
    if not found:
        raise NotLocated("OpenStreetMap has no water polygon near that place; draw it on the map")
    element, geom = max(named or found, key=lambda pair: pair[1].area)
    note = "OSM water polygon matched by name" if named else "Largest OSM water body within 3 km (name not matched)"
    return geom, None, note


def _waterway(claim: Claim, lat: float, lon: float, words: list[str]):
    around = f"(around:5000,{lat},{lon})"
    if claim.type == ClaimType.CHECK_DAM:
        dams = overpass(f'way["waterway"~"^(dam|weir)$"]{around};node["waterway"~"^(dam|weir)$"]{around};')
        found = [(e, s) for e in dams if (s := _element_shape(e)) is not None]
        named = [(e, s) for e, s in found if _matches(e.get("tags", {}), words)]
        if not named:
            raise NotLocated("OpenStreetMap has no dam or weir with that name there; mark it on the map")
        line, crs = to_utm(LineString([named[0][1].centroid, named[0][1].centroid]))
        circle = to_lonlat(Point(line.coords[0]).buffer(200), crs)
        return circle, None, "200 m circle around the OSM dam"
    ways = overpass(f'way["waterway"~"^(drain|canal|ditch|stream)$"]{around};')
    named = [e for e in ways if _matches(e.get("tags", {}), words)]
    if not named:
        raise NotLocated("OpenStreetMap has no drain with that name there; draw it on the map")
    merged = linemerge([s for s in map(_element_shape, named) if isinstance(s, LineString)])
    longest = max(getattr(merged, "geoms", [merged]), key=lambda g: g.length)
    length_km = to_utm(longest)[0].length / 1000
    if length_km > MAX_ROAD_KM:
        longest = cut_km(longest, 0, MAX_ROAD_KM)
    widths = [w for w in (_width(e.get("tags", {})) for e in named) if w]
    return longest, _typical(widths), "OSM waterway matched by name"


def _check_bounds(geom) -> tuple[float, float, float, float]:
    if shapely.count_coordinates(geom) > MAX_VERTICES:
        raise NotLocated(f"Geometry has too many vertices (max {MAX_VERTICES})")
    west, south, east, north = geom.bounds
    if not (math.isfinite(west) and -180 <= west <= east <= 180 and -80 <= south <= north <= 84):
        raise NotLocated("Geometry coordinates must be [longitude, latitude]")
    if not is_inside_india(west, south, east, north):
        raise NotLocated("Audit area must be inside India")
    if (east - west) > 0.5 or (north - south) > 0.5:
        raise NotLocated("The area is too large to audit (more than about 50 km across)")
    if geom.geom_type in ("Polygon", "MultiPolygon") and to_utm_area(geom) > MAX_AOI_AREA_M2:
        raise NotLocated("The area is too large to audit (over 50 sq km)")
    if to_utm_area(box(west, south, east, north)) > MAX_AOI_BBOX_AREA_M2:
        raise NotLocated("The area bounding box is too large to audit")
    return west, south, east, north


def validate_geometry(geometry: Geometry) -> None:
    try:
        geom = shape(geometry.model_dump())
    except (ValueError, TypeError, IndexError, AttributeError) as error:
        raise NotLocated("The supplied geometry is not valid GeoJSON") from error
    if geom.is_empty:
        raise NotLocated("The supplied geometry is empty")
    _check_bounds(geom)


def _build(claim: Claim, geom, origin: str, width: float | None) -> AOI:
    if geom.geom_type in ("Polygon", "MultiPolygon", "LineString", "MultiLineString"):
        geom = geom.simplify(0.00005)
    west, south, east, north = _check_bounds(geom)
    geometry = json.loads(json.dumps(mapping(geom)))
    digest = hashlib.sha1(json.dumps(geometry, sort_keys=True).encode()).hexdigest()[:10]
    return AOI(
        id=f"aoi-{digest}", claim_id=claim.id, name=claim.place, geometry=Geometry(**geometry),
        bbox=(west, south, east, north), origin=origin, width_m=width,
    )


def user_aoi(claim: Claim, geometry: Geometry, width_m: float | None = None) -> AOI:
    try:
        geom = shape(geometry.model_dump())
        return _build(claim, geom, "user", width_m)
    except (ValueError, TypeError, IndexError, AttributeError) as error:
        raise NotLocated("The supplied geometry is not valid GeoJSON") from error


def locate(claim: Claim) -> tuple[AOI, str]:
    hits, lat, lon = _anchor(claim)
    words = name_words(claim.place)
    if claim.type == ClaimType.ROAD:
        geom, width, note = _road(claim, lat, lon, words)
    elif claim.type in (ClaimType.LAKE_RESTORATION, ClaimType.DESILTING):
        geom, width, note = _lake(claim, hits, lat, lon, words)
    else:
        geom, width, note = _waterway(claim, lat, lon, words)
    return _build(claim, geom, "osm", width), note
