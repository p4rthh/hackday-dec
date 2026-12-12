"""Corridor segmentation and change on a synthetic straight road."""

import numpy as np
import pytest
from pyproj import Transformer
from shapely.geometry import LineString

from backend.core.types import Composite, Dem, Grid
from backend.roads import corridor

GRID = Grid("EPSG:32644", (10.0, 0.0, 500000.0, 0.0, -10.0, 3000000.0), (100, 140))
ROAD_Y = 3000000 - 505  # centre of pixel row 50
CROPS = {"B02": 0.04, "B03": 0.06, "B04": 0.04, "B08": 0.40, "B11": 0.18}
PAVED = {"B02": 0.10, "B03": 0.11, "B04": 0.12, "B08": 0.15, "B11": 0.20}


def lonlat_line(x0, x1, y=ROAD_Y):
    to_ll = Transformer.from_crs(GRID.crs, "EPSG:4326", always_xy=True)
    return LineString([to_ll.transform(x, y) for x in (x0, x1)])


LINE = lonlat_line(500200, 501200)  # 1 km, pixel columns 20 to 120


def scene(ground, paint=None, rows=slice(48, 53), cols=slice(0, 0)):
    bands = {b: np.full(GRID.shape, v, dtype="float32") for b, v in ground.items()}
    if paint:
        for band, value in paint.items():
            bands[band][rows, cols] = value
    return Composite(bands, GRID, ("2026-01-01", "2026-02-01"), cloud_fraction=0.0)


def test_split_line_into_100_m_pieces():
    pieces = corridor.split_line(LineString([(0, 0), (1050, 0)]), 100)
    assert len(pieces) == 11
    assert pieces[0][:2] == (0, 100) and pieces[-1][:2] == (1000, 1050)
    assert sum(p[2].length for p in pieces) == pytest.approx(1050)


def test_road_built_over_60_percent_leaves_a_gap():
    after = scene(CROPS, PAVED, cols=slice(20, 80))
    result = corridor.analyse_corridor(LINE, scene(CROPS), after, claimed_km=1.0)
    assert result.total_km == pytest.approx(1.0, abs=0.002)
    assert result.changed_km == pytest.approx(0.6, abs=0.002)
    assert [s.status for s in result.segments[:10]] == ["changed"] * 6 + ["unchanged"] * 4
    assert result.gaps == [{"from_km": 0.6, "to_km": pytest.approx(1.0, abs=0.002),
                            "length_m": pytest.approx(400, abs=2)}]
    assert result.changed_area_ha == pytest.approx(1.8, abs=0.1)  # 30 m x 600 m
    assert result.background_segment_fraction == 0.0 and result.reliable


def test_darker_asphalt_still_counts():
    bright_soil = {"B02": 0.14, "B03": 0.16, "B04": 0.17, "B08": 0.45, "B11": 0.30}
    after = scene(bright_soil, PAVED, cols=slice(20, 120))
    before = scene({**bright_soil, "B04": 0.10})  # green enough before, but brighter than asphalt
    result = corridor.analyse_corridor(LINE, before, after)
    assert result.changed_km == pytest.approx(1.0, abs=0.002)


def test_ground_already_bare_is_inconclusive_rather_than_a_gap():
    result = corridor.analyse_corridor(LINE, scene(PAVED), scene(PAVED))
    assert result.changed_km == 0 and result.unchanged_km == 0
    assert result.inconclusive_km == pytest.approx(1.0, abs=0.002)
    assert result.gaps == []


def test_grassed_verges_do_not_turn_a_built_road_into_a_gap():
    mixed = {"B02": 0.08, "B03": 0.10, "B04": 0.10, "B08": 0.18, "B11": 0.20}  # NDVI 0.29
    result = corridor.analyse_corridor(LINE, scene(CROPS), scene(CROPS, mixed, cols=slice(20, 120)))
    assert result.changed_km == 0 and result.unchanged_km == 0
    assert result.inconclusive_km == pytest.approx(1.0, abs=0.002)


def test_season_wide_change_is_unreliable():
    after = scene(PAVED)  # every field beside the road went bare too
    for band, value in CROPS.items():
        after.bands[band][48:53, 70:120] = value
    result = corridor.analyse_corridor(LINE, scene(CROPS), after)
    assert not result.reliable
    assert result.unchanged_km == pytest.approx(0.5, abs=0.002)  # still green: real evidence


def test_cloudy_segments_are_unobserved():
    after = scene(CROPS)
    for band in after.bands.values():
        band[:, 20:70] = np.nan
    result = corridor.analyse_corridor(LINE, scene(CROPS), after)
    assert result.unobserved_km == pytest.approx(0.5, abs=0.002)
    assert result.unchanged_km == pytest.approx(0.5, abs=0.002)


def test_gradient_profile_on_a_steady_slope():
    grid = Grid(GRID.crs, (30.0, 0.0, 500000.0, 0.0, -30.0, 3000000.0), (40, 50))
    x = 500000 + 30 * (np.arange(50) + 0.5)
    dem = Dem(np.tile(100 + 0.05 * (x - 500000), (40, 1)), grid)  # rises 5 %
    result = corridor.gradient_profile(lonlat_line(500200, 501200), dem)
    assert result.mean_grade_pct == pytest.approx(5, abs=0.2)
    assert result.max_grade_pct == pytest.approx(5, abs=0.2)
    assert result.profile[-1]["distance_m"] == pytest.approx(1000, abs=2)
    assert corridor.mean_slope_deg(lonlat_line(500200, 501200), dem) == pytest.approx(2.86, abs=0.05)
