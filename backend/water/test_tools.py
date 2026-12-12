from backend.contract import AOI, ClaimType, Geometry
from backend.agent.registry import Registry
from backend.water import tools


def test_registry_exposes_water_tools_for_their_claim_types():
    registry = Registry().load_plugins()
    assert "lake_audit" in registry.for_claim(ClaimType.LAKE_RESTORATION)
    assert "flow_check" in registry.for_claim(ClaimType.DRAIN)
    assert "terrain_profile" in registry.for_claim(ClaimType.DRAIN)
    assert "flow_check" not in registry.for_claim(ClaimType.CHECK_DAM)


def test_agent_drain_does_not_assume_burial_status(monkeypatch, tmp_path):
    seen = {}

    def fake_audit(line, **kwargs):
        seen.update(kwargs)
        return {"flow": {}, "gate": {}}

    monkeypatch.setattr(tools, "audit_drain", fake_audit)
    aoi = AOI(id="d", claim_id="c", name="drain", origin="user", bbox=(77.6, 12.9, 77.61, 12.91),
              geometry=Geometry(type="LineString", coordinates=[[77.6, 12.9], [77.61, 12.91]]))
    tools.flow_check(aoi, tmp_path, "/files")
    assert seen["buried"] is None
