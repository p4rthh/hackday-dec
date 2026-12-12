"""Sentinel-2 L2A composites and Copernicus GLO-30 DEM from Microsoft Planetary Computer.

No API key: asset URLs are signed with the ``planetary-computer`` package.
Results are cached on disk under ``cache/`` (override with ``GEOAUDIT_CACHE``).
"""

from __future__ import annotations

import hashlib
import json
import math
import os
from dataclasses import asdict
from pathlib import Path

import numpy as np
import planetary_computer
import pystac_client
from odc.stac import configure_rio, load as odc_load
from pyproj import Transformer
from pystac_client.stac_api_io import StacApiIO
from rasterio.features import geometry_mask
from shapely.geometry import mapping, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import transform as shp_transform

from .indices import utm_crs_for
from .types import Composite, Dem, Grid

STAC_URL = "https://planetarycomputer.microsoft.com/api/stac/v1"
S2 = "sentinel-2-l2a"
DEM_COLLECTION = "cop-dem-glo-30"
BANDS = ("B02", "B03", "B04", "B08", "B11")
# Scene Classification Layer values that are not a clear view of the ground:
# no data, saturated, cloud shadow, cloud medium/high, cirrus, snow.
SCL_BAD = (0, 1, 3, 8, 9, 10, 11)
# Scenes from processing baseline 04.00 on carry a +1000 digital-number offset.
OFFSET_BASELINE = 4.0

_CACHE_VERSION = 2
_THREADS = 16


def cache_dir() -> Path:
    root = Path(os.environ.get("GEOAUDIT_CACHE") or Path(__file__).resolve().parents[2] / "cache")
    root.mkdir(parents=True, exist_ok=True)
    ignore = root / ".gitignore"
    if not ignore.exists():
        ignore.write_text("*\n")
    return root


def cache_key(aoi: BaseGeometry, window: tuple[str, str], collection: str, **params) -> str:
    payload = {
        "v": _CACHE_VERSION,
        "aoi": shp_transform(lambda x, y, z=None: (np.round(x, 6), np.round(y, 6)), aoi).wkt,
        "window": list(window),
        "collection": collection,
        **params,
    }
    return hashlib.sha1(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:20]


def project_aoi(aoi: BaseGeometry, crs: str) -> BaseGeometry:
    to_utm = Transformer.from_crs("EPSG:4326", crs, always_xy=True)
    return shp_transform(to_utm.transform, aoi)


def _extent(aoi: BaseGeometry, buffer_m: float, resolution: float):
    """UTM CRS plus buffered bounds of the AOI, snapped to the pixel size."""
    crs = utm_crs_for(aoi)
    minx, miny, maxx, maxy = project_aoi(aoi, crs).bounds
    snap_down = lambda v: math.floor(v / resolution) * resolution
    snap_up = lambda v: math.ceil(v / resolution) * resolution
    return crs, (
        snap_down(minx - buffer_m),
        snap_down(miny - buffer_m),
        snap_up(maxx + buffer_m),
        snap_up(maxy + buffer_m),
    )


def _lonlat_bbox(crs: str, bounds) -> list[float]:
    return list(Transformer.from_crs(crs, "EPSG:4326", always_xy=True).transform_bounds(*bounds))


def _search(collection: str, bbox, window: tuple[str, str] | None = None, query=None) -> list:
    catalog = pystac_client.Client.open(STAC_URL, stac_io=StacApiIO(timeout=30))
    search = catalog.search(
        collections=[collection],
        bbox=bbox,
        datetime="/".join(window) if window else None,
        query=query,
        max_items=500,
    )
    return list(search.items())


def _baseline(item) -> float:
    try:
        return float(item.properties.get("s2:processing_baseline") or 0)
    except ValueError:
        return 0.0


def _load(items, bands, crs, bounds, resolution, resampling):
    configure_rio(cloud_defaults=True, GDAL_HTTP_MAX_RETRY=4, GDAL_HTTP_RETRY_DELAY=1)
    left, bottom, right, top = bounds
    ds = odc_load(
        items,
        bands=list(bands),
        crs=crs,
        resolution=resolution,
        x=(left, right),
        y=(bottom, top),
        groupby="solar_day" if items[0].collection_id == S2 else "id",
        resampling=resampling,
        patch_url=planetary_computer.sign,
        chunks={},
    )
    return ds.compute(scheduler="threads", num_workers=_THREADS)


