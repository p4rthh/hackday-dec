"""Spectral indices, deltas, masks and areas. Pure numpy, deterministic."""

from __future__ import annotations

import numpy as np
from shapely.geometry.base import BaseGeometry

from .types import Grid


def normalised_difference(a: np.ndarray, b: np.ndarray) -> np.ndarray:
    """(a - b) / (a + b), NaN where the denominator is zero or an input is missing."""
    a = np.asarray(a, dtype="float32")
    b = np.asarray(b, dtype="float32")
    total = a + b
    with np.errstate(invalid="ignore", divide="ignore"):
        return np.where(np.abs(total) > 1e-6, (a - b) / total, np.nan).astype("float32")


def ndvi(nir, red):
    """Vegetation: (B08 - B04) / (B08 + B04)."""
    return normalised_difference(nir, red)


def ndbi(swir, nir):
    """Built-up / bare: (B11 - B08) / (B11 + B08)."""
    return normalised_difference(swir, nir)


def mndwi(green, swir):
    """Open water: (B03 - B11) / (B03 + B11)."""
    return normalised_difference(green, swir)


def brightness(blue, green, red):
    """Mean visible reflectance."""
    return ((np.asarray(blue) + np.asarray(green) + np.asarray(red)) / 3.0).astype("float32")


def compute_indices(bands: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    return {
        "ndvi": ndvi(bands["B08"], bands["B04"]),
        "ndbi": ndbi(bands["B11"], bands["B08"]),
        "mndwi": mndwi(bands["B03"], bands["B11"]),
        "brightness": brightness(bands["B02"], bands["B03"], bands["B04"]),
    }


def delta_maps(before: dict[str, np.ndarray], after: dict[str, np.ndarray]) -> dict[str, np.ndarray]:
    """after - before for every index present in both."""
    return {name: after[name] - before[name] for name in before if name in after}


def area_ha(mask: np.ndarray, grid: Grid) -> float:
    """Area of the True pixels in hectares; the grid CRS must be in metres (UTM)."""
    return float(np.count_nonzero(mask)) * grid.pixel_area_m2 / 10_000.0


def utm_crs_for(geom: BaseGeometry) -> str:
    """EPSG code of the UTM zone holding the centre of a lon/lat geometry."""
    minx, miny, maxx, maxy = geom.bounds
    lon, lat = (minx + maxx) / 2, (miny + maxy) / 2
    zone = int((lon + 180) // 6) % 60 + 1
    return f"EPSG:{(32600 if lat >= 0 else 32700) + zone}"
