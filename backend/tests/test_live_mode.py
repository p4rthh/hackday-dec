"""Live-mode gating, quota guards, CORS, input limits, and cached fallbacks."""

from __future__ import annotations

import datetime as dt
import json
import threading
from pathlib import Path

import pytest
from agent_fakes import FakeClient
from fastapi.testclient import TestClient
from google.genai import errors

from backend.agent import cases, config, demo, geometry, llm
from backend.app import app
from backend.contract import AOI, Claim, ClaimType, Dossier, Geometry, Watchlist
from backend.core import quota
from backend.hunter import demo as hunter_demo
from backend.hunter import pipeline, search

client = TestClient(app)
ROAD = "ganga-expressway-hardoi"
EXTRACTED = {
    "is_public_works_claim": True,
    "type": "road",
    "feature_name": "Ring Road",
    "locality": "Pune, Maharashtra",
    "quantity_value": 4.2,
    "quantity_unit": "km",
    "completion_date": "2025-03-31",
}


def _parse_sse(body: str) -> list[tuple[str, dict]]:
    blocks = [b for b in body.strip().split("\n\n") if b.startswith("event:")]
    out = []
    for block in blocks:
        event_line, data_line = block.split("\n", 1)
        out.append((event_line.removeprefix("event: "), json.loads(data_line.removeprefix("data: "))))
    return out


@pytest.fixture(autouse=True)
def reset_live_state(tmp_path, monkeypatch):
    quota.quota.reset()
    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    monkeypatch.delenv("GEOAUDIT_LIVE", raising=False)
    monkeypatch.delenv("GEOAUDIT_DEMO", raising=False)
    monkeypatch.delenv("GEOAUDIT_LIVE_DAILY_CAP", raising=False)
    monkeypatch.delenv("GEOAUDIT_LIVE_TIMEOUT_S", raising=False)
    monkeypatch.delenv("GEMINI_MODEL", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    monkeypatch.setattr(demo.time, "sleep", lambda s: None)
    monkeypatch.setattr(hunter_demo.time, "sleep", lambda s: None)
    yield
    quota.quota.reset()


def _fake_live_audit_env(monkeypatch, fake_client=None):
    monkeypatch.setenv("GEOAUDIT_LIVE", "1")
    monkeypatch.setenv("GEOAUDIT_DEMO", "1")  # Dockerfile default must not block live mode
    monkeypatch.setenv("GEMINI_API_KEY", "AIzaTestSecretKey123456")
    fake = fake_client or FakeClient(
        plan=[("find_claim_sources", "get_geometry"), ("fetch_imagery",), ("road_corridor",)],
        claim=EXTRACTED,
        search_fails=False,
    )
    monkeypatch.setattr(llm.genai, "Client", lambda **kwargs: fake)
    return fake


# ---------------------------------------------------------------------------
# Health, model, key isolation, and CORS
# ---------------------------------------------------------------------------


def test_health_and_model_defaults(monkeypatch):
    assert config.model() == "gemini-3.5-flash-lite"
    monkeypatch.setenv("GEMINI_MODEL", "gemini-3.8-flash")
    assert config.model() == "gemini-3.8-flash"

    assert client.get("/health").json() == {"status": "ok", "live": False, "remaining_today": 0}

    monkeypatch.setenv("GEOAUDIT_LIVE", "1")
    assert client.get("/health").json() == {"status": "ok", "live": False, "remaining_today": 0}

    monkeypatch.setenv("GEMINI_API_KEY", "AIzaFakeHealthSecret999")
    monkeypatch.setenv("GEOAUDIT_LIVE_DAILY_CAP", "15")
    resp = client.get("/health")
    assert resp.status_code == 200
    assert resp.json() == {"status": "ok", "live": True, "remaining_today": 15}
    assert "AIza" not in resp.text and "FakeHealthSecret" not in resp.text


def test_api_key_reads_env_only_and_is_redacted_from_errors(monkeypatch, tmp_path):
    fake_home = tmp_path / "home"
    (fake_home / ".config").mkdir(parents=True)
    (fake_home / ".config" / ".env").write_text("GEMINI_API_KEY=AIzaFromFileShouldBeIgnored\n", encoding="utf-8")
    monkeypatch.setenv("HOME", str(fake_home))
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)
    assert config.api_key() is None

    secret = "AIzaSuperSecretKeyValue98765"
    monkeypatch.setenv("GEMINI_API_KEY", secret)

    class LeakyClient:
        def __init__(self):
            self.models = self

        def generate_content(self, **kwargs):
            raise errors.ClientError(400, {"error": {"code": 400, "message": f"bad key {secret}"}})

    gem = llm.Gemini(client=LeakyClient(), model="test-model")
    with pytest.raises(llm.GeminiUnavailable) as exc_info:
        gem.generate([], llm.types.GenerateContentConfig())
    assert secret not in str(exc_info.value)
    assert "[REDACTED]" in str(exc_info.value)