def _grid_of(ds, crs: str) -> Grid:
    geobox = ds.odc.geobox
    return Grid(crs=crs, transform=tuple(geobox.affine)[:6], shape=tuple(geobox.shape))


def inside_mask(geom_utm: BaseGeometry, grid: Grid, all_touched: bool = False) -> np.ndarray:
    """True for pixels whose centre falls inside the geometry (already in the grid CRS)."""
    return geometry_mask(
        [mapping(geom_utm)],
        out_shape=grid.shape,
        transform=grid.affine,
        invert=True,
        all_touched=all_touched,
    )


def search_scenes(aoi: BaseGeometry, window: tuple[str, str], max_cloud: float = 80.0) -> list:
    """Sentinel-2 items over the AOI, one per (day, tile), least cloudy first."""
    items = _search(S2, list(aoi.bounds), window, query={"eo:cloud_cover": {"lt": max_cloud}})
    best: dict[tuple, object] = {}
    for item in items:  # reprocessed duplicates exist; keep the newest baseline
        key = (item.datetime.date(), item.properties.get("s2:mgrs_tile"))
        if key not in best or _baseline(item) > _baseline(best[key]):
            best[key] = item
    return sorted(best.values(), key=lambda i: (i.properties.get("eo:cloud_cover", 100), i.id))


def _single_tile(items: list, aoi: BaseGeometry) -> list:
    """Where one MGRS tile covers the whole AOI, drop the overlapping neighbours (half the download)."""
    covering = sorted(
        {
            tile
            for i in items
            if (tile := i.properties.get("s2:mgrs_tile")) and shape(i.geometry).contains(aoi)
        }
    )
    if not covering:
        return items
    tile = max(covering, key=lambda t: sum(i.properties.get("s2:mgrs_tile") == t for i in items))
    return [i for i in items if i.properties.get("s2:mgrs_tile") == tile]


def fetch_composite(
    aoi: BaseGeometry,
    window: tuple[str, str],
    *,
    buffer_m: float = 300.0,
    max_scenes: int = 3,
    candidates: int = 8,
    resolution: float = 10.0,
    use_cache: bool = True,
) -> Composite:
    """Median cloud-masked composite of the clearest scenes in ``window`` over ``aoi`` (lon/lat).

    Scenes are pre-ranked by ``eo:cloud_cover``, then the best ``candidates`` days are
    re-ranked by how clear the SCL mask says the AOI itself is.
    """
    key = cache_key(
        aoi, window, S2, bands=BANDS, res=resolution, buffer=buffer_m,
        max_scenes=max_scenes, candidates=candidates,
    )
    path = cache_dir() / f"s2-{key}.npz"
    if use_cache and path.exists():
        return _read_composite(path)

    crs, bounds = _extent(aoi, buffer_m, resolution)
    days: dict = {}
    for item in _single_tile(search_scenes(aoi, window), aoi):
        day = item.datetime.date()
        if day in days or len(days) < candidates:
            days.setdefault(day, []).append(item)
    if not days:
        raise LookupError(f"No Sentinel-2 scene with < 80% cloud between {window[0]} and {window[1]}")

    pool = [item for day_items in days.values() for item in day_items]
    scl = _load(pool, ["SCL"], crs, bounds, resolution, "nearest")
    grid = _grid_of(scl, crs)
    aoi_px = inside_mask(project_aoi(aoi, crs), grid, all_touched=True)
    clear = ~np.isin(scl["SCL"].values, SCL_BAD)
    scene_days = [np.datetime64(t, "D").astype(object) for t in scl.time.values]
    clear_fraction = {d: float(c[aoi_px].mean()) for d, c in zip(scene_days, clear)}

    ranked = sorted(
        clear_fraction,
        key=lambda d: (-clear_fraction[d], min(i.properties.get("eo:cloud_cover", 100) for i in days[d])),
    )
    chosen = [d for d in ranked if clear_fraction[d] >= 0.7][:max_scenes] or ranked[:3]
    items = [item for d in chosen for item in days[d]]

    ds = _load(items, BANDS, crs, bounds, resolution, "bilinear")
    stack = {b: [] for b in BANDS}
    for t_index, t in enumerate(ds.time.values):
        day = np.datetime64(t, "D").astype(object)
        offset = 1000.0 if max(_baseline(i) for i in days[day]) >= OFFSET_BASELINE else 0.0
        valid = clear[scene_days.index(day)]
        for band in BANDS:
            dn = ds[band].values[t_index].astype("float32")
            reflectance = np.clip(dn - offset, 0, None) / 10000.0
            stack[band].append(np.where(valid & (dn > 0), reflectance, np.nan))

    bands = {b: _nanmedian(np.stack(v)) for b, v in stack.items()}
    seen = np.all([np.isfinite(a) for a in bands.values()], axis=0)
    composite = Composite(
        bands=bands,
        grid=grid,
        window=(window[0], window[1]),
        cloud_fraction=float(1.0 - seen[aoi_px].mean()),
        scenes=[
            {
                "id": i.id,
                "date": i.datetime.date().isoformat(),
                "scene_cloud_cover": round(float(i.properties.get("eo:cloud_cover", 100)), 2),
                "aoi_clear_fraction": round(clear_fraction[i.datetime.date()], 3),
                "processing_baseline": i.properties.get("s2:processing_baseline"),
            }
            for i in sorted(items, key=lambda i: i.datetime)
        ],
    )
    _write_composite(path, composite)
    return composite


