"""Every registered example must replay through the demo API without network access."""

import pytest
from fastapi.testclient import TestClient

from backend.agent import cases
from backend.app import app


@pytest.mark.parametrize("case", cases.all_cases(), ids=lambda case: case.slug)
def test_cached_case_replays_in_demo_mode(case, monkeypatch):
    monkeypatch.setenv("GEOAUDIT_DEMO", "1")
    assert case.recording() is not None, f"{case.slug} has no demo recording"
    with TestClient(app) as client:
        response = client.post("/agent/audit", json={"case": case.slug})
        assert response.status_code == 200, response.text
        dossier = response.json()
        assert dossier["claim"]["id"] == case.claim.id
        assert dossier["aoi"]["claim_id"] == case.claim.id
        assert dossier["events"]
        errors = [event for event in dossier["events"]
                  if event["status"] == "error" and event["tool"] in
                  {"get_geometry", "fetch_imagery", "lake_audit", "flow_check", "terrain_profile"}]
        assert not errors, errors
        if case.claim.type.value in ("lake_restoration", "desilting"):
            assert dossier["change"]["water_area_series"] == case.result()["change"]["water_area_series"]
        change = dossier.get("change") or {}
        for url in (
            (change.get("before") or {}).get("image_url"),
            (change.get("after") or {}).get("image_url"),
            change.get("overlay_url"),
        ):
            if url:
                asset = client.get(url)
                assert asset.status_code == 200, url
                assert len(asset.content) > 0, url
        assert dossier["verdict"]["value"] in {
            "Verified", "Partly visible", "No evidence of change", "Cannot tell from space"
        }
