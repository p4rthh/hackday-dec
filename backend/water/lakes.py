"""Two-date lake measurements against JRC's historic surface-water extent."""

import json
from pathlib import Path

import numpy as np
import planetary_computer
import rasterio
from rasterio.enums import Resampling
from rasterio.warp import reproject
from shapely.geometry import mapping
from PIL import Image

from backend.contract import AOI, ChangeResult, Geometry, Metric, Scene, TerrainResult, TimePoint, VerdictValue
from backend.core import gate
from backend.core.indices import area_ha, mndwi, ndbi
from backend.core.stac import S2, _search, fetch_composite, fetch_dem, inside_mask, project_aoi


def historic_water(aoi, grid):
    """Reproject JRC maximum extent onto the Sentinel grid, preserving no-data."""
    from pyproj import Transformer
    bounds = Transformer.from_crs(grid.crs, "EPSG:4326", always_xy=True).transform_bounds(
        *(rasterio.transform.array_bounds(*grid.shape, grid.affine)), densify_pts=21
    )
    items = _search("jrc-gsw", bounds)
    if not items:
        raise LookupError("No JRC surface-water extent tile covers this area")
    result = np.full(grid.shape, 255, dtype="uint8")
    for item in items:
        with rasterio.open(planetary_computer.sign(item.assets["extent"].href)) as source:
            tile = np.full(grid.shape, 255, dtype="uint8")
            reproject(source=rasterio.band(source, 1), destination=tile,
                      src_transform=source.transform, src_crs=source.crs,
                      src_nodata=source.nodata, dst_transform=grid.affine,
                      dst_crs=grid.crs, dst_nodata=255, resampling=Resampling.nearest)
            valid = tile != 255
            result[valid] = tile[valid]
    return result


def measure(before, after, extent):
    """Return observed masks; positive NDBI change is a built-up proxy, not proof."""
    if before.grid != after.grid or extent.shape != before.grid.shape:
        raise ValueError("The imagery and historic water extent must share a grid")
    old_water = mndwi(before.bands["B03"], before.bands["B11"])
    new_water = mndwi(after.bands["B03"], after.bands["B11"])
    old_built = ndbi(before.bands["B11"], before.bands["B08"])
    new_built = ndbi(after.bands["B11"], after.bands["B08"])
    historic = (extent != 255) & ((extent & 1) == 1)
    valid = historic & np.isfinite(old_water) & np.isfinite(new_water) & np.isfinite(old_built) & np.isfinite(new_built)
    return {
        "historic": historic, "valid": valid,
        "before_water": valid & (old_water > 0), "after_water": valid & (new_water > 0),
        "built_proxy": valid & (new_built > 0) & ((new_built - old_built) > 0.1),
    }


def audit_lake(lake, before_window, after_window, *, out_dir, aoi_id="lake", claim_id="adhoc", name="Lake", url_prefix=None, claim_date=None, origin="user"):
    out_dir = Path(out_dir)
    out_dir.mkdir(parents=True, exist_ok=True)
    before = fetch_composite(lake, before_window, buffer_m=1000)
    after = fetch_composite(lake, after_window, buffer_m=1000)
    extent = historic_water(lake, before.grid)
    near_lake = inside_mask(project_aoi(lake, before.grid.crs).buffer(300), before.grid)
    extent[~near_lake] = 0
    masks = measure(before, after, extent)
    historic_pixels = int(masks["historic"].sum())
    observed_pixels = int(masks["valid"].sum())
    if not historic_pixels or not observed_pixels:
        raise LookupError("No observed historic water pixels are available for both dates")
    dem = fetch_dem(lake, buffer_m=1000)
    pixel_area = before.grid.pixel_area_m2 / 10000
    water_before = float(masks["before_water"].sum() * pixel_area)
    water_after = float(masks["after_water"].sum() * pixel_area)
    built_area = float(masks["built_proxy"].sum() * pixel_area)
    extent_area = float(historic_pixels * pixel_area)
    valid_fraction = observed_pixels / historic_pixels
    for label, composite in (("before", before), ("after", after)):
        rgb = np.stack([composite.bands[b] for b in ("B04", "B03", "B02")], axis=-1)
        Image.fromarray((np.clip(np.nan_to_num(rgb) * 3, 0, 1) * 255).astype("uint8")).save(out_dir / f"{label}.png")
    overlay = np.zeros((*before.grid.shape, 3), dtype="float32")
    overlay[masks["historic"]] = (0.2, 0.2, 0.2)
    overlay[masks["after_water"]] = (0.1, 0.5, 1)
    overlay[masks["built_proxy"]] = (1, 0.3, 0.1)
    Image.fromarray((overlay * 255).astype("uint8")).save(out_dir / "overlay.png")
    url = lambda filename: f"{url_prefix}/{filename}" if url_prefix else None
    scene = lambda c, filename: Scene(date=c.latest_date, collection=S2, cloud_cover_pct=round(c.cloud_fraction * 100, 2), image_url=url(filename))
    result_gate = gate.check(cloud_fraction=max(before.cloud_fraction, after.cloud_fraction, 1 - valid_fraction), after_date=after.latest_date, claim_date=claim_date)
    if result_gate.passed:
        result_gate = result_gate.model_copy(update={"max_verdict": VerdictValue.PARTLY_VISIBLE})
    change = ChangeResult(aoi_id=aoi_id, before=scene(before, "before.png"), after=scene(after, "after.png"),
        changed_fraction=float(masks["built_proxy"].sum() / observed_pixels), changed_area_ha=built_area,
        metrics=[Metric(name="historic_water_extent", value=extent_area, unit="ha"),
                 Metric(name="observed_historic_extent_fraction", value=valid_fraction, unit="fraction"),
                 Metric(name="new_built_up_proxy", value=built_area, unit="ha")],
        water_area_series=[TimePoint(date=before.latest_date, value=water_before), TimePoint(date=after.latest_date, value=water_after)], overlay_url=url("overlay.png"))
    valid_elevation = dem.elevation[np.isfinite(dem.elevation)]
    if not valid_elevation.size:
        raise LookupError("DEM has no valid elevations")
    dy, dx = np.gradient(dem.elevation, dem.resolution_m)
    terrain = TerrainResult(aoi_id=aoi_id, dem=dem.source, resolution_m=dem.resolution_m,
        elevation_min_m=float(valid_elevation.min()), elevation_max_m=float(valid_elevation.max()),
        mean_slope_deg=float(np.nanmean(np.degrees(np.arctan(np.hypot(dx, dy))))))
    aoi = AOI(id=aoi_id, claim_id=claim_id, name=name, geometry=Geometry(**mapping(lake)), bbox=lake.bounds, origin=origin)
    result = {"aoi": aoi.model_dump(mode="json"), "change": change.model_dump(mode="json"),
              "terrain": terrain.model_dump(mode="json"), "gate": result_gate.model_dump(mode="json"),
              "detail": {"historic_source": "JRC Global Surface Water maximum extent, 1984-2020, within 300 m of mapped lake",
                         "valid_fraction": valid_fraction, "water_threshold": "MNDWI > 0",
                         "built_proxy_threshold": "after NDBI > 0 and increase > 0.1",
                         "limitations": "Two snapshots do not establish restoration or desilting. NDBI also responds to bare ground and changes in water or vegetation, so this is not confirmed construction or encroachment. The 300 m buffer may include other water. Areas cover jointly observed pixels only.",
                         "before_scenes": before.scenes, "after_scenes": after.scenes,
                         "image_corners": before.grid.corners_lonlat()}}
    (out_dir / "result.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    return result