def _nanmedian(stack: np.ndarray) -> np.ndarray:
    out = np.full(stack.shape[1:], np.nan, dtype="float32")
    any_valid = np.isfinite(stack).any(axis=0)
    out[any_valid] = np.nanmedian(stack[:, any_valid], axis=0)
    return out


def _write_composite(path: Path, composite: Composite) -> None:
    meta = {
        "grid": asdict(composite.grid),
        "window": composite.window,
        "scenes": composite.scenes,
        "cloud_fraction": composite.cloud_fraction,
    }
    tmp = path.with_suffix(".tmp.npz")
    np.savez_compressed(tmp, meta=json.dumps(meta), **composite.bands)
    tmp.replace(path)


def _grid_from_meta(meta: dict) -> Grid:
    return Grid(meta["crs"], tuple(meta["transform"]), tuple(meta["shape"]))


def _read_composite(path: Path) -> Composite:
    with np.load(path) as data:
        meta = json.loads(str(data["meta"]))
        bands = {b: data[b] for b in BANDS}
    return Composite(
        bands=bands,
        grid=_grid_from_meta(meta["grid"]),
        window=tuple(meta["window"]),
        scenes=meta["scenes"],
        cloud_fraction=meta["cloud_fraction"],
    )


def fetch_dem(aoi: BaseGeometry, *, buffer_m: float = 300.0, use_cache: bool = True) -> Dem:
    """Copernicus GLO-30 elevation over the AOI on a 30 m UTM grid."""
    key = cache_key(aoi, ("static", "static"), DEM_COLLECTION, buffer=buffer_m)
    path = cache_dir() / f"dem-{key}.npz"
    if use_cache and path.exists():
        with np.load(path) as data:
            return Dem(data["elevation"], _grid_from_meta(json.loads(str(data["meta"]))))

    crs, bounds = _extent(aoi, buffer_m, 30.0)
    items = _search(DEM_COLLECTION, _lonlat_bbox(crs, bounds))
    if not items:
        raise LookupError("No Copernicus GLO-30 tile covers this AOI")
    ds = _load(items, ["data"], crs, bounds, 30.0, "bilinear")
    elevation = _nanmedian(ds["data"].values.astype("float32"))  # tiles merge; gaps are NaN/0
    dem = Dem(elevation=elevation, grid=_grid_of(ds, crs))
    np.savez_compressed(path, elevation=elevation, meta=json.dumps(asdict(dem.grid)))
    return dem


def aoi_from_geojson(geometry: dict) -> BaseGeometry:
    return shape(geometry)
