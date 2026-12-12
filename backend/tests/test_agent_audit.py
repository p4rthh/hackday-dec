"""The auditor with Gemini mocked: tool loop, cache, numbers check, fallbacks and plug-ins."""

import os
import sys
import types as pytypes

import numpy as np
import pytest
from agent_fakes import FakeClient

from backend.agent import cases, claims, geometry, tools
from backend.agent.auditor import run_audit
from backend.agent.llm import Gemini
from backend.contract import AOI, VerdictValue
from backend.core import stac
from backend.core.types import Composite, Grid
from backend.dossier import pdf, store

ROAD = "ganga-expressway-hardoi"
ROAD_PLAN = [("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("road_corridor",)]


@pytest.fixture(autouse=True)
def isolated_cache(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    monkeypatch.delenv("GEOAUDIT_DEMO", raising=False)


def audit(client, claim=None, **kwargs):
    kwargs.setdefault("registry", tools.default_registry(plugins=False))
    return run_audit(claim or cases.get(ROAD).claim, llm=Gemini(client, model="test-model"), **kwargs)


def test_gemini_drives_the_tools_and_the_invented_number_is_dropped():
    client = FakeClient(plan=ROAD_PLAN, narrative="Satellite evidence shows new surface on 5 km. It cost 812 crore.")
    seen = []
    dossier = audit(client, emit=seen.append)

    assert [e.tool for e in seen if e.status == "started"][:4] == [
        "find_claim_sources", "get_geometry", "fetch_imagery", "road_corridor"]
    assert seen == dossier.events and [e.seq for e in seen] == list(range(1, len(seen) + 1))
    assert "new surface on 5 km." in dossier.narrative and "812" not in dossier.narrative
    check = next(e for e in seen if e.tool == "check_numbers")
    assert "812" in check.args["flags"][0]
    assert dossier.verdict.value == VerdictValue.VERIFIED and dossier.change.changed_length_km == 5.0
    assert "satellite" in dossier.rti_draft.lower() and "completion certificate" in dossier.rti_draft
    assert store.load(dossier.id) == dossier


def test_identical_audit_is_served_from_the_cache():
    first = FakeClient(plan=ROAD_PLAN)
    audit(first)
    second = FakeClient(plan=ROAD_PLAN)
    audit(second)
    assert first.requests and second.requests == []


def test_the_verdict_ignores_what_gemini_says():
    client = FakeClient(plan=ROAD_PLAN, narrative="The verdict is No evidence of change.")
    assert audit(client).verdict.value == VerdictValue.VERIFIED


def test_fixed_plan_runs_when_gemini_is_down():
    dossier = audit(FakeClient(down=True))
    assert dossier.verdict.value == VerdictValue.VERIFIED
    assert any(e.tool == "gemini" and e.status == "error" for e in dossier.events)
    assert "Verdict: Verified." in dossier.narrative


def test_a_reused_case_id_gets_no_cached_figures():
    claim = cases.get(ROAD).claim
    assert cases.match_claim(claim.model_copy(update={"sources": []})).slug == ROAD
    assert cases.match_claim(claim.model_copy(update={"place": "Somewhere else"})) is None


def test_pdf_is_one_page():
    dossier = audit(FakeClient(plan=ROAD_PLAN, narrative="Satellite evidence shows change. " * 80))
    images = store.images(dossier)
    assert set(images) == {"before", "after", "overlay"}
    data = pdf.render(dossier, images)
    assert data.startswith(b"%PDF") and data.count(b"/Type /Page\n") == 1


def _composite(water_columns):
    shape = (40, 40)
    green = np.full(shape, 0.08, dtype="float32")
    swir = np.full(shape, 0.2, dtype="float32")
    swir[:, :water_columns] = 0.02
    bands = {"B02": green, "B03": green, "B04": green, "B08": swir, "B11": swir}
    grid = Grid("EPSG:32643", (10.0, 0.0, 780000.0, 0.0, -10.0, 1430400.0), shape)
    return Composite(bands, grid, ("2021-01-15", "2021-03-10"), [{"date": "2021-02-01"}], 0.0)


@pytest.fixture
def lake(monkeypatch):
    grid = _composite(0).grid
    corners = grid.corners_lonlat()
    polygon = {"type": "Polygon", "coordinates": [corners + corners[:1]]}

    def locate(claim):
        lons, lats = zip(*corners)
        return AOI(id="aoi-l", claim_id=claim.id, name=claim.place, geometry=polygon, origin="osm",
                   bbox=(min(lons), min(lats), max(lons), max(lats))), "test lake"

    def fetch(area, window, **kwargs):
        composite = _composite(10 if window[0] < "2024" else 30)
        composite.scenes = [{"date": window[1]}]
        return composite

    monkeypatch.setattr(geometry, "locate", locate)
    monkeypatch.setattr(stac, "fetch_composite", fetch)
    client = FakeClient(claim={
        "is_public_works_claim": True, "type": "lake_restoration", "feature_name": "Test Lake",
        "locality": "Testpur", "quantity_value": 12, "quantity_unit": "ha", "completion_date": "2024-03-31",
    })
    claim = claims.extract_claim("Test Lake in Testpur restored in March 2024.", Gemini(client, "test-model"))
    assert claim.quantity is None  # 12 ha is not in the text
    assert claim.sources == []  # grounding failed
    return claim


def test_lake_measures_water_and_never_reports_stub_data(lake):
    dossier = audit(FakeClient(), lake)
    names = [m.name for m in dossier.change.metrics]
    assert "water_area_after_ha" in names
    assert dossier.change.water_area_series[1].value > dossier.change.water_area_series[0].value
    assert dossier.verdict.value == VerdictValue.PARTLY_VISIBLE
    assert dossier.terrain is None and dossier.flow is None
    assert any("lake_audit" in r for r in dossier.verdict.reasons)
    assert "sample" in next(e.summary for e in dossier.events if e.tool == "lake_audit" and e.status == "ok")


def test_a_water_plugin_replaces_the_stub(lake, monkeypatch, tmp_path):
    def lake_audit(aoi, claim):
        return {"summary": "lake history", "terrain": {
            "aoi_id": aoi.id, "dem": "cop-dem-glo-30", "resolution_m": 30, "elevation_min_m": 900,
            "elevation_max_m": 910, "mean_slope_deg": 1, "full_tank_level_m": 905, "buildings_inside_ftl": 7}}

    module = pytypes.ModuleType("fake_water_tools")
    module.TOOLS = [{"name": "lake_audit", "description": "d", "func": lake_audit}]
    monkeypatch.setitem(sys.modules, "fake_water_tools", module)
    registry = tools.default_registry(plugins=False).load_plugins(["fake_water_tools", "not.installed"])
    narrative = "Satellite evidence shows 7 buildings inside the level."
    dossier = audit(FakeClient(narrative=narrative), lake, registry=registry)
    assert dossier.terrain.buildings_inside_ftl == 7 and narrative in dossier.narrative


@pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="live Gemini smoke test: set RUN_LIVE=1")
def test_live_smoke():
    dossier = run_audit(cases.get(ROAD).claim)
    assert dossier.verdict.value == VerdictValue.VERIFIED
    assert not any(e.tool == "gemini" and e.status == "error" for e in dossier.events)
