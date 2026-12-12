"""Plain dataclasses, to be mapped onto the contract types once the scaffold lands."""

from __future__ import annotations

from dataclasses import dataclass, field

import numpy as np
from affine import Affine
from pyproj import Transformer


@dataclass(frozen=True)
class Grid:
    """A north-up raster grid in a projected (metre) CRS."""

    crs: str
    transform: tuple[float, float, float, float, float, float]
    shape: tuple[int, int]  # (rows, cols)

    @property
    def affine(self) -> Affine:
        return Affine(*self.transform)

    @property
    def pixel_area_m2(self) -> float:
        return abs(self.affine.a * self.affine.e)

    def corners_lonlat(self) -> list[list[float]]:
        """Image corners TL, TR, BR, BL as [lon, lat] (the order MapLibre image sources use)."""
        rows, cols = self.shape
        to_ll = Transformer.from_crs(self.crs, "EPSG:4326", always_xy=True)
        return [
            [round(v, 7) for v in to_ll.transform(*(self.affine * (col, row)))]
            for col, row in ((0, 0), (cols, 0), (cols, rows), (0, rows))
        ]


@dataclass
class Composite:
    """Median cloud-masked surface reflectance for one date window."""

    bands: dict[str, np.ndarray]  # reflectance 0..1, NaN where never seen clearly
    grid: Grid
    window: tuple[str, str]
    scenes: list[dict] = field(default_factory=list)  # id, date, scene_cloud_cover, aoi_clear_fraction
    cloud_fraction: float = 1.0  # share of the AOI with no clear observation at all

    @property
    def latest_date(self) -> str | None:
        return max((s["date"] for s in self.scenes), default=None)


@dataclass
class Dem:
    elevation: np.ndarray  # metres, NaN where missing
    grid: Grid
    source: str = "cop-dem-glo-30"
    resolution_m: float = 30.0
