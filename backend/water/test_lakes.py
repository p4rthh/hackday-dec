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
