import numpy as np
from shapely.geometry import LineString

from backend.contract import VerdictValue
from backend.core.types import Dem, Grid
from backend.water import flow


def test_short_and_buried_drains_are_inconclusive(monkeypatch, tmp_path):
    dem = Dem(np.ones((3, 3)), Grid("EPSG:32643", (30, 0, 0, 0, -30, 90), (3, 3)))
    monkeypatch.setattr(flow, "fetch_dem", lambda *args, **kwargs: dem)
    monkeypatch.setattr(flow, "sample_drain", lambda *args: (np.array([0., 100.]), np.array([10., 11.])))
    line = LineString([(77.6, 12.9), (77.601, 12.9)])
    short = flow.audit_drain(line, out_dir=tmp_path / "short")
    assert short["gate"]["max_verdict"] == VerdictValue.CANNOT_TELL
    assert short["flow"]["runs_downhill"] is None
    monkeypatch.setattr(flow, "sample_drain", lambda *args: (np.array([0., 400.]), np.array([10., 12.])))
    buried = flow.audit_drain(line, out_dir=tmp_path / "buried", buried=True)
    assert buried["gate"]["max_verdict"] == VerdictValue.CANNOT_TELL
    assert buried["flow"]["runs_downhill"] is None


def test_uphill_segment_is_reported(monkeypatch, tmp_path):
    dem = Dem(np.ones((3, 3)), Grid("EPSG:32643", (30, 0, 0, 0, -30, 90), (3, 3)))
    monkeypatch.setattr(flow, "fetch_dem", lambda *args, **kwargs: dem)
    monkeypatch.setattr(flow, "sample_drain", lambda *args: (np.array([0., 200., 400.]), np.array([10., 12., 9.])))
    result = flow.audit_drain(LineString([(77.6, 12.9), (77.61, 12.9)]), out_dir=tmp_path)
    assert result["flow"]["runs_downhill"] is False
    assert result["flow"]["uphill_length_m"] == 200
    assert result["detail"]["uphill_segments"] == [{"from_m": 0.0, "to_m": 200.0, "rise_m": 2.0}]