def test_cors_allows_only_vercel_and_localhost_3102():
    for origin in ("https://geoaudit-cyan.vercel.app", "http://localhost:3102"):
        resp = client.options(
            "/health",
            headers={"Origin": origin, "Access-Control-Request-Method": "GET"},
        )
        assert resp.headers.get("access-control-allow-origin") == origin

    for disallowed in ("http://localhost:3000", "https://evil.example"):
        resp = client.options(
            "/health",
            headers={"Origin": disallowed, "Access-Control-Request-Method": "GET"},
        )
        assert resp.headers.get("access-control-allow-origin") is None


# ---------------------------------------------------------------------------
# Missing key & Gemini 429/5xx fallbacks
# ---------------------------------------------------------------------------


def test_live_mode_without_api_key_falls_back_cleanly(monkeypatch):
    monkeypatch.setenv("GEOAUDIT_LIVE", "1")
    monkeypatch.setenv("GEOAUDIT_DEMO", "1")
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    # Known case -> cached replay
    resp = client.get("/agent/audit/stream", params={"case": ROAD})
    assert resp.status_code == 200
    parsed = _parse_sse(resp.text)
    assert parsed[-1][0] == "dossier"
    assert Dossier.model_validate(parsed[-1][1]).id == cases.get(ROAD).recording()["id"]

    # Unknown claim text -> AuditEvent "live quota reached, showing recorded run" + recorded run
    resp2 = client.get("/agent/audit/stream", params={"text": "New 6 km road in Pune completed."})
    assert resp2.status_code == 200
    parsed2 = _parse_sse(resp2.text)
    assert parsed2[-1][0] == "dossier"
    summaries = [d["summary"] for name, d in parsed2 if name == "audit"]
    assert any("live quota reached, showing recorded run" in s for s in summaries)

    # Known hunter region -> cached replay
    hunt_known = client.post("/hunter/scan", json={"region": "Hardoi"})
    assert hunt_known.status_code == 200
    hunt_known_events = _parse_sse(hunt_known.text)
    assert hunt_known_events[-1][0] == "watchlist"
    assert hunt_known_events[-1][1]["region"] == "Hardoi"

    # Unknown hunter region -> AuditEvent "live quota reached, showing recorded run" + recorded watchlist
    hunt_other = client.post("/hunter/scan", json={"region": "Pune"})
    assert hunt_other.status_code == 200
    hunt_other_events = _parse_sse(hunt_other.text)
    assert hunt_other_events[-1][0] == "watchlist"
    assert any(
        "live quota reached, showing recorded run" in d["summary"]
        for name, d in hunt_other_events
        if name == "audit"
    )


