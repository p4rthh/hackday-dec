"""Shared contract: the source of truth for every type that crosses a module boundary.

After editing, run `python scripts/gen_contract.py` and announce the change on the board.

Conventions: coordinates are WGS84 [lon, lat]; *_pct is 0-100; *_fraction and
confidence are 0-1; dates are ISO 8601.
"""

import datetime as dt
from enum import Enum
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)


class ClaimType(str, Enum):
    ROAD = "road"
    LAKE_RESTORATION = "lake_restoration"
    DESILTING = "desilting"
    CHECK_DAM = "check_dam"
    DRAIN = "drain"


class VerdictValue(str, Enum):
    VERIFIED = "Verified"
    PARTLY_VISIBLE = "Partly visible"
    NO_EVIDENCE = "No evidence of change"
    CANNOT_TELL = "Cannot tell from space"


class Geometry(Model):
    """GeoJSON geometry."""

    type: Literal["Point", "LineString", "MultiLineString", "Polygon", "MultiPolygon"]
    coordinates: list[Any]


class Source(Model):
    title: str
    url: str


class Quantity(Model):
    value: float
    unit: Literal["km", "ha", "m"]


class Claim(Model):
    id: str
    type: ClaimType
    text: str = Field(description="The claim as pasted by the user")
    place: str
    quantity: Quantity | None = None
    completion_date: dt.date | None = None
    sources: list[Source] = []


class AOI(Model):
    """Area of interest: the site geometry that gets audited."""

    id: str
    claim_id: str
    name: str
    geometry: Geometry
    bbox: tuple[float, float, float, float] = Field(description="west, south, east, north")
    origin: Literal["osm", "user"]
    width_m: float | None = None


class Scene(Model):
    """One before or after satellite composite."""

    date: dt.date
    collection: str
    cloud_cover_pct: float
    image_url: str | None = None


class Metric(Model):
    name: str
    value: float
    unit: str


class TimePoint(Model):
    date: dt.date
    value: float


class ChangeResult(Model):
    aoi_id: str
    before: Scene
    after: Scene
    changed_fraction: float
    changed_area_ha: float | None = None
    changed_length_km: float | None = None
    metrics: list[Metric] = []
    gaps: list[Geometry] = Field(default=[], description="Claimed parts that show no change")
    water_area_series: list[TimePoint] = Field(default=[], description="Water spread in ha")
    overlay_url: str | None = None


class ProfilePoint(Model):
    distance_m: float
    elevation_m: float


class TerrainResult(Model):
    aoi_id: str
    dem: str
    resolution_m: float
    elevation_min_m: float
    elevation_max_m: float
    mean_slope_deg: float
    max_gradient_pct: float | None = None
    profile: list[ProfilePoint] = []
    full_tank_level_m: float | None = None
    buildings_inside_ftl: int | None = None
    contours_url: str | None = None


class FlowResult(Model):
    aoi_id: str
    catchment_area_ha: float | None = None
    on_drainage_line: bool | None = None
    distance_to_drainage_m: float | None = None
    runs_downhill: bool | None = None
    uphill_length_m: float | None = None
    profile: list[ProfilePoint] = []
    catchment: Geometry | None = None


class GateCheck(Model):
    name: Literal["feature_width", "cloud_cover", "recency", "dem_resolution"]
    passed: bool
    detail: str
    value: float | None = None
    threshold: float | None = None


class GateResult(Model):
    passed: bool
    max_verdict: VerdictValue = Field(description="Strongest verdict the gate allows")
    checks: list[GateCheck]


class Verdict(Model):
    claim_id: str
    value: VerdictValue
    confidence: float = Field(ge=0, le=1)
    summary: str
    reasons: list[str] = []


class AuditEvent(Model):
    """One streamed tool call of the auditor agent."""

    run_id: str
    seq: int
    timestamp: dt.datetime
    tool: str
    status: Literal["started", "ok", "error"]
    args: dict[str, Any] = {}
    summary: str = ""
    duration_ms: int | None = None


class Dossier(Model):
    id: str
    generated_at: dt.datetime
    claim: Claim
    aoi: AOI
    change: ChangeResult | None = None
    terrain: TerrainResult | None = None
    flow: FlowResult | None = None
    gate: GateResult
    verdict: Verdict
    narrative: str
    rti_draft: str
    sources: list[Source] = []
    events: list[AuditEvent] = []


class CandidateClaim(Model):
    """A public-works claim extracted from a news article and validated against its source text."""

    id: str
    type: ClaimType
    text: str
    place: str
    quantity: Quantity | None = None
    raw_quantity: str | None = None
    completion_date: dt.date | None = None
    raw_date: str | None = None
    source: Source
    snippet: str = ""


class Checkability(Model):
    """Deterministic rule-based assessment of whether a candidate claim can be audited from space."""

    claim_id: str
    score: float = Field(ge=0, le=1)
    checkable: bool
    type_supported: bool
    expected_width_ok: bool
    date_ok: bool
    osm_located: bool
    osm_geometry_type: str | None = None
    expected_width_m: float | None = None
    reasons: list[str] = []


class WatchlistItem(Model):
    """One validated candidate claim paired with its checkability score and optional audit verdict."""

    candidate: CandidateClaim
    checkability: Checkability
    queued: bool = False
    claim_id: str | None = None
    dossier_id: str | None = None
    verdict: Verdict | None = None
    aoi_bbox: tuple[float, float, float, float] | None = None
    audit_error: str | None = None


class RejectedClaim(Model):
    """A candidate claim dropped by deterministic post-validation guards."""

    rule: str
    detail: str
    text: str = ""
    place: str = ""
    source_url: str = ""


class Watchlist(Model):
    """Output of one Claim Hunter regional scan."""

    id: str
    region: str
    generated_at: dt.datetime
    articles_found: int = 0
    articles_fetched: int = 0
    windows_kept: int = 0
    articles: list[Source] = []
    items: list[WatchlistItem] = []
    rejected: list[RejectedClaim] = []
    events: list[AuditEvent] = []


MODELS: tuple[type[Model], ...] = (
    Claim,
    AOI,
    ChangeResult,
    TerrainResult,
    FlowResult,
    GateResult,
    Verdict,
    AuditEvent,
    Dossier,
    CandidateClaim,
    Checkability,
    Watchlist,
)
