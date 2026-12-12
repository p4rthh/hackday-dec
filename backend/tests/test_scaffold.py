import importlib.util
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from backend.app import app
from backend.contract import MODELS

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = sorted((ROOT / "contract" / "fixtures").glob("*.sample.json"))
BY_NAME = {m.__name__.lower(): m for m in MODELS}


def test_health(monkeypatch):
    monkeypatch.delenv("GEOAUDIT_LIVE", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    response = TestClient(app).get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "live": False, "remaining_today": 0}


@pytest.mark.parametrize("path", FIXTURES, ids=lambda p: p.name)
def test_fixture_loads(path):
    BY_NAME[path.name.split(".")[0]].model_validate_json(path.read_text(encoding="utf-8"))


def test_every_type_has_road_and_lake_fixtures():
    expected = {f"{name}.{case}.sample.json" for name in BY_NAME for case in ("road", "lake")}
    assert {p.name for p in FIXTURES} == expected


def test_generated_files_are_current():
    spec = importlib.util.spec_from_file_location("gen_contract", ROOT / "scripts" / "gen_contract.py")
    gen = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(gen)
    for path, text in gen.render().items():
        assert path.read_text(encoding="utf-8") == text, f"run scripts/gen_contract.py: {path.name}"