def test_gemini_429_and_5xx_after_retries_fall_back_never_500(monkeypatch):
    monkeypatch.setattr(llm.time, "sleep", lambda s: None)

    class Always503Client(FakeClient):
        def generate_content(self, *, model, contents, config):
            raise errors.ServerError(503, {"error": {"code": 503, "message": "unavailable AIzaLeakCheck123"}})

    # Known case with 503 after retries -> cached replay
    _fake_live_audit_env(monkeypatch, Always503Client())
    resp_known = client.get("/agent/audit/stream", params={"case": ROAD})
    assert resp_known.status_code == 200
    parsed_known = _parse_sse(resp_known.text)
    assert parsed_known[-1][0] == "dossier"
    assert "AIzaLeakCheck123" not in resp_known.text

    # Unknown text with 429 -> AuditEvent "live quota reached, showing recorded run" + recorded run
    _fake_live_audit_env(monkeypatch, FakeClient(down=True))
    resp_other = client.get("/agent/audit/stream", params={"text": "4.2 km Ring Road in Pune completed."})
    assert resp_other.status_code == 200
    parsed_other = _parse_sse(resp_other.text)
    assert parsed_other[-1][0] == "dossier"
    assert any(
        "live quota reached, showing recorded run" in d["summary"]
        for name, d in parsed_other
        if name == "audit"
    )

    # POST /agent/audit with 429 -> returns Dossier (200), never 500
    post_resp = client.post("/agent/audit", json={"text": "4.2 km Ring Road in Pune completed."})
    assert post_resp.status_code == 200
    Dossier.model_validate(post_resp.json())

    # Claim Hunter with 429 during extraction -> fallback watchlist (never 500)
    monkeypatch.setattr(
        search,
        "search_and_fetch",
        lambda region, **kwargs: (
            [],
            [
                search.FetchedArticle(
                    url="https://example.org/pune",
                    title="Pune Road",
                    text="The 12 km highway in Pune was completed in March 2025.",
                    provider="gdelt",
                    fetched_html=True,
                )
            ],
            [],
        ),
    )
    hunt_resp = client.post("/hunter/scan", json={"region": "Pune"})
    assert hunt_resp.status_code == 200
    hunt_events = _parse_sse(hunt_resp.text)
    assert hunt_events[-1][0] == "watchlist"
    assert any(
        "live quota reached, showing recorded run" in d["summary"]
        for name, d in hunt_events
        if name == "audit"
    )


# ---------------------------------------------------------------------------
# Per-IP token bucket, global daily cap, and concurrency limits
# ---------------------------------------------------------------------------


def test_per_ip_token_bucket_uses_x_forwarded_for_first_hop(monkeypatch):
    _fake_live_audit_env(monkeypatch)
    monkeypatch.setenv("GEOAUDIT_LIVE_DAILY_CAP", "40")

    # 3 live audits allowed per hour for IP 1.2.3.4 (varying downstream proxy hops)
    for i, xff in enumerate(("1.2.3.4, 10.0.0.1", "1.2.3.4, 10.0.0.2", "1.2.3.4")):
        resp = client.post("/agent/audit", json={"case": ROAD}, headers={"X-Forwarded-For": xff})
        assert resp.status_code == 200
    assert client.get("/health").json()["remaining_today"] == 37

    # 4th audit for same IP hits per-IP cap -> falls back with quota AuditEvent on unknown text
    resp4 = client.get(
        "/agent/audit/stream",
        params={"text": "5 km highway in Nashik completed."},
        headers={"X-Forwarded-For": "1.2.3.4, 10.0.0.9"},
    )
    assert resp4.status_code == 200
    parsed4 = _parse_sse(resp4.text)
    assert parsed4[-1][0] == "dossier"
    assert any("live quota reached, showing recorded run" in d["summary"] for n, d in parsed4 if n == "audit")
    # Daily cap did NOT decrement on the rejected 4th request
    assert client.get("/health").json()["remaining_today"] == 37

    # Different first hop still has quota
    resp_other_ip = client.post(
        "/agent/audit",
        json={"case": ROAD},
        headers={"X-Forwarded-For": "5.6.7.8, 10.0.0.1"},
    )
    assert resp_other_ip.status_code == 200
    assert client.get("/health").json()["remaining_today"] == 36


