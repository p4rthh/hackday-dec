import json

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.contract import AOI, ChangeResult, GateResult, TerrainResult
from backend.roads import router

client = TestClient(app)
LINE = {"type": "LineString", "coordinates": [[80.10, 27.10], [80.12, 27.09]]}
REQUEST = {"centreline": LINE, "before": ["2021-02-01", "2021-03-01"], "after": ["2026-02-01", "2026-03-01"]}


def test_cached_cases_match_the_contract_and_serve_their_files():
    cases = client.get("/roads/cases").json()
    assert cases, "no cached road case"
    for case in cases:
        AOI.model_validate(case["aoi"])
        change = ChangeResult.model_validate(case["change"])
        TerrainResult.model_validate(case["terrain"])
        GateResult.model_validate(case["gate"])
        for url in (change.before.image_url, change.after.image_url, change.overlay_url):
            assert client.get(url).headers["content-type"] == "image/png"


@pytest.mark.parametrize("path", ["cases/..%2F..%2Fbackend/app.py", "cases/x/..%2F..%2F..%2FREADME.md"])
def test_file_route_stays_inside_its_folder(path):
    assert client.get(f"/roads/files/{path}").status_code == 404


@pytest.mark.parametrize(
    "change",
    [
        {"centreline": {"type": "Point", "coordinates": [80, 27]}},
        {"centreline": {"type": "LineString", "coordinates": [[80, 27], [81, 27]]}},  # 100 km
        {"centreline": {"type": "LineString", "coordinates": [1, 2]}},
        {"after": ["2021-02-15", "2021-04-01"]},  # overlaps "before"
        {"before": ["2021-03-01", "2021-02-01"]},
    ],
)
def test_bad_requests_are_rejected_before_any_fetch(monkeypatch, change):
    monkeypatch.setattr(router, "audit_road", pytest.fail)
    assert client.post("/roads/audit", json={**REQUEST, **change}).status_code == 422


def test_post_audit_passes_the_request_through(monkeypatch, tmp_path):
    seen = {}

    def fake(line, before, after, **options):
        seen.update(options, before=before, length=len(line.coords))
        return {"ok": True}

    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    monkeypatch.setattr(router, "audit_road", fake)
    assert client.post("/roads/audit", json={**REQUEST, "claimed_km": 4.2}).json() == {"ok": True}
    assert seen["before"] == ("2021-02-01", "2021-03-01") and seen["claimed_km"] == 4.2
    assert seen["url_prefix"].startswith("/roads/files/audits/")
