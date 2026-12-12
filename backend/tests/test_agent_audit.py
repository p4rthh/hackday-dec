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
from backend.agent.registry import Registry, ToolSpec
from backend.contract import AOI, Claim, ClaimType, Geometry, VerdictValue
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


def _offered_tools(client: FakeClient) -> list[str]:
    agent_requests = [r for r in client.requests if r[2].tools and r[2].tools[0].function_declarations]
    assert agent_requests
    return [decl.name for decl in agent_requests[0][2].tools[0].function_declarations]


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

    # Lake claims offer lake_audit instead of compute_change and reject off-plan compute_change calls.
    plan = [("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("lake_audit",), ("compute_change",)]
    client = FakeClient(
        plan=plan,
        narrative="Satellite evidence shows open water of 128.29 ha before and 6.56 ha after.",
    )
    dossier = audit(client, lake, registry=registry)
    assert _offered_tools(client) == ["find_claim_sources", "get_geometry", "fetch_imagery", "lake_audit"]
    assert [e.status for e in dossier.events if e.tool in ("lake_audit", "compute_change") and e.status != "started"] == ["ok", "error"]
    rejected = next(e for e in dossier.events if e.tool == "compute_change")
    assert rejected.status == "error" and "not allowed" in rejected.summary.lower()
    assert [p.value for p in dossier.change.water_area_series] == [128.29, 6.56]
    assert [m.name for m in dossier.change.metrics] == ["historic_water_extent", "new_built_up_proxy"]
    assert "128.29 ha before, 6.56 ha after" in dossier.verdict.summary
    with Image.open(store.images(dossier)["overlay"]) as overlay:
        assert overlay.getpixel((0, 0)) == (10, 20, 30)

    # Direct Run check: compute_change is rejected with an error AuditEvent while lake_audit succeeds.
    ctx = AuditContext(lake, Gemini(FakeClient(down=True), model="test-model"))
    seen = []
    run = Run(ctx, registry, seen.append)
    run.call("get_geometry")
    run.call("lake_audit")
    rejected_result = run.call("compute_change")
    assert "error" in rejected_result and "compute_change" not in run.results
    assert any(e.tool == "compute_change" and e.status == "error" for e in seen)
    assert [p.value for p in ctx.change.water_area_series] == [128.29, 6.56]

    # Fixed fallback plan runs lake_audit and never compute_change.
    fallback_claim = lake.model_copy(update={"id": "lake-fallback"})
    fallback = run_audit(fallback_claim, llm=Gemini(FakeClient(down=True), model="fallback-model"), registry=registry)
    assert any(e.tool == "gemini" and e.status == "error" for e in fallback.events)
    assert [p.value for p in fallback.change.water_area_series] == [128.29, 6.56]
    assert not any(e.tool == "compute_change" for e in fallback.events)

    # Off-plan compute_change before lake_audit (including for desilting) is rejected and still finishes with lake_audit.
    desilting_claim = lake.model_copy(update={"id": "desilt-reverse", "type": ClaimType.DESILTING})
    reverse_client = FakeClient(plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("compute_change",), ("lake_audit",)])
    reverse = audit(reverse_client, desilting_claim, registry=registry)
    assert _offered_tools(reverse_client) == ["find_claim_sources", "get_geometry", "fetch_imagery", "lake_audit"]
    assert any(e.tool == "compute_change" and e.status == "error" for e in reverse.events)
    assert [p.value for p in reverse.change.water_area_series] == [128.29, 6.56]


def test_drain_and_check_dam_plans_exclude_imagery_and_compute_change(monkeypatch, tmp_path):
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

    monkeypatch.setattr(cases, "all_cases", lambda: [drain_case])
    monkeypatch.setattr(stac, "fetch_composite", lambda *a, **kw: pytest.fail("STAC should not be called for drain/check_dam"))
    drain_aoi = AOI.model_validate(cached_result["aoi"])
    monkeypatch.setattr(geometry, "locate", lambda c: (drain_aoi.model_copy(update={"claim_id": c.id}), "test drain"))
    monkeypatch.setattr(geometry, "user_aoi", lambda c, g: drain_aoi.model_copy(update={"claim_id": c.id}))

    def flow_check(aoi, out_dir, url_prefix):
        return {"summary": "Surface DEM profile.", "flow": c103_result["flow"], "gate": c103_result["gate"]}

    module = pytypes.ModuleType("fake_drain_tools")
    module.TOOLS = [
        {"name": "flow_check", "description": "Drain profile.", "func": flow_check, "claim_types": ("drain",)},
        {"name": "terrain_profile", "description": "Drain profile.", "func": flow_check, "claim_types": ("drain",)},
    ]
    monkeypatch.setitem(sys.modules, "fake_drain_tools", module)
    registry = tools.default_registry(plugins=False).load_plugins(["fake_drain_tools"])

    # Clean C103 drain run offers only drain-relevant tools and never calls fetch_imagery, compute_change, or look_at_images.
    clean_client = FakeClient(
        plan=[("find_claim_sources", "get_geometry"), ("flow_check",), ("terrain_profile",)],
        narrative="Satellite evidence does not show whether this structure was built.",
    )
    clean = audit(clean_client, drain_claim, registry=registry)
    assert _offered_tools(clean_client) == ["find_claim_sources", "get_geometry", "flow_check", "terrain_profile"]
    assert "drain" in clean_client.requests[0][2].system_instruction.lower()
    assert clean.change is None
    assert not any(e.tool in ("fetch_imagery", "compute_change", "look_at_images") for e in clean.events)
    assert not any(e.status == "error" for e in clean.events)
    assert [e.tool for e in clean.events if e.status == "ok"] == [
        "find_claim_sources", "get_geometry", "flow_check", "terrain_profile",
        "decide_verdict", "write_narrative", "check_numbers",
    ]
    assert clean.verdict.value == VerdictValue.CANNOT_TELL

    # Gemini-down fallback for C103 drain also skips fetch_imagery/compute_change.
    fallback = audit(FakeClient(down=True), drain_claim.model_copy(update={"id": "c103-fallback"}), registry=registry)
    assert fallback.change is None
    assert not any(e.tool in ("fetch_imagery", "compute_change", "look_at_images") for e in fallback.events)
    assert fallback.verdict.value == VerdictValue.CANNOT_TELL

    # Off-plan calls (fetch_imagery, compute_change) are rejected with error AuditEvents even if a custom registry
    # leaves them registered for all claim types.
    broad_registry = Registry([
        ToolSpec("find_claim_sources", "Sources", tools.find_claim_sources),
        ToolSpec("get_geometry", "Geometry", tools.get_geometry),
        ToolSpec("fetch_imagery", "Imagery", lambda ctx: pytest.fail("fetch_imagery must not run")),
        ToolSpec("compute_change", "Change", lambda ctx: pytest.fail("compute_change must not run")),
        ToolSpec("flow_check", "Flow", flow_check, claim_types=(ClaimType.DRAIN, ClaimType.CHECK_DAM), external=True),
        ToolSpec("terrain_profile", "Terrain", flow_check, claim_types=(ClaimType.DRAIN, ClaimType.CHECK_DAM), external=True),
    ])
    offplan_client = FakeClient(
        plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery", "compute_change"), ("flow_check", "terrain_profile")],
        narrative="Satellite evidence does not show whether this structure was built.",
    )
    streamed = []
    offplan = audit(offplan_client, drain_claim.model_copy(update={"id": "c103-offplan"}), registry=broad_registry, emit=streamed.append)
    assert _offered_tools(offplan_client) == ["find_claim_sources", "get_geometry", "flow_check", "terrain_profile"]
    assert offplan.change is None
    for tool_name in ("fetch_imagery", "compute_change"):
        ev = next(e for e in offplan.events if e.tool == tool_name)
        assert ev.status == "error" and "not allowed" in ev.summary.lower()
        assert ev in streamed
    assert not any(e.tool == "look_at_images" for e in offplan.events)

    # check_dam claims also filter out fetch_imagery/compute_change and reject off-plan calls with AuditEvents.
    dam_claim = Claim(
        id="dam-1",
        type=ClaimType.CHECK_DAM,
        text="Check dam on Arkavathi stream near Hessarghatta.",
        place="Hessarghatta, Bengaluru",
    )
    dam_client = FakeClient(plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery", "compute_change"), ("flow_check",)])
    dam_dossier = audit(dam_client, dam_claim, geometry=Geometry(**drain_geo), registry=broad_registry)
    assert _offered_tools(dam_client) == ["find_claim_sources", "get_geometry", "flow_check", "terrain_profile"]
    assert dam_dossier.change is None
    assert [e.status for e in dam_dossier.events if e.tool == "fetch_imagery"] == ["error"]
    assert [e.status for e in dam_dossier.events if e.tool == "compute_change"] == ["error"]
    assert not any(e.tool == "look_at_images" for e in dam_dossier.events)

    # Also check check_dam against default_registry() (plugins=True): never offers fetch_imagery/compute_change.
    dam_default_client = FakeClient(plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("compute_change",)])
    dam_default = run_audit(
        dam_claim.model_copy(update={"id": "dam-default"}),
        geometry=Geometry(**drain_geo),
        llm=Gemini(dam_default_client, model="test-model"),
        registry=tools.default_registry(),
    )
    offered_dam_default = _offered_tools(dam_default_client)
    assert "fetch_imagery" not in offered_dam_default and "compute_change" not in offered_dam_default
    assert [e.status for e in dam_default.events if e.tool == "fetch_imagery"] == ["error"]
    assert [e.status for e in dam_default.events if e.tool == "compute_change"] == ["error"]
    assert dam_default.change is None

    # Low-level fetch_imagery helper still skips cleanly when invoked directly on a cached case without "change".
    no_aoi_dir = tmp_path / "c103-no-aoi"
    no_aoi_dir.mkdir()
    (no_aoi_dir / "result.json").write_text(json.dumps(c103_result), encoding="utf-8")
    ctx2 = AuditContext(drain_claim, Gemini(FakeClient(down=True), model="test-model"))
    ctx2.case = cases.Case("c103-no-aoi", no_aoi_dir, drain_claim)
    assert tools.fetch_imagery(ctx2)["skipped"] is True


def test_claim_type_tool_filtering_across_default_registry(lake):
    registry = tools.default_registry()
    assert list(registry.for_claim(ClaimType.ROAD)) == ["find_claim_sources", "get_geometry", "fetch_imagery", "road_corridor"]
    assert list(registry.for_claim(ClaimType.LAKE_RESTORATION)) == ["find_claim_sources", "get_geometry", "fetch_imagery", "lake_audit"]
    assert list(registry.for_claim(ClaimType.DESILTING)) == ["find_claim_sources", "get_geometry", "fetch_imagery", "lake_audit"]
    assert list(registry.for_claim(ClaimType.DRAIN)) == ["find_claim_sources", "get_geometry", "flow_check", "terrain_profile"]
    check_dam_tools = set(registry.for_claim(ClaimType.CHECK_DAM))
    assert "fetch_imagery" not in check_dam_tools and "compute_change" not in check_dam_tools

    # Default registry (with real water plugin loaded) also rejects off-plan compute_change for lake claims.
    seen = []
    lake_run = Run(AuditContext(lake, Gemini(FakeClient(down=True), model="test-model")), registry, seen.append)
    assert "compute_change" not in lake_run.specs
    assert "error" in lake_run.call("compute_change")
    assert [e.status for e in seen if e.tool == "compute_change"] == ["error"]

    # Road claims reject off-plan water tools with an AuditEvent.
    road_client = FakeClient(plan=[("find_claim_sources", "get_geometry"), ("lake_audit",), ("fetch_imagery",), ("road_corridor",)])
    dossier = run_audit(cases.get(ROAD).claim, llm=Gemini(road_client, model="test-model"), registry=registry)
    assert _offered_tools(road_client) == ["find_claim_sources", "get_geometry", "fetch_imagery", "road_corridor"]
    assert [e.status for e in dossier.events if e.tool == "lake_audit"] == ["error"]
    assert dossier.verdict.value == VerdictValue.VERIFIED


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