def test_hunter_per_ip_limit_and_global_daily_cap(monkeypatch):
    _fake_live_audit_env(monkeypatch)
    monkeypatch.setenv("GEOAUDIT_LIVE_DAILY_CAP", "3")
    monkeypatch.setenv("GEOAUDIT_TEST", "1")

    monkeypatch.setattr(search, "search_and_fetch", lambda region, **kwargs: ([], [], []))

    # 2 live hunter scans from IP 9.9.9.9 succeed
    for _ in range(2):
        r = client.post("/hunter/scan", json={"region": "Pune"}, headers={"X-Forwarded-For": "9.9.9.9"})
        assert r.status_code == 200
        events = _parse_sse(r.text)
        assert events[-1][0] == "watchlist"
        assert not any("live quota reached" in d["summary"] for n, d in events if n == "audit")

    assert client.get("/health").json()["remaining_today"] == 1

    # 3rd hunter scan from 9.9.9.9 hits per-IP 2/hr limit -> fallback
    r3 = client.post("/hunter/scan", json={"region": "Pune"}, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r3.status_code == 200
    events3 = _parse_sse(r3.text)
    assert events3[-1][0] == "watchlist"
    assert any("live quota reached, showing recorded run" in d["summary"] for n, d in events3 if n == "audit")

    # Remaining 1 global slot can be used by another IP, then global cap hits 0
    r_other = client.post("/hunter/scan", json={"region": "Nashik"}, headers={"X-Forwarded-For": "8.8.8.8"})
    assert r_other.status_code == 200
    assert client.get("/health").json()["remaining_today"] == 0

    # Any new IP now hits global daily cap -> fallback
    r_cap = client.post("/hunter/scan", json={"region": "Nagpur"}, headers={"X-Forwarded-For": "7.7.7.7"})
    assert r_cap.status_code == 200
    events_cap = _parse_sse(r_cap.text)
    assert events_cap[-1][0] == "watchlist"
    assert any("live quota reached, showing recorded run" in d["summary"] for n, d in events_cap if n == "audit")


def test_quota_token_bucket_refill_and_daily_rollover(monkeypatch):
    now = [1000.0]
    day = [dt.date(2026, 12, 12)]
    mgr = quota.QuotaManager(clock=lambda: now[0], today_fn=lambda: day[0])
    monkeypatch.setenv("GEOAUDIT_LIVE", "1")
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    monkeypatch.setenv("GEOAUDIT_LIVE_DAILY_CAP", "10")

    for _ in range(3):
        lease, reason = mgr.acquire("audit", "1.1.1.1")
        assert lease is not None and reason == "ok"
        lease.release()

    denied, reason = mgr.acquire("audit", "1.1.1.1")
    assert denied is None and reason == "ip_rate_limit"

    # Advance 1 hour -> bucket refilled
    now[0] += 3600.0
    lease, reason = mgr.acquire("audit", "1.1.1.1")
    assert lease is not None and reason == "ok"
    lease.release()
    assert mgr.health_status()["remaining_today"] == 6

    # Advance 1 UTC day -> daily cap resets
    day[0] = dt.date(2026, 12, 13)
    assert mgr.health_status()["remaining_today"] == 10


def test_max_one_concurrent_live_run_per_ip(monkeypatch):
    _fake_live_audit_env(monkeypatch)
    started = threading.Event()
    release = threading.Event()

    def slow_audit(*args, **kwargs):
        started.set()
        release.wait(timeout=5)
        return Dossier.model_validate(cases.get(ROAD).recording())

    monkeypatch.setattr("backend.agent.router.run_audit", slow_audit)

    first_result = {}

    def run_first():
        first_result["resp"] = client.post(
            "/agent/audit",
            json={"case": ROAD},
            headers={"X-Forwarded-For": "4.4.4.4"},
        )

    t = threading.Thread(target=run_first)
    t.start()
    assert started.wait(timeout=3)

    # Same IP concurrent request falls back immediately without blocking or 500
    second = client.get(
        "/agent/audit/stream",
        params={"text": "New 3 km road in Jaipur."},
        headers={"X-Forwarded-For": "4.4.4.4"},
    )
    assert second.status_code == 200
    parsed = _parse_sse(second.text)
    assert parsed[-1][0] == "dossier"
    assert any("live quota reached, showing recorded run" in d["summary"] for n, d in parsed if n == "audit")

    release.set()
    t.join(timeout=5)
    assert first_result["resp"].status_code == 200

    # Slot is released after first finishes
    monkeypatch.setattr(
        "backend.agent.router.run_audit",
        lambda *a, **k: Dossier.model_validate(cases.get(ROAD).recording()),
    )
    third = client.post("/agent/audit", json={"case": ROAD}, headers={"X-Forwarded-For": "4.4.4.4"})
    assert third.status_code == 200


def test_live_stream_timeout_falls_back_cleanly(monkeypatch):
    _fake_live_audit_env(monkeypatch)
    monkeypatch.setenv("GEOAUDIT_LIVE_TIMEOUT_S", "0.05")
    unblock = threading.Event()

    def stalled_audit(*args, **kwargs):
        unblock.wait(timeout=2)
        return Dossier.model_validate(cases.get(ROAD).recording())

    monkeypatch.setattr("backend.agent.router.run_audit", stalled_audit)
    monkeypatch.setattr(
        "backend.agent.claims.extract_claim",
        lambda text: Claim(id="c-1", type=ClaimType.ROAD, text=text, place="Pune, Maharashtra"),
    )

    resp = client.get("/agent/audit/stream", params={"text": "6 km road in Pune."})
    unblock.set()
    assert resp.status_code == 200
    parsed = _parse_sse(resp.text)
    assert parsed[-1][0] == "dossier"
    assert any("live quota reached, showing recorded run" in d["summary"] for n, d in parsed if n == "audit")


# ---------------------------------------------------------------------------
# Input limits: 300-char text/region, non-India bboxes, AOI area cap
# ---------------------------------------------------------------------------


def test_input_limits_300_chars_india_bbox_and_aoi_area(monkeypatch):
    _fake_live_audit_env(monkeypatch)

    long_text = "x" * 301
    assert client.post("/agent/claim", json={"text": long_text}).status_code == 422
    assert client.post("/agent/audit", json={"text": long_text}).status_code == 422
    assert client.get("/agent/audit/stream", params={"text": long_text}).status_code == 422
    assert client.post(
        "/agent/audit",
        json={"claim": {"id": "c1", "type": "road", "text": long_text, "place": "Hardoi"}},
    ).status_code == 422
    assert client.post("/hunter/scan", json={"region": long_text}).status_code == 422

    # Non-India bbox rejected on /agent/audit and /roads/audit
    london_poly = {
        "type": "Polygon",
        "coordinates": [[[-0.15, 51.50], [-0.10, 51.50], [-0.10, 51.52], [-0.15, 51.52], [-0.15, 51.50]]],
    }
    resp_london = client.post("/agent/audit", json={"case": ROAD, "geometry": london_poly})
    assert resp_london.status_code == 422
    assert "India" in resp_london.json()["detail"]

    london_line = {"type": "LineString", "coordinates": [[-0.15, 51.50], [-0.14, 51.505]]}
    resp_roads = client.post(
        "/roads/audit",
        json={"centreline": london_line, "before": ["2021-02-01", "2021-03-01"], "after": ["2026-02-01", "2026-03-01"]},
    )
    assert resp_roads.status_code == 422

    # Oversized polygon inside India (> 50 sq km: ~20km x 20km = 400 sq km) rejected
    huge_india_poly = {
        "type": "Polygon",
        "coordinates": [[[77.50, 12.80], [77.70, 12.80], [77.70, 13.00], [77.50, 13.00], [77.50, 12.80]]],
    }
    resp_huge = client.post("/agent/audit", json={"case": ROAD, "geometry": huge_india_poly})
    assert resp_huge.status_code == 422
