import numpy as np

from backend.core import indices
from backend.core.types import Grid

GRID = Grid("EPSG:32644", (10.0, 0.0, 500000.0, 0.0, -10.0, 3000000.0), (4, 4))


def raster(left, right):
    """4x4 raster: left two columns one value, right two another."""
    return np.hstack([np.full((4, 2), left), np.full((4, 2), right)]).astype("float32")


def test_indices_on_synthetic_vegetation_and_water():
    bands = {
        "B02": raster(0.04, 0.06),
        "B03": raster(0.06, 0.08),
        "B04": raster(0.05, 0.04),
        "B08": raster(0.45, 0.02),
        "B11": raster(0.15, 0.01),
    }
    out = indices.compute_indices(bands)
    np.testing.assert_allclose(out["ndvi"][0], [0.8, 0.8, -1 / 3, -1 / 3], rtol=1e-5)
    np.testing.assert_allclose(out["ndbi"][0, 0], -0.5, rtol=1e-5)
    np.testing.assert_allclose(out["mndwi"][0, 2], 7 / 9, rtol=1e-5)
    np.testing.assert_allclose(out["brightness"][0, 0], 0.05, rtol=1e-5)


def test_missing_and_zero_pixels_become_nan():
    out = indices.normalised_difference(np.array([0.0, np.nan, 0.3]), np.array([0.0, 0.1, 0.1]))
    assert np.isnan(out[:2]).all() and np.isclose(out[2], 0.5)


def test_delta_is_after_minus_before():
    delta = indices.delta_maps({"ndvi": raster(0.8, 0.8)}, {"ndvi": raster(0.1, 0.8)})
    np.testing.assert_allclose(delta["ndvi"][0], [-0.7, -0.7, 0, 0], atol=1e-6)


def test_area_uses_pixel_size_in_metres():
    assert indices.area_ha(raster(1, 0) > 0, GRID) == 0.08  # 8 pixels of 100 m2


def test_utm_zone_from_lon_lat():
    from shapely.geometry import Point

    assert indices.utm_crs_for(Point(80.13, 27.07)) == "EPSG:32644"
    assert indices.utm_crs_for(Point(-70, -33)) == "EPSG:32719"
