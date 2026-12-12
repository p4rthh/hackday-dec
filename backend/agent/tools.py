"""The built-in tools: claim sources, geometry, imagery, change and the road corridor.

Water tools are stubs returning contract fixtures until ``backend.water.tools`` replaces them.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image
from shapely.geometry import shape

from backend.contract import (
    AOI, ChangeResult, ClaimType, GateResult, Metric, Scene, TerrainResult, TimePoint,
)
from backend.core import gate, stac
from backend.core.indices import area_ha, compute_indices
from backend.roads.audit import FETCH_BUFFER_M, audit_road
from backend.roads.corridor import paved_change_mask, to_lonlat, to_utm
from backend.roads.render import true_colour

from . import claims, geometry
from .context import AuditContext
from .registry import Registry, ToolSpec

HALF_WIDTH_M = 15.0
FIXTURES = Path(__file__).resolve().parents[2] / "contract" / "fixtures"
ROAD = (ClaimType.ROAD,)
LAKES = (ClaimType.LAKE_RESTORATION, ClaimType.DESILTING)
FLOWS = (ClaimType.CHECK_DAM, ClaimType.DRAIN)
IMAGERY = ROAD + LAKES
WATER = LAKES + FLOWS


class NeedsGeometry(LookupError):
    pass


def _aoi(ctx: AuditContext) -> AOI:
    if ctx.aoi is None:
        raise NeedsGeometry("Call get_geometry first")
    return ctx.aoi


def _area_of_interest(aoi: AOI):
    """The polygon that imagery is measured over: the AOI itself, or a corridor around a line."""
    geom = shape(aoi.geometry.model_dump())
    if geom.geom_type in ("LineString", "MultiLineString"):
        line, crs = to_utm(geom)
        return to_lonlat(line.buffer(HALF_WIDTH_M, cap_style="flat"), crs)
    return geom


def find_claim_sources(ctx: AuditContext) -> dict:
    note = "Sources supplied with the claim."
    if not ctx.sources:
        ctx.sources, note = claims.find_sources(ctx.claim.text, ctx.llm)
    return {
        "sources": [s.title for s in ctx.sources],
        "summary": f"{len(ctx.sources)} source(s). {note}",
    }


def get_geometry(ctx: AuditContext) -> dict:
    cached = ctx.case.result() if ctx.case else None
    if cached and cached.get("aoi") is not None:
        ctx.aoi = AOI.model_validate(cached["aoi"])
        note = "Site geometry from the cached case"
    elif ctx.geometry:
        ctx.aoi = geometry.user_aoi(ctx.claim, ctx.geometry)
        note = "Site geometry supplied by the user"
    else:
        ctx.aoi, note = geometry.locate(ctx.claim)
    geom = shape(ctx.aoi.geometry.model_dump())
    data = {"name": ctx.aoi.name, "origin": ctx.aoi.origin, "shape": geom.geom_type, "width_m": ctx.aoi.width_m}
    if geom.geom_type in ("LineString", "MultiLineString"):
        parts = getattr(geom, "geoms", [geom])
        data["length_km"] = round(sum(to_utm(part)[0].length for part in parts) / 1000, 2)
    else:
        data["area_ha"] = round(geometry.to_utm_area(geom) / 10_000, 1)
    return {**data, "summary": note}


def _composites(ctx: AuditContext):
    area = _area_of_interest(_aoi(ctx))
    return tuple(
        stac.fetch_composite(area, window, buffer_m=FETCH_BUFFER_M)
        for window in (ctx.before_window, ctx.after_window)
    )


def _scene_data(scene: Scene) -> dict:
    return {"date": scene.date.isoformat(), "cloud_cover_pct": scene.cloud_cover_pct}


def fetch_imagery(ctx: AuditContext) -> dict:
    if ctx.case:
        cached = ctx.case.result() or {}
        if cached.get("change") is None:
            why = (
                "Drain/flow case uses terrain elevation profile and has no cached change imagery."
                if ctx.claim.type in FLOWS or "flow" in cached
                else "Cached case has no satellite change imagery."
            )
            return {"skipped": True, "reason": why, "summary": f"Skipped imagery: {why}"}
        change = ChangeResult.model_validate(cached["change"])
        ctx.use_case_images()
        before, after = change.before, change.after
        note = "Cached Sentinel-2 composites"
    else:
        composites = _composites(ctx)
        ctx.out_dir.mkdir(parents=True, exist_ok=True)
        for name, composite in zip(("before", "after"), composites):
            path = ctx.out_dir / f"{name}.png"
            true_colour(composite).save(path, optimize=True)
            ctx.images[name] = path
        before, after = (
            Scene(date=c.latest_date, collection=stac.S2, cloud_cover_pct=round(c.cloud_fraction * 100, 2),
                  image_url=f"{ctx.url_prefix}/{name}.png")
            for name, c in zip(("before", "after"), composites)
        )
        note = "Sentinel-2 L2A cloud-masked composites"
    return {
        "before": _scene_data(before), "after": _scene_data(after),
        "summary": f"{note}: before {before.date}, after {after.date}",
    }


def _measured(change: ChangeResult) -> dict:
    data = change.model_dump(mode="json", exclude={"overlay_url", "gaps", "before", "after"})
    data["before"], data["after"] = _scene_data(change.before), _scene_data(change.after)
    data["gaps_without_change"] = len(change.gaps)
    return data


def road_corridor(ctx: AuditContext) -> dict:
    aoi = _aoi(ctx)
    if ctx.case:
        result = ctx.case.result()
        ctx.use_case_images()
    else:
        line = shape(aoi.geometry.model_dump())
        if line.geom_type != "LineString":
            raise ValueError("A road audit needs a LineString centreline")
        quantity = ctx.claim.quantity
        result = audit_road(
            line, ctx.before_window, ctx.after_window, out_dir=ctx.out_dir, aoi_id=aoi.id,
            claim_id=ctx.claim.id, name=aoi.name, url_prefix=ctx.url_prefix,
            claimed_km=quantity.value if quantity and quantity.unit == "km" else None,
            claim_date=ctx.claim.completion_date, road_width_m=aoi.width_m,
        )
        ctx.images = {n: ctx.out_dir / f"{n}.png" for n in ("before", "after", "overlay")}
    ctx.change = ChangeResult.model_validate(result["change"])
    ctx.terrain = TerrainResult.model_validate(result["terrain"])
    ctx.merge_gate(GateResult.model_validate(result["gate"]))
    note = result.get("detail", {}).get("reliability_note")
    if note:
        ctx.notes.append(note)
    change = ctx.change
    return {
        "change": _measured(change),
        "terrain": ctx.terrain.model_dump(mode="json", exclude={"profile", "contours_url"}),
        "gate": ctx.gate.model_dump(mode="json"),
        "reliability_note": note,
        "summary": f"New surface on {change.changed_length_km} km; steepest gradient {ctx.terrain.max_gradient_pct}%",
    }


def compute_change(ctx: AuditContext) -> dict:
    """Water spread and surface change inside the site, from the two composites."""
    aoi = _aoi(ctx)
    before, after = _composites(ctx)
    grid = before.grid
    inside = stac.inside_mask(stac.project_aoi(_area_of_interest(aoi), grid.crs), grid, all_touched=True)
    idx_before, idx_after = compute_indices(before.bands), compute_indices(after.bands)
    paved, _ = paved_change_mask(idx_before, idx_after)
    clear = inside & np.isfinite(idx_before["mndwi"]) & np.isfinite(idx_after["mndwi"])
    if not clear.any():
        raise LookupError("No pixel of the site is clear on both dates")
    with np.errstate(invalid="ignore"):
        water_before, water_after = clear & (idx_before["mndwi"] > 0), clear & (idx_after["mndwi"] > 0)
    gained, lost, built = water_after & ~water_before, water_before & ~water_after, paved & clear
    changed = gained | lost | built

    image = np.array(true_colour(after))
    scale = image.shape[0] // grid.shape[0]
    for mask, colour in ((gained, (0, 150, 255)), (lost, (255, 61, 61)), (built, (255, 193, 7))):
        big = np.kron(mask, np.ones((scale, scale), dtype=bool))
        image[big] = (image[big] * 0.4 + np.array(colour) * 0.6).astype("uint8")
    preserve_authoritative = ctx.change_tool == "lake_audit"
    if not preserve_authoritative:
        ctx.out_dir.mkdir(parents=True, exist_ok=True)
        ctx.images["overlay"] = ctx.out_dir / "overlay.png"
        Image.fromarray(image).save(ctx.images["overlay"], optimize=True)

    ha_before, ha_after = round(area_ha(water_before, grid), 2), round(area_ha(water_after, grid), 2)
    numbers = [
        ("water_area_before_ha", ha_before, "ha"),
        ("water_area_after_ha", ha_after, "ha"),
        ("water_area_change_ha", round(ha_after - ha_before, 2), "ha"),
        ("new_built_surface_ha", round(area_ha(built, grid), 2), "ha"),
        ("clear_fraction", round(float(clear.sum() / inside.sum()), 3), "fraction"),
    ]
    dates = before.latest_date, after.latest_date
    scenes = [
        Scene(date=d, collection=stac.S2, cloud_cover_pct=round(c.cloud_fraction * 100, 2),
              image_url=f"{ctx.url_prefix}/{n}.png")
        for n, d, c in zip(("before", "after"), dates, (before, after))
    ]
    if not preserve_authoritative:
        for name, composite in zip(("before", "after"), (before, after)):
            ctx.images[name] = ctx.out_dir / f"{name}.png"
            if not ctx.images[name].is_file():
                true_colour(composite).save(ctx.images[name], optimize=True)
    change = ChangeResult(
        aoi_id=aoi.id, before=scenes[0], after=scenes[1],
        changed_fraction=round(float(changed.sum() / clear.sum()), 4),
        changed_area_ha=round(area_ha(changed, grid), 2),
        metrics=[Metric(name=n, value=v, unit=u) for n, v, u in numbers],
        water_area_series=[TimePoint(date=dates[0], value=ha_before), TimePoint(date=dates[1], value=ha_after)],
        overlay_url=f"{ctx.url_prefix}/overlay.png",
    )
    gate_result = gate.check(
        feature_width_m=aoi.width_m,
        cloud_fraction=max(before.cloud_fraction, after.cloud_fraction),
        after_date=after.latest_date,
        claim_date=ctx.claim.completion_date,
    )
    if not preserve_authoritative:
        ctx.change = change
        ctx.change_tool = "compute_change"
        ctx.merge_gate(gate_result)
    return {
        "change": _measured(change),
        "gate": (gate_result if preserve_authoritative else ctx.gate).model_dump(mode="json"),
        "summary": f"Open water {ha_before} ha before, {ha_after} ha after",
    }


def _fixture(name: str) -> dict:
    return json.loads((FIXTURES / f"{name}.lake.sample.json").read_text(encoding="utf-8"))


def _stub(name: str, description: str, claim_types: tuple, keys: tuple) -> ToolSpec:
    def func(ctx: AuditContext) -> dict:
        _aoi(ctx)
        samples = {"change": "changeresult", "terrain": "terrainresult", "flow": "flowresult", "gate": "gateresult"}
        return {
            **{key: _fixture(samples[key]) for key in keys},
            "summary": "Water module not installed: sample data only, not a measurement of this site",
        }

    return ToolSpec(name, description, func, claim_types=claim_types, stub=True)


def compute_change_spec() -> ToolSpec:
    """Internal fallback spec used only when the lake_audit plug-in is stubbed."""
    return ToolSpec(
        "compute_change",
        "Measure open-water area and new built surface inside the site, before and after "
        "(fallback when lake_audit is not installed).",
        compute_change,
        claim_types=(),
    )


def default_registry(*, plugins: bool = True) -> Registry:
    registry = Registry([
        ToolSpec("find_claim_sources", "Find and list the source notices behind the claim.", find_claim_sources),
        ToolSpec("get_geometry", "Locate the site and load its OpenStreetMap geometry. Needed before measuring.",
                 get_geometry),
        ToolSpec("fetch_imagery", "Fetch cloud-free Sentinel-2 composites from before and after the claim.",
                 fetch_imagery, claim_types=IMAGERY),
        ToolSpec("road_corridor", "Measure how much of the road corridor shows new surface, and its gradient.",
                 road_corridor, claim_types=ROAD),
        compute_change_spec(),
        _stub("lake_audit", "Lake water-spread history and encroachment inside the lake-level contour.",
              LAKES, ("change", "gate")),
        _stub("flow_check", "Whether a dam sits on a drainage line, or a drain runs downhill.", FLOWS, ("flow",)),
        _stub("terrain_profile", "Elevation, slope and profile from the free 30 m elevation model.",
              FLOWS, ("terrain",)),
    ])
    return registry.load_plugins() if plugins else registry
