"""HTTP surface: claim intake, audit, event stream, dossier endpoints and demo mode."""

import json

import pytest
from agent_fakes import FakeClient
from fastapi.testclient import TestClient

from backend.agent import cases, demo, llm
from backend.app import app
from backend.contract import Claim, Dossier

client = TestClient(app)
ROAD = "ganga-expressway-hardoi"
EXTRACTED = {
    "is_public_works_claim": True, "type": "road", "feature_name": "Sample Road", "locality": "Testpur",
    "quantity_value": 4.2, "quantity_unit": "km", "completion_date": None,
}


@pytest.fixture(autouse=True)
def fake(tmp_path, monkeypatch):
    monkeypatch.setenv("GEOAUDIT_CACHE", str(tmp_path))
    monkeypatch.delenv("GEOAUDIT_DEMO", raising=False)
    monkeypatch.setenv("GEMINI_API_KEY", "test-key")
    fake = FakeClient(claim=EXTRACTED, search_fails=False)
    monkeypatch.setattr(llm.genai, "Client", lambda api_key: fake)
    return fake


def events(body: str):
    pairs = [block.split("\n", 1) for block in body.strip().split("\n\n") if block.startswith("event:")]
    return [(name.removeprefix("event: "), json.loads(data.removeprefix("data: "))) for name, data in pairs]


def test_claim_intake_cites_the_grounding_result():
    response = client.post("/agent/claim", json={"text": "4.2 km Sample Road in Testpur completed."})
    claim = Claim.model_validate(response.json())
    assert claim.quantity.value == 4.2 and claim.place == "Sample Road, Testpur"
    assert [s.url for s in claim.sources] == ["https://example.org/tender"]


def test_text_that_is_not_a_claim_is_rejected(fake):
    fake.claim = {**EXTRACTED, "is_public_works_claim": False}
    assert client.post("/agent/claim", json={"text": "hello"}).status_code == 422


def test_audit_then_pdf_and_rti():
    response = client.post("/agent/audit", json={"case": ROAD})
    assert response.status_code == 200, response.text
    dossier = Dossier.model_validate(response.json())
    assert client.get(f"/dossier/{dossier.id}").json()["id"] == dossier.id
    document = client.get(f"/dossier/{dossier.id}/pdf")
    assert document.headers["content-type"] == "application/pdf" and document.content.startswith(b"%PDF")
    assert "Right to Information Act, 2005" in client.get(f"/dossier/{dossier.id}/rti").text
    assert client.get("/dossier/nope/pdf").status_code == 404


def test_stream_sends_events_then_the_dossier():
    response = client.get("/agent/audit/stream", params={"case": ROAD})
    assert response.headers["content-type"].startswith("text/event-stream")
    names = [name for name, _ in events(response.text)]
    assert names[-1] == "dossier" and set(names[:-1]) == {"audit"}


def test_unknown_case_is_404():
    assert client.get("/agent/audit/stream", params={"case": "nothing"}).status_code == 404


def test_demo_mode_replays_the_recording_without_gemini(fake, monkeypatch):
    monkeypatch.setenv("GEOAUDIT_DEMO", "1")
    monkeypatch.setattr(demo.time, "sleep", lambda s: None)
    recorded = cases.get(ROAD).recording()
    stream = events(client.get("/agent/audit/stream", params={"case": ROAD}).text)
    assert [d["seq"] for n, d in stream if n == "audit"] == [e["seq"] for e in recorded["events"]]
    assert stream[-1][1]["id"] == recorded["id"]
    text = cases.get(ROAD).claim.text
    assert client.post("/agent/claim", json={"text": text}).json()["id"] == "ganga-expressway"
    assert client.post("/agent/claim", json={"text": "some other claim"}).status_code == 404
    assert client.get(f"/dossier/{recorded['id']}/pdf").status_code == 200
    assert fake.requests == []
