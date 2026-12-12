"""Explore drainage and a provisional lake-level contour from Copernicus DEM.

Run with ``python -m backend.water.spike outline.geojson output_dir``. The input
must contain one OSM lake polygon in WGS84. The contour is a terrain-derived
estimate, not a surveyed full tank level.
"""

import argparse
import json
import time
from pathlib import Path

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import rasterio
from rasterio.features import geometry_mask
from shapely.geometry import mapping, shape
from pyproj import Transformer
from pysheds.grid import Grid
from skimage.measure import find_contours

from backend.core.stac import fetch_dem, project_aoi


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("outline", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    started = time.perf_counter()
    data = json.loads(args.outline.read_text(encoding="utf-8"))
    if data.get("type") == "FeatureCollection":
        data = data["features"][0]
    lake = shape(data.get("geometry", data))
    args.output.mkdir(parents=True, exist_ok=True)
    dem = fetch_dem(lake, buffer_m=3000)
    elevation = dem.elevation
    if not np.isfinite(elevation).all():
        raise ValueError("DEM has missing elevation cells")
    raster = args.output / "dem.tif"
    with rasterio.open(raster, "w", driver="GTiff", height=elevation.shape[0],
                       width=elevation.shape[1], count=1, dtype="float32",
                       crs=dem.grid.crs, transform=dem.grid.affine, nodata=-9999) as dst:
        dst.write(elevation.astype("float32"), 1)
    grid = Grid.from_raster(str(raster))
    terrain = grid.read_raster(str(raster))
    filled = grid.fill_depressions(grid.fill_pits(terrain))
    inflated = grid.resolve_flats(filled)
    direction = grid.flowdir(inflated)
    accumulation = grid.accumulation(direction)
    network = grid.extract_river_network(direction, accumulation > 100)
    to_wgs = Transformer.from_crs(dem.grid.crs, "EPSG:4326", always_xy=True)
    for feature in network["features"]:
        feature["geometry"]["coordinates"] = [
            to_wgs.transform(*point) for point in feature["geometry"]["coordinates"]
        ]
    (args.output / "drainage.geojson").write_text(json.dumps(network), encoding="utf-8")
    projected_lake = project_aoi(lake, dem.grid.crs)
    lake_mask = geometry_mask([mapping(projected_lake)], out_shape=elevation.shape,
                              transform=dem.grid.affine, invert=True)
    ring = projected_lake.buffer(45).difference(projected_lake.buffer(-45))
    mask = geometry_mask([mapping(ring)], out_shape=elevation.shape,
                         transform=dem.grid.affine, invert=True)
    level = float(np.median(elevation[mask]))
    contours = find_contours(elevation, level)
    features = []
    for contour in contours:
        if len(contour) < 4:
            continue
        coords = [to_wgs.transform(*(dem.grid.affine * (float(col) + .5, float(row) + .5)))
                  for row, col in contour]
        features.append({"type": "Feature", "properties": {"elevation_m": level},
                         "geometry": {"type": "LineString", "coordinates": coords}})
    (args.output / "contours.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": features}), encoding="utf-8")
    fig, ax = plt.subplots(figsize=(9, 8))
    from matplotlib.colors import LightSource
    hillshade = LightSource(azdeg=315, altdeg=45).hillshade(elevation, dx=30, dy=30)
    ax.imshow(hillshade, cmap="gray")
    ax.contour(lake_mask.astype(float), levels=[0.5], colors="cyan", linewidths=1)
    ax.contour(elevation, levels=[level], colors="red", linewidths=.8)
    ax.contour(np.asarray(accumulation), levels=[100], colors="blue", linewidths=.5)
    ax.set_title(f"DEM contour {level:.1f} m and drainage (100 cells)")
    fig.savefig(args.output / "terrain.png", dpi=150, bbox_inches="tight")
    print(f"Estimated level {level:.1f} m; elapsed {time.perf_counter() - started:.1f} s")


if __name__ == "__main__":
    main()
