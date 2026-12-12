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
    monkeypatch.delenv("GEOAUDIT_HUNT_DEADLINE_S", raising=False)
    monkeypatch.delenv("GEOAUDIT_TRUSTED_HOPS", raising=False)
    monkeypatch.delenv("GEOAUDIT_LIVE_MAX_IN_FLIGHT", raising=False)
    monkeypatch.delenv("GEOAUDIT_LIVE_RASTER_PER_HOUR", raising=False)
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

    # Unknown claim text -> honest failed event (never substitute Hardoi/Ganga)
    resp2 = client.get("/agent/audit/stream", params={"text": "New 6 km road in Pune completed."})
    assert resp2.status_code == 200
    parsed2 = _parse_sse(resp2.text)
    assert parsed2[-1][0] == "failed"

    # Known hunter region -> cached replay
    hunt_known = client.post("/hunter/scan", json={"region": "Hardoi"})
    assert hunt_known.status_code == 200
    hunt_known_events = _parse_sse(hunt_known.text)
    assert hunt_known_events[-1][0] == "watchlist"
    assert hunt_known_events[-1][1]["region"] == "Hardoi"

    # Unknown hunter region -> honest failed event (never substitute Hardoi)
    hunt_other = client.post("/hunter/scan", json={"region": "Pune"})
    assert hunt_other.status_code == 200
    hunt_other_events = _parse_sse(hunt_other.text)
    assert hunt_other_events[-1][0] == "failed"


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

    # Unknown text with 429 -> honest failed SSE event (never 500, never wrong place)
    _fake_live_audit_env(monkeypatch, FakeClient(down=True))
    resp_other = client.get("/agent/audit/stream", params={"text": "4.2 km Ring Road in Pune completed."})
    assert resp_other.status_code == 200
    parsed_other = _parse_sse(resp_other.text)
    assert parsed_other[-1][0] == "failed"

    # POST /agent/audit with 429 on unknown claim -> 503 (never 500, never wrong place)
    post_resp = client.post("/agent/audit", json={"text": "4.2 km Ring Road in Pune completed."})
    assert post_resp.status_code == 503

    # Claim Hunter with 429 during extraction -> honest failed event (never 500, never wrong region)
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
    assert hunt_events[-1][0] == "failed"


# ---------------------------------------------------------------------------
# Per-IP token bucket, global daily cap, and concurrency limits
# ---------------------------------------------------------------------------


def test_per_ip_token_bucket_uses_trusted_proxy_end_of_xff(monkeypatch):
    _fake_live_audit_env(monkeypatch)
    monkeypatch.setenv("GEOAUDIT_LIVE_DAILY_CAP", "40")

    # Spoofed first hops all share the same trusted proxy hop 10.0.0.1
    for xff in ("1.1.1.1, 10.0.0.1", "2.2.2.2, 10.0.0.1", "3.3.3.3, 10.0.0.1"):
        resp = client.post("/agent/audit", json={"case": ROAD}, headers={"X-Forwarded-For": xff})
        assert resp.status_code == 200
    assert client.get("/health").json()["remaining_today"] == 37

    # 4th audit with different spoofed first hop still hits 10.0.0.1's per-IP cap
    resp4 = client.get(
        "/agent/audit/stream",
        params={"text": "5 km highway in Nashik completed."},
        headers={"X-Forwarded-For": "4.4.4.4, 10.0.0.1"},
    )
    assert resp4.status_code == 200
    parsed4 = _parse_sse(resp4.text)
    assert parsed4[-1][0] == "failed"
    # Daily cap did NOT decrement on the rejected 4th request
    assert client.get("/health").json()["remaining_today"] == 37

    # Claim intake also counts against the global daily cap
    claim_resp = client.post(
        "/agent/claim",
        json={"text": "5 km highway in Nashik completed."},
        headers={"X-Forwarded-For": "1.2.3.4, 10.0.0.2"},
    )
    assert claim_resp.status_code == 200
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

    # 3rd hunter scan from 9.9.9.9 hits per-IP 2/hr limit -> honest failed
    r3 = client.post("/hunter/scan", json={"region": "Pune"}, headers={"X-Forwarded-For": "9.9.9.9"})
    assert r3.status_code == 200
    events3 = _parse_sse(r3.text)
    assert events3[-1][0] == "failed"

    # Remaining 1 global slot can be used by another IP, then global cap hits 0
    r_other = client.post("/hunter/scan", json={"region": "Nashik"}, headers={"X-Forwarded-For": "8.8.8.8"})
    assert r_other.status_code == 200
    assert client.get("/health").json()["remaining_today"] == 0

    # Any new IP now hits global daily cap -> honest failed
    r_cap = client.post("/hunter/scan", json={"region": "Nagpur"}, headers={"X-Forwarded-For": "7.7.7.7"})
    assert r_cap.status_code == 200
    events_cap = _parse_sse(r_cap.text)
    assert events_cap[-1][0] == "failed"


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

    # Same IP concurrent request fails immediately without blocking or 500 (never wrong place)
    second = client.get(
        "/agent/audit/stream",
        params={"text": "New 3 km road in Jaipur."},
        headers={"X-Forwarded-For": "4.4.4.4"},
    )
    assert second.status_code == 200
    parsed = _parse_sse(second.text)
    assert parsed[-1][0] == "failed"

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
    assert parsed[-1][0] == "failed"

    # Known case timeout -> falls back to known cached recording
    unblock2 = threading.Event()
    monkeypatch.setattr("backend.agent.router.run_audit", lambda *a, **k: (unblock2.wait(timeout=2), Dossier.model_validate(cases.get(ROAD).recording()))[1])
    resp_known = client.get("/agent/audit/stream", params={"case": ROAD})
    unblock2.set()
    assert resp_known.status_code == 200
    parsed_known = _parse_sse(resp_known.text)
    assert parsed_known[-1][0] == "dossier"
    assert Dossier.model_validate(parsed_known[-1][1]).id == cases.get(ROAD).recording()["id"]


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


