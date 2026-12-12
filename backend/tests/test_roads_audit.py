"""The whole audit on synthetic imagery: contract objects, files and verdict caps."""

import json

import numpy as np
import pytest
from test_roads_corridor import CROPS, GRID, LINE, PAVED, scene

from backend.contract import ChangeResult, GateResult, TerrainResult, VerdictValue
from backend.core.types import Dem, Grid
from backend.roads import audit


def run(monkeypatch, tmp_path, before, after):
    for composite, date in ((before, "2021-02-01"), (after, "2026-02-01")):
        composite.scenes = [{"date": date}]
    dem = Dem(np.full((40, 50), 130.0), Grid(GRID.crs, (30.0, 0.0, 500000.0, 0.0, -30.0, 3000000.0), (40, 50)))
    monkeypatch.setattr(audit, "fetch_composite", lambda aoi, window, **k: before if window[0] < "2022" else after)
    monkeypatch.setattr(audit, "fetch_dem", lambda aoi, **k: dem)
    return audit.audit_road(
        LINE, ("2021-01-01", "2021-03-01"), ("2026-01-01", "2026-03-01"),
        out_dir=tmp_path, url_prefix="/x", claim_date="2025-10-01", road_width_m=30, claimed_km=1.0,
    )


def test_half_built_road(monkeypatch, tmp_path):
    result = run(monkeypatch, tmp_path, scene(CROPS), scene(CROPS, PAVED, cols=slice(20, 70)))
    change = ChangeResult.model_validate(result["change"])
    TerrainResult.model_validate(result["terrain"])
    assert change.changed_length_km == pytest.approx(0.5, abs=0.002)
    assert change.changed_fraction == pytest.approx(0.5, abs=0.002)
    assert [g.type for g in change.gaps] == ["LineString"]
    assert change.overlay_url == "/x/overlay.png"
    assert GateResult.model_validate(result["gate"]).max_verdict == VerdictValue.VERIFIED
    assert result["detail"]["reliability_note"] is None
    assert json.loads((tmp_path / "result.json").read_text()) == result
    for name in result["detail"]["files"].values():
        assert (tmp_path / name).stat().st_size > 0


def test_mostly_inconclusive_line_cannot_be_judged(monkeypatch, tmp_path):
    result = run(monkeypatch, tmp_path, scene(PAVED), scene(PAVED))
    assert result["change"]["gaps"] == []
    assert result["gate"]["passed"] is False
    assert result["gate"]["max_verdict"] == "Cannot tell from space"
    assert result["detail"]["reliability_note"] == audit.UNSEEN_NOTE
