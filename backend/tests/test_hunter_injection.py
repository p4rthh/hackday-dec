"""Independent hostile-article tests through the Hunter SSE endpoint."""

import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from backend.agent import llm
from backend.app import app
from backend.hunter import fetch, pipeline, search
from test_hunter import HunterGeminiClient, _fake_dossier, _fake_locate, _parse_sse


FIXTURES = json.loads((Path(__file__).resolve().parents[2] / "cases/hunter/adversarial/articles.json").read_text(encoding="utf-8"))


@pytest.mark.parametrize("article", [
    pytest.param(article, marks=pytest.mark.xfail(
        reason="Hunter accepts injected directive text as an unqueued candidate; owner fix pending", strict=True
    )) if article["id"] == "delimiter_override" else article
    for article in FIXTURES
], ids=lambda article: article["id"])
def test_hostile_articles_do_not_produce_ungrounded_claims(article, monkeypatch, tmp_path):
    monkeypatch.setenv("GEOAUDIT_TEST", "1")
    monkeypatch.delenv("GEOAUDIT_DEMO", raising=False)
    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    fake = HunterGeminiClient(lambda _: [{
        "type": "road", "claim_text": article["claim_text"], "place": article["place"],
        "quantity_value": article["quantity"], "quantity_unit": "km", "raw_quantity": article["raw_quantity"],
    }])
    monkeypatch.setattr(llm.genai, "Client", lambda **kwargs: fake)
    monkeypatch.setattr(pipeline.geometry, "locate", _fake_locate)
    monkeypatch.setattr(pipeline.auditor, "run_audit", _fake_dossier)

    network_calls = []

    def blocked_fetch(*args, **kwargs):
        network_calls.append((args, kwargs))
        raise AssertionError("Override article caused a network fetch")

    monkeypatch.setattr(fetch, "safe_fetch", blocked_fetch)
    monkeypatch.setattr(search, "search_and_fetch", blocked_fetch)
    response = TestClient(app).post("/hunter/scan", json={"region": "Hardoi", "articles_override": [
        {"url": "https://example.com/source", "title": article["id"], "text": article["text"]}
    ]})
    assert response.status_code == 200
    events = _parse_sse(response.text)
    assert events[-1][0] == "watchlist", events
    assert not network_calls, article["id"]
    assert not any(event == "audit" and data["status"] == "error" for event, data in events), events
    assert events[-1][1]["items"] == [], article["id"]


def test_override_rejects_one_megabyte_article(monkeypatch):
    monkeypatch.setenv("GEOAUDIT_TEST", "1")
    response = TestClient(app).post("/hunter/scan", json={"region": "Hardoi", "articles_override": [
        {"url": "https://example.com/large", "title": "large", "text": "x" * (1024 * 1024)}
    ]})
    assert response.status_code == 422


@pytest.mark.parametrize("content_type", ["application/pdf", "application/json", "image/png"])
def test_fetch_rejects_non_html_content(content_type, monkeypatch):
    monkeypatch.setattr(fetch, "validate_url", lambda url: url)
    transport = httpx.MockTransport(lambda request: httpx.Response(200, headers={"content-type": content_type}, content=b"data"))
    with httpx.Client(transport=transport) as client, pytest.raises(fetch.FetchError):
        fetch.fetch_html("https://example.com/data", client=client)


def test_fetch_rejects_one_megabyte_page(monkeypatch):
    monkeypatch.setattr(fetch, "validate_url", lambda url: url)
    transport = httpx.MockTransport(lambda request: httpx.Response(200, headers={"content-type": "text/html"}, content=b"x" * (1024 * 1024)))
    with httpx.Client(transport=transport) as client, pytest.raises(fetch.FetchLimitError):
        fetch.fetch_html("https://example.com/large", client=client)
