"""The auditor with Gemini mocked: tool loop, cache, numbers check, fallbacks and plug-ins."""

import json
import os
import sys
import types as pytypes
from pathlib import Path

import numpy as np
import pytest
from agent_fakes import FakeClient
from google.genai import errors
from PIL import Image

from backend.agent import cases, claims, geometry, llm, tools
from backend.agent.auditor import Run, run_audit
from backend.agent.context import AuditContext
from backend.agent.llm import Gemini
from backend.contract import AOI, Claim, ClaimType, VerdictValue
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


def test_lake_audit_is_not_overwritten_by_compute_change(lake, monkeypatch, tmp_path):
    def lake_audit(aoi, claim, out_dir, url_prefix, before_window, after_window):
        out = Path(out_dir)
        out.mkdir(parents=True, exist_ok=True)
        for name, colour in (("before", (1, 2, 3)), ("after", (4, 5, 6)), ("overlay", (10, 20, 30))):
            Image.new("RGB", (8, 8), colour).save(out / f"{name}.png")
        return {
            "summary": "Measured historic extent water spread.",
            "change": {
                "aoi_id": aoi.id,
                "before": {"date": "2022-02-01", "collection": "sentinel-2-l2a", "cloud_cover_pct": 0.0,
                           "image_url": f"{url_prefix}/before.png"},
                "after": {"date": "2026-02-01", "collection": "sentinel-2-l2a", "cloud_cover_pct": 0.0,
                          "image_url": f"{url_prefix}/after.png"},
                "changed_fraction": 0.4033,
                "changed_area_ha": 89.17,
                "metrics": [
                    {"name": "historic_water_extent", "value": 222.04, "unit": "ha"},
                    {"name": "new_built_up_proxy", "value": 89.17, "unit": "ha"},
                ],
                "water_area_series": [
                    {"date": "2022-02-01", "value": 128.29},
                    {"date": "2026-02-01", "value": 6.56},
                ],
                "overlay_url": f"{url_prefix}/overlay.png",
            },
            "gate": {
                "passed": True,
                "max_verdict": "Partly visible",
                "checks": [{"name": "cloud_cover", "passed": True, "detail": "0% unclear.", "value": 0.0, "threshold": 30.0}],
            },
            "images": {name: out / f"{name}.png" for name in ("before", "after", "overlay")},
        }

    module = pytypes.ModuleType("fake_lake_tools")
    module.TOOLS = [{"name": "lake_audit", "description": "Lake history.", "func": lake_audit,
                     "claim_types": ("lake_restoration", "desilting")}]
    monkeypatch.setitem(sys.modules, "fake_lake_tools", module)
    registry = tools.default_registry(plugins=False).load_plugins(["fake_lake_tools"])

    # Reproduces the Bellandur sequence: lake_audit runs before compute_change.
    plan = [("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("lake_audit",), ("compute_change",)]
    client = FakeClient(
        plan=plan,
        narrative="Satellite evidence shows open water of 128.29 ha before and 6.56 ha after.",
    )
    dossier = audit(client, lake, registry=registry)
    assert [e.status for e in dossier.events if e.tool in ("lake_audit", "compute_change") and e.status != "started"] == ["ok", "ok"]
    assert [p.value for p in dossier.change.water_area_series] == [128.29, 6.56]
    assert [m.name for m in dossier.change.metrics] == ["historic_water_extent", "new_built_up_proxy"]
    assert "128.29 ha before, 6.56 ha after" in dossier.verdict.summary
    with Image.open(store.images(dossier)["overlay"]) as overlay:
        assert overlay.getpixel((0, 0)) == (10, 20, 30)

    # Direct Run check: both tool results are preserved separately while ctx.change stays lake_audit's.
    ctx = AuditContext(lake, Gemini(FakeClient(down=True), model="test-model"))
    run = Run(ctx, registry, None)
    run.call("get_geometry")
    run.call("lake_audit")
    run.call("compute_change")
    assert [p["value"] for p in run.results["lake_audit"]["change"]["water_area_series"]] == [128.29, 6.56]
    assert run.results["compute_change"]["change"]["metrics"][0]["name"] == "water_area_before_ha"
    assert [p.value for p in ctx.change.water_area_series] == [128.29, 6.56]

    # Fixed fallback plan runs lake_audit first and skips redundant compute_change.
    fallback_claim = lake.model_copy(update={"id": "lake-fallback"})
    fallback = run_audit(fallback_claim, llm=Gemini(FakeClient(down=True), model="fallback-model"), registry=registry)
    assert any(e.tool == "gemini" and e.status == "error" for e in fallback.events)
    assert [p.value for p in fallback.change.water_area_series] == [128.29, 6.56]
    assert not any(e.tool == "compute_change" for e in fallback.events)

    # Reverse order (compute_change then lake_audit) also ends with lake_audit authoritative.
    reverse_claim = lake.model_copy(update={"id": "lake-reverse"})
    reverse_client = FakeClient(plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("compute_change",), ("lake_audit",)])
    reverse = audit(reverse_client, reverse_claim, registry=registry)
    assert [p.value for p in reverse.change.water_area_series] == [128.29, 6.56]


def test_fetch_imagery_handles_drain_case_without_change(monkeypatch, tmp_path):
    root = Path(__file__).resolve().parents[2]
    c103_dir = root / "cases" / "water" / "c103-drain"
    c103_result = json.loads((c103_dir / "result.json").read_text(encoding="utf-8"))
    drain_geo = json.loads((c103_dir / "drain.geojson").read_text(encoding="utf-8"))["geometry"]
    lons, lats = zip(*drain_geo["coordinates"])

    case_dir = tmp_path / "c103-drain"
    case_dir.mkdir()
    drain_claim = Claim(
        id="c103-drain",
        type=ClaimType.DRAIN,
        text="C103 storm water drain near Bellandur, Bengaluru.",
        place="C103 drain, Bellandur, Bengaluru",
    )
    cached_result = {
        "aoi": {
            "id": "c103-drain",
            "claim_id": drain_claim.id,
            "name": drain_claim.place,
            "geometry": drain_geo,
            "bbox": [min(lons), min(lats), max(lons), max(lats)],
            "origin": "osm",
            "width_m": None,
        },
        **c103_result,
    }
    (case_dir / "claim.json").write_text(drain_claim.model_dump_json(), encoding="utf-8")
    (case_dir / "result.json").write_text(json.dumps(cached_result), encoding="utf-8")
    drain_case = cases.Case("c103-drain", case_dir, drain_claim)

    # Direct fetch_imagery call on cached drain case without "change" skips cleanly with no STAC/errors.
    ctx = AuditContext(drain_claim, Gemini(FakeClient(down=True), model="test-model"), case=drain_case)
    seen = []
    run = Run(ctx, tools.default_registry(plugins=False), seen.append)
    run.call("get_geometry")
    imagery_result = run.call("fetch_imagery")
    assert imagery_result["skipped"] is True
    imagery_ok = next(e for e in seen if e.tool == "fetch_imagery" and e.status == "ok")
    assert "skip" in imagery_ok.summary.lower()
    assert not any(e.status == "error" for e in seen)

    # Full run_audit with cached drain case never errors on fetch_imagery or retries it twice.
    def drain_composite(*args, **kwargs):
        shape = (120, 90)
        green = np.full(shape, 0.08, dtype="float32")
        swir = np.full(shape, 0.2, dtype="float32")
        bands = {"B02": green, "B03": green, "B04": green, "B08": swir, "B11": swir}
        grid = Grid("EPSG:32643", (10.0, 0.0, 787800.0, 0.0, -10.0, 1433500.0), shape)
        return Composite(bands, grid, ("2021-01-15", "2021-03-10"), [{"date": "2021-02-01"}], 0.0)

    monkeypatch.setattr(cases, "all_cases", lambda: [drain_case])
    monkeypatch.setattr(stac, "fetch_composite", drain_composite)

    def flow_check(aoi, out_dir, url_prefix):
        return {"summary": "Surface DEM profile.", "flow": c103_result["flow"], "gate": c103_result["gate"]}

    module = pytypes.ModuleType("fake_drain_tools")
    module.TOOLS = [
        {"name": "flow_check", "description": "Drain profile.", "func": flow_check, "claim_types": ("drain",)},
        {"name": "terrain_profile", "description": "Drain profile.", "func": flow_check, "claim_types": ("drain",)},
    ]
    monkeypatch.setitem(sys.modules, "fake_drain_tools", module)
    registry = tools.default_registry(plugins=False).load_plugins(["fake_drain_tools"])

    plan = [("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("flow_check",), ("terrain_profile",)]
    dossier = audit(FakeClient(plan=plan), drain_claim, registry=registry)
    imagery_events = [e for e in dossier.events if e.tool == "fetch_imagery" and e.status != "started"]
    assert len(imagery_events) == 1 and imagery_events[0].status == "ok"
    assert "skip" in imagery_events[0].summary.lower()
    assert not any(e.status == "error" for e in dossier.events)
    assert dossier.verdict.value == VerdictValue.CANNOT_TELL

    # Also handles result.json that lacks both "aoi" and "change" (as stored in cases/water/c103-drain/result.json).
    no_aoi_dir = tmp_path / "c103-no-aoi"
    no_aoi_dir.mkdir()
    (no_aoi_dir / "result.json").write_text(json.dumps(c103_result), encoding="utf-8")
    no_aoi_case = cases.Case("c103-no-aoi", no_aoi_dir, drain_claim)
    monkeypatch.setattr(geometry, "user_aoi", lambda c, g: AOI.model_validate(cached_result["aoi"]))
    ctx2 = AuditContext(drain_claim, Gemini(FakeClient(down=True), model="test-model"))
    ctx2.case = no_aoi_case
    ctx2.geometry = cached_result["aoi"]["geometry"]
    run2 = Run(ctx2, registry, None)
    run2.call("get_geometry")
    assert run2.call("fetch_imagery")["skipped"] is True


def test_gemini_503_and_5xx_retry_with_backoff_then_fallback(monkeypatch):
    sleeps = []
    monkeypatch.setattr(llm.time, "sleep", sleeps.append)

    class Flaky5xxClient(FakeClient):
        def __init__(self, fail_for=2, code=503, **kwargs):
            super().__init__(**kwargs)
            self.fail_for = fail_for
            self.code = code
            self.attempts = 0

        def generate_content(self, *, model, contents, config):
            self.attempts += 1
            if self.fail_for > 0:
                self.fail_for -= 1
                raise errors.ServerError(self.code, {"error": {"code": self.code, "message": "Service Unavailable"}})
            return super().generate_content(model=model, contents=contents, config=config)

    # 2 transient 503 failures recover on the 3rd attempt (2 retries with increasing backoff).
    flaky = Flaky5xxClient(fail_for=2, code=503, plan=ROAD_PLAN)
    gem = Gemini(flaky, model="test-model")
    result = gem.generate([], llm.types.GenerateContentConfig())
    assert result.function_calls[0].name == "find_claim_sources"
    assert flaky.attempts == 3 and len(flaky.requests) == 1
    assert sleeps == [3.0, 6.0]

    # Non-503 5xx errors (e.g. 502) also retry twice with backoff before succeeding or failing.
    sleeps.clear()
    flaky_502 = Flaky5xxClient(fail_for=2, code=502, plan=ROAD_PLAN)
    result_502 = Gemini(flaky_502, model="test-model-502").generate([], llm.types.GenerateContentConfig())
    assert result_502.function_calls[0].name == "find_claim_sources"
    assert flaky_502.attempts == 3 and sleeps == [3.0, 6.0]

    # Persistent 5xx exhausts 2 retries per call and falls back cleanly to deterministic template.
    sleeps.clear()

    class Always5xxNarrativeClient(FakeClient):
        def generate_content(self, *, model, contents, config):
            schema = config.response_schema.__name__ if config.response_schema else None
            if schema == "Narrative":
                self.requests.append((model, contents, config))
                raise errors.ServerError(503, {"error": {"code": 503, "message": "high demand"}})
            return super().generate_content(model=model, contents=contents, config=config)

    failing = Always5xxNarrativeClient(plan=ROAD_PLAN)
    dossier = audit(failing)
    narrative_calls = [r for r in failing.requests if r[2].response_schema and r[2].response_schema.__name__ == "Narrative"]
    assert len(narrative_calls) == 3
    assert len(sleeps) == 2 and sleeps[1] > sleeps[0] > 0
    write_event = next(e for e in dossier.events if e.tool == "write_narrative" and e.status != "started")
    assert write_event.status == "error" and "503" in write_event.summary
    assert dossier.verdict.value == VerdictValue.VERIFIED
    assert "Verdict: Verified." in dossier.narrative


@pytest.mark.skipif(os.environ.get("RUN_LIVE") != "1", reason="live Gemini smoke test: set RUN_LIVE=1")
def test_live_smoke():
    dossier = run_audit(cases.get(ROAD).claim)
    assert dossier.verdict.value == VerdictValue.VERIFIED
    assert not any(e.tool == "gemini" and e.status == "error" for e in dossier.events)
