"""Composite maths with the network faked out."""

import datetime as dt
from types import SimpleNamespace

import numpy as np
import xarray as xr
from shapely.geometry import box

from backend.core import stac
from backend.core.types import Grid

AOI = box(80.100, 27.100, 80.101, 27.101)
GRID = Grid("EPSG:32644", (10.0, 0.0, 0.0, 0.0, -10.0, 20.0), (2, 2))


def item(day, baseline, tile="44RMQ", footprint=box(80, 27, 81, 28), cloud=1.0):
    return SimpleNamespace(
        id=f"{tile}-{day}-{baseline}",
        datetime=dt.datetime.fromisoformat(day + "T05:20:00"),
        geometry=footprint.__geo_interface__,
        properties={"s2:mgrs_tile": tile, "s2:processing_baseline": baseline, "eo:cloud_cover": cloud},
    )


def test_composite_removes_the_baseline_offset_and_cloudy_pixels(monkeypatch, tmp_path):
    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    # Same ground reflectance (0.2) stored the old way and with the +1000 offset.
    items = [item("2021-02-01", "03.00"), item("2026-02-01", "05.11")]
    digital = {"2021-02-01": 2000, "2026-02-01": 3000}
    times = [np.datetime64(i.datetime.date().isoformat(), "ns") for i in items]

    def fake_load(chosen, bands, *args):
        data = {}
        for band in bands:
            if band == "SCL":
                layer = np.full((2, 2, 2), 4)
                layer[:, 0, 0] = 9  # one pixel cloudy on both days
            else:
                layer = np.stack([np.full((2, 2), digital[i.datetime.date().isoformat()]) for i in items])
            data[band] = (("time", "y", "x"), layer)
        return xr.Dataset(data, coords={"time": times})

    monkeypatch.setattr(stac, "search_scenes", lambda *a: items)
    monkeypatch.setattr(stac, "_load", fake_load)
    monkeypatch.setattr(stac, "_grid_of", lambda ds, crs: GRID)
    monkeypatch.setattr(stac, "inside_mask", lambda *a, **k: np.ones((2, 2), dtype=bool))

    composite = stac.fetch_composite(AOI, ("2021-01-01", "2026-03-01"))
    assert np.isnan(composite.bands["B04"][0, 0])
    np.testing.assert_allclose(composite.bands["B04"][1], 0.2, rtol=1e-6)
    assert composite.cloud_fraction == 0.25
    assert composite.latest_date == "2026-02-01"

    # A second call is served from disk without touching the network.
    monkeypatch.setattr(stac, "_load", None)
    again = stac.fetch_composite(AOI, ("2021-01-01", "2026-03-01"))
    assert again.scenes == composite.scenes and again.grid == composite.grid


def test_only_the_tile_covering_the_whole_area_is_downloaded():
    covering = item("2026-02-01", "05.11", "44RMQ")
    partial = item("2026-02-01", "05.11", "44RMR", footprint=box(80.1005, 27, 81, 28))
    assert stac._single_tile([covering, partial], AOI) == [covering]
    assert stac._single_tile([partial], AOI) == [partial]