def test_review_blocker_regressions(monkeypatch, tmp_path):
    from backend.agent import context as agent_context
    from backend.agent import tools as agent_tools
    from backend.hunter import extract, fetch, prefilter
    from backend.roads import router as roads_router

    # B3: raster quota guard + demo mode disable
    monkeypatch.setattr(roads_router, "audit_road", lambda *a, **k: {"ok": True})
    req = {
        "centreline": {"type": "LineString", "coordinates": [[80.10, 27.10], [80.12, 27.09]]},
        "before": ["2021-02-01", "2021-03-01"],
        "after": ["2026-02-01", "2026-03-01"],
    }
    for _ in range(3):
        assert client.post("/roads/audit", json=req, headers={"X-Forwarded-For": "6.6.6.6"}).status_code == 200
    assert client.post("/roads/audit", json=req, headers={"X-Forwarded-For": "6.6.6.6"}).status_code == 429

    monkeypatch.setenv("GEOAUDIT_DEMO", "1")
    assert client.post("/roads/audit", json=req, headers={"X-Forwarded-For": "7.7.7.7"}).status_code == 503
    monkeypatch.delenv("GEOAUDIT_DEMO", raising=False)

    # S5: client-supplied claim sources stripped and oversized place rejected
    _fake_live_audit_env(monkeypatch)
    bad_place = client.post(
        "/agent/audit",
        json={"claim": {"id": "c1", "type": "road", "text": "5 km road in Hardoi", "place": "x" * 121}},
    )
    assert bad_place.status_code == 422
    monkeypatch.setattr("backend.agent.router.run_audit", lambda claim, **kw: (
        assert_no_sources(claim), Dossier.model_validate(cases.get(ROAD).recording())
    )[1])

    def assert_no_sources(c):
        assert c.sources == []

    assert client.post(
        "/agent/audit",
        json={"claim": {"id": "c1", "type": "road", "text": "5 km road in Hardoi", "place": "Hardoi",
                        "sources": [{"title": "Evil", "url": "https://evil.example"}]}},
    ).status_code == 200

    # S6: malformed search URLs wrapped as UnsafeURLError
    with pytest.raises(fetch.UnsafeURLError):
        fetch.validate_url("https://[bad")
    with pytest.raises(fetch.UnsafeURLError):
        fetch.validate_url(f"https://{'a' * 70}.example.com/path")

    # S9: bare year rejected on "started in 2019", accepted on "completed in 2025"
    win_start = prefilter.FilteredWindow(
        url="https://example.org/a",
        title="Road",
        text="Work on the 5 km highway in Hardoi started in 2019.",
        work_types=("road",),
        places=("Hardoi",),
        quantities=("5 km",),
    )
    res_start = extract.validate_candidates(
        [{"type": "road", "claim_text": "5 km highway in Hardoi started in 2019", "place": "Hardoi",
          "quantity_value": 5.0, "quantity_unit": "km", "raw_quantity": "5 km",
          "completion_date": "2019-12-31", "raw_date": "2019"}],
        win_start,
    )
    assert res_start.accepted == [] and res_start.rejected[0].rule == "ungrounded_date"

    win_done = prefilter.FilteredWindow(
        url="https://example.org/b",
        title="Road",
        text="A 5 km highway in Hardoi was completed in 2025.",
        work_types=("road",),
        places=("Hardoi",),
        quantities=("5 km",),
    )
    res_done = extract.validate_candidates(
        [{"type": "road", "claim_text": "5 km highway in Hardoi was completed in 2025", "place": "Hardoi",
          "quantity_value": 5.0, "quantity_unit": "km", "raw_quantity": "5 km",
          "completion_date": "2025-12-31", "raw_date": "2025"}],
        win_done,
    )
    assert len(res_done.accepted) == 1

    # S10: find_claim_sources does not expose article titles to model
    claim = cases.get(ROAD).claim
    ctx = agent_context.AuditContext(claim, llm.Gemini())
    tool_out = agent_tools.find_claim_sources(ctx)
    assert "sources" not in tool_out and tool_out["source_count"] == len(claim.sources)

    # S3/S4/S7: Hunt deadline cancels run_hunt and emits failed
    _fake_live_audit_env(monkeypatch)
    monkeypatch.setenv("GEOAUDIT_HUNT_DEADLINE_S", "0.05")
    seen_cancel = {}
    unblock_hunt = threading.Event()

    def slow_hunt(region, **kwargs):
        seen_cancel["ev"] = kwargs.get("cancel")
        unblock_hunt.wait(timeout=2)
        return Watchlist(id="w", region=region, generated_at=dt.datetime.now(dt.timezone.utc),
                         articles_found=0, articles_fetched=0, windows_kept=0)

    monkeypatch.setattr("backend.hunter.router.run_hunt", slow_hunt)
    hunt_timeout = client.post("/hunter/scan", json={"region": "Wayanad"})
    unblock_hunt.set()
    assert hunt_timeout.status_code == 200
    assert _parse_sse(hunt_timeout.text)[-1][0] == "failed"
    assert seen_cancel["ev"] is not None and seen_cancel["ev"].is_set()
