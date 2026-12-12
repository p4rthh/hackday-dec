"""Water audit functions exposed to the Gemini auditor registry."""

from pathlib import Path
from shapely.geometry import shape

from .flow import audit_drain
from .lakes import audit_lake


def lake_audit(aoi, claim, out_dir, url_prefix, before_window, after_window):
    lake = shape(aoi.geometry.model_dump())
    if lake.geom_type not in ("Polygon", "MultiPolygon"):
        raise ValueError("Lake audit requires a polygon")
    result = audit_lake(lake, before_window, after_window, out_dir=out_dir, aoi_id=aoi.id,
                        claim_id=claim.id, name=aoi.name, origin=aoi.origin,
                        url_prefix=url_prefix, claim_date=claim.completion_date)
    return {"summary": "Measured two water snapshots and an unverified built-up proxy in historic water extent.",
            "change": result["change"], "terrain": result["terrain"], "gate": result["gate"],
            "images": {name: Path(out_dir) / f"{name}.png" for name in ("before", "after", "overlay")}}


def flow_check(aoi, out_dir, url_prefix):
    line = shape(aoi.geometry.model_dump())
    if line.geom_type != "LineString":
        raise ValueError("Drain profile requires a LineString")
    # No buried-status field exists in AOI. A surface DEM alone cannot establish
    # whether the drain is buried, so the agent receives an inconclusive gate.
    result = audit_drain(line, out_dir=out_dir, aoi_id=aoi.id, url_prefix=url_prefix, buried=None)
    return {"summary": "Surface DEM profile; drain depth and burial status cannot be established from space.",
            "flow": result["flow"], "gate": result["gate"], "images": {"profile": Path(out_dir) / "profile.png"}}


def terrain_profile(aoi, out_dir, url_prefix):
    return flow_check(aoi, out_dir, url_prefix)


TOOLS = [
    {"name": "lake_audit", "description": "Measure lake water spread and a built-up spectral proxy.",
     "func": lake_audit, "claim_types": ("lake_restoration", "desilting")},
    {"name": "flow_check", "description": "Sample surface elevation along a claimed drain.",
     "func": flow_check, "claim_types": ("drain",)},
    {"name": "terrain_profile", "description": "Profile surface elevation along a claimed drain.",
     "func": terrain_profile, "claim_types": ("drain",)},
]
