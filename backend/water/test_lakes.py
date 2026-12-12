import numpy as np
import pytest

from backend.core.types import Composite, Grid
from backend.water.lakes import measure
from backend.water.router import router
from fastapi import FastAPI
from fastapi.testclient import TestClient


def test_measure_uses_joint_clear_pixels_and_historic_water():
    grid = Grid("EPSG:32643", (10, 0, 0, 0, -10, 20), (2, 2))
    before = Composite({"B03": np.array([[0.6, 0.6], [0.6, np.nan]]),
                        "B11": np.full((2, 2), 0.2), "B08": np.full((2, 2), 0.4)}, grid, ("2020-01-01", "2020-01-31"))
    after = Composite({"B03": np.array([[0.6, 0.1], [0.1, 0.1]]),
                       "B11": np.array([[0.2, 0.7], [0.7, 0.7]]),
                       "B08": np.full((2, 2), 0.4)}, grid, ("2021-01-01", "2021-01-31"))
    masks = measure(before, after, np.array([[1, 1], [0, 1]], dtype="uint8"))
    assert masks["valid"].sum() == 2
    assert masks["before_water"].sum() == 2
    assert masks["after_water"].sum() == 1
    assert masks["built_proxy"].sum() == 1


def test_measure_rejects_mismatched_grids():
    grid = Grid("EPSG:32643", (10, 0, 0, 0, -10, 20), (2, 2))
    other = Grid("EPSG:32643", (10, 0, 10, 0, -10, 20), (2, 2))
    with pytest.raises(ValueError):
        measure(Composite({}, grid, ("", "")), Composite({}, other, ("", "")), np.ones((2, 2)))


def test_lake_endpoint_rejects_non_polygon():
    app = FastAPI()
    app.include_router(router)
    response = TestClient(app).post("/water/lake/audit", json={
        "geometry": {"type": "Point", "coordinates": [77.6, 12.9]},
        "before": ["2021-01-01", "2021-03-31"],
        "after": ["2024-01-01", "2024-03-31"],
    })
    assert response.status_code == 422


def _water_client() -> TestClient:
    app = FastAPI()
    app.include_router(router)
    return TestClient(app)


@pytest.mark.parametrize("geometry", [
    {"type": "Polygon", "coordinates": [[[-122.4, 37.7], [-122.39, 37.7], [-122.39, 37.71], [-122.4, 37.71], [-122.4, 37.7]]]},
    {"type": "Polygon", "coordinates": [[[77.5, 12.9], [77.65, 12.9], [77.65, 13.05], [77.5, 13.05], [77.5, 12.9]]]},
    {"type": "Polygon", "coordinates": [[[77.6 + 0.00001 * i, 12.9 + (0.001 if i % 2 else 0.0)] for i in range(2001)] + [[77.62, 12.89], [77.6, 12.9]]]},
], ids=["outside_india", "over_50_sq_km", "too_many_vertices"])
def test_lake_endpoint_rejects_invalid_bounds_and_vertices(geometry):
    response = _water_client().post("/water/lake/audit", json={
        "geometry": geometry,
        "before": ["2021-01-01", "2021-03-31"],
        "after": ["2024-01-01", "2024-03-31"],
    })
    assert response.status_code == 422


@pytest.mark.parametrize("geometry", [
    {"type": "LineString", "coordinates": [[-122.4, 37.7], [-122.39, 37.71]]},
    {"type": "LineString", "coordinates": [[77.0, 12.9], [77.7, 12.9]]},
    {"type": "LineString", "coordinates": [[77.6 + 0.000001 * i, 12.9] for i in range(2005)]},
], ids=["outside_india", "too_long", "too_many_vertices"])
def test_flow_endpoint_rejects_invalid_bounds_and_vertices(geometry):
    response = _water_client().post("/water/flow/audit", json={"geometry": geometry})
    assert response.status_code == 422
