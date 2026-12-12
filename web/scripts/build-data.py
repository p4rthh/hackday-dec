"""Rebuild the files the site draws from: cached case data, real elevation grids, the globe texture.

Run from the repository root, in an environment with the backend's dependencies:

    python web/scripts/build-data.py

Nothing here is invented. Elevation is Copernicus GLO-30 (via Microsoft Planetary Computer),
land and rivers are Natural Earth (public domain), the rest is copied from cases/.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path
from urllib.request import urlopen

import numpy as np
import planetary_computer
import pystac_client
import rasterio
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "web" / "data"
PUBLIC = ROOT / "web" / "public" / "data"
ROAD = ROOT / "cases" / "roads" / "ganga-expressway-hardoi"
LAKE = ROOT / "cases" / "water" / "bellandur-spike"
OUTLINE = ROOT / "backend" / "water" / "bellandur-outline.geojson"
NATURAL_EARTH = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/"
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1"


def write(path: Path, value) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(value, separators=(",", ":")) + "\n")


def elevation(corners: list[list[float]], columns: int, rows: int) -> dict:
    """Sample GLO-30 on a grid stretched across four [lon, lat] corners (NW, NE, SE, SW)."""
    nw, ne, se, sw = (np.array(c) for c in corners)
    u = np.linspace(0, 1, columns)[None, :, None]
    v = np.linspace(0, 1, rows)[:, None, None]
    grid = (nw * (1 - u) + ne * u) * (1 - v) + (sw * (1 - u) + se * u) * v
    lon, lat = grid[..., 0], grid[..., 1]

    catalog = pystac_client.Client.open(STAC, modifier=planetary_computer.sign_inplace)
    bbox = [lon.min(), lat.min(), lon.max(), lat.max()]
    values = np.full(lon.shape, np.nan)
    for item in catalog.search(collections=["cop-dem-glo-30"], bbox=bbox).items():
        with rasterio.open(item.assets["data"].href) as src:
            inside = (
                (lon >= src.bounds.left) & (lon <= src.bounds.right)
                & (lat >= src.bounds.bottom) & (lat <= src.bounds.top) & np.isnan(values)
            )
            if inside.any():
                points = np.column_stack([lon[inside], lat[inside]])
                values[inside] = [p[0] for p in src.sample(points)]
    if np.isnan(values).any():
        raise SystemExit("GLO-30 does not cover the whole grid")
    return {
        "columns": columns,
        "rows": rows,
        "corners": corners,
        "min_m": round(float(values.min()), 1),
        "max_m": round(float(values.max()), 1),
        # decimetres, row by row from the north-west corner
        "dm": [int(x) for x in np.round(values * 10).ravel()],
    }


def road() -> None:
    result = json.loads((ROAD / "result.json").read_text())
    for name in ("result.json", "recording.json", "segments.geojson", "centreline.geojson", "claim.json"):
        target = DATA / "ganga" / name.replace(".geojson", ".json")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROAD / name, target)
    PUBLIC.joinpath("ganga").mkdir(parents=True, exist_ok=True)
    for name in ("before", "after"):
        Image.open(ROAD / f"{name}.png").convert("RGB").save(
            PUBLIC / "ganga" / f"{name}.jpg", quality=88, optimize=True, progressive=True
        )
    write(DATA / "ganga" / "dem.json", elevation(result["detail"]["image_corners"], 121, 187))


def lake() -> None:
    def lines(path: Path) -> list:
        return [f["geometry"]["coordinates"] for f in json.loads(path.read_text())["features"]]

    contours = lines(LAKE / "contours.geojson")
    drainage = lines(LAKE / "drainage.geojson")
    outline = json.loads(OUTLINE.read_text())["features"][0]["geometry"]["coordinates"]
    rings = [polygon[0] for polygon in outline]
    lake_points = np.array([p for ring in rings for p in ring])
    west, south = lake_points.min(axis=0) - (0.012, 0.010)
    east, north = lake_points.max(axis=0) + (0.012, 0.010)
    corners = [[west, north], [east, north], [east, south], [west, south]]

    def clip(paths: list, keep: int = 1) -> list:
        out = []
        for path in paths:
            run: list = []
            for x, y in path:
                if west <= x <= east and south <= y <= north:
                    run.append([round(x, 6), round(y, 6)])
                else:
                    if len(run) > keep:
                        out.append(run)
                    run = []
            if len(run) > keep:
                out.append(run)
        return out

    level = json.loads((LAKE / "contours.geojson").read_text())["features"][0]["properties"]["elevation_m"]
    write(DATA / "bellandur" / "layers.json", {
        "level_m": round(level, 1),
        "outline": clip(rings),
        "contour": clip(contours),
        "drainage": clip(drainage),
    })
    ratio = (east - west) * np.cos(np.radians((north + south) / 2)) / (north - south)
    columns = 181
    write(DATA / "bellandur" / "dem.json", elevation(
        [[round(float(x), 6), round(float(y), 6)] for x, y in corners], columns, int(round(columns / ratio))
    ))


def globe() -> None:
    """An equirectangular survey drawing of the Earth: land, rivers and a ten-degree graticule."""
    width, height = 4096, 2048
    ocean, land, coast, river, grid = (24, 47, 72), (172, 138, 94), (230, 212, 178), (122, 168, 198), (44, 72, 100)
    image = Image.new("RGB", (width, height), ocean)
    draw = ImageDraw.Draw(image)

    def project(ring):
        return [((lon + 180) / 360 * width, (90 - lat) / 180 * height) for lon, lat in ring]

    def features(name):
        with urlopen(NATURAL_EARTH + name, timeout=120) as response:
            return json.load(response)["features"]

    for x in range(0, width + 1, width // 36):
        draw.line([(x, 0), (x, height)], fill=grid, width=2)
    for y in range(0, height + 1, height // 18):
        draw.line([(0, y), (width, y)], fill=grid, width=2)
    for feature in features("ne_50m_land.geojson"):
        geometry = feature["geometry"]
        polygons = [geometry["coordinates"]] if geometry["type"] == "Polygon" else geometry["coordinates"]
        for polygon in polygons:
            draw.polygon(project(polygon[0]), fill=land, outline=coast)
            for hole in polygon[1:]:
                draw.polygon(project(hole), fill=ocean, outline=coast)
    for feature in features("ne_50m_rivers_lake_centerlines.geojson"):
        geometry = feature["geometry"]
        if not geometry:
            continue
        paths = [geometry["coordinates"]] if geometry["type"] == "LineString" else geometry["coordinates"]
        for path in paths:
            draw.line(project(path), fill=river, width=2, joint="curve")
    PUBLIC.mkdir(parents=True, exist_ok=True)
    image.save(PUBLIC / "earth.png", optimize=True)


if __name__ == "__main__":
    road()
    lake()
    globe()
    for path in sorted([*DATA.rglob("*.json"), *PUBLIC.rglob("*.*")]):
        print(f"{path.stat().st_size / 1024:8.0f} kB  {path.relative_to(ROOT)}")
