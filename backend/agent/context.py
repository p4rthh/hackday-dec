"""State of one audit run: what the tools have produced so far."""

from __future__ import annotations

import datetime as dt
import hashlib
import json
import shutil
from pathlib import Path

from backend.contract import (
    AOI, ChangeResult, Claim, FlowResult, GateResult, Geometry, TerrainResult, VerdictValue,
)

from . import config
from .cases import Case
from .llm import Gemini

WINDOW_DAYS = 60
FIRST_S2_YEAR = 2017
_CAP_ORDER = [VerdictValue.CANNOT_TELL, VerdictValue.PARTLY_VISIBLE, VerdictValue.VERIFIED]


def _shift(day: dt.date, years: int) -> dt.date:
    return day.replace(year=day.year - years, day=min(day.day, 28))


def default_windows(completed: dt.date | None, today: dt.date) -> tuple[tuple[str, str], tuple[str, str]]:
    """Before and after date windows in the same season, so crops do not look like construction.

    Prefers the latest cloud-free, green-crop season (15 Jan to 10 Mar) that starts at least
    60 days after the claimed completion; otherwise the most recent 60 days.
    """
    after = (today - dt.timedelta(days=WINDOW_DAYS), today)
    if completed:
        for year in (today.year, today.year - 1):
            season = (dt.date(year, 1, 15), dt.date(year, 3, 10))
            if season[0] >= completed + dt.timedelta(days=60) and season[1] <= today:
                after = season
                break
    base = completed.year - 4 if completed else after[1].year - 4
    years = after[1].year - max(FIRST_S2_YEAR, min(base, after[1].year - 1))
    before = (_shift(after[0], years), _shift(after[1], years))
    return tuple(d.isoformat() for d in before), tuple(d.isoformat() for d in after)


class AuditContext:
    def __init__(
        self,
        claim: Claim,
        llm: Gemini,
        *,
        case: Case | None = None,
        geometry: Geometry | None = None,
        before: tuple[str, str] | None = None,
        after: tuple[str, str] | None = None,
        today: dt.date | None = None,
    ):
        self.claim, self.llm, self.geometry = claim, llm, geometry
        # A cached case only stands in when the caller did not ask for something else.
        self.case = case if case and case.result() and not (geometry or before or after) else None
        default_before, default_after = default_windows(claim.completion_date, today or dt.date.today())
        self.before_window, self.after_window = before or default_before, after or default_after
        exclude = {"sources"} if self.case is not None else set()
        key = [claim.model_dump(mode="json", exclude=exclude), geometry and geometry.model_dump(),
               self.before_window, self.after_window]
        self.id = "audit-" + hashlib.sha1(json.dumps(key, sort_keys=True).encode()).hexdigest()[:12]
        self.sources = list(claim.sources)
        self.aoi: AOI | None = None
        self.change: ChangeResult | None = None
        self.change_tool: str | None = None
        self.terrain: TerrainResult | None = None
        self.flow: FlowResult | None = None
        self.gate: GateResult | None = None
        self.images: dict[str, Path] = {}
        self.notes: list[str] = []
        self.observed: list[dict] = []  # data of real tool results, the source of allowed numbers
        self.done: set[str] = set()
        self.stubbed: set[str] = set()

    @property
    def out_dir(self) -> Path:
        return config.subdir("audits") / self.id

    @property
    def url_prefix(self) -> str:
        return f"/roads/files/audits/{self.id}"  # the roads router serves every audit's PNGs

    def use_case_images(self) -> None:
        for name in ("before", "after", "overlay"):
            path = self.case.directory / f"{name}.png"
            if path.is_file():
                self.images[name] = path

    def merge_gate(self, gate: GateResult, *, replace_passed: bool = False) -> None:
        if self.gate is None:
            self.gate = gate
            return
        checks = {c.name: c for c in self.gate.checks}
        for check in gate.checks:
            if check.name not in checks or not check.passed or (replace_passed and checks[check.name].passed):
                checks[check.name] = check
        self.gate = GateResult(
            passed=self.gate.passed and gate.passed,
            max_verdict=min(self.gate.max_verdict, gate.max_verdict, key=_CAP_ORDER.index),
            checks=list(checks.values()),
        )

    def absorb(self, result: dict, *, source: str = "") -> None:
        """Take the contract objects and image files out of a plug-in tool's result."""
        for key, model in (("change", ChangeResult), ("terrain", TerrainResult), ("flow", FlowResult)):
            if result.get(key) is not None:
                setattr(self, key, model.model_validate(result[key]))
                if key == "change":
                    self.change_tool = source or "plugin"
        if result.get("gate") is not None:
            self.merge_gate(
                GateResult.model_validate(result["gate"]),
                replace_passed=(source == "lake_audit"),
            )
        for name, path in (result.get("images") or {}).items():
            source_path = Path(path)
            if name in ("before", "after", "overlay") and source_path.is_file():
                self.out_dir.mkdir(parents=True, exist_ok=True)
                target = self.out_dir / f"{name}.png"
                if source_path.resolve() != target.resolve():
                    shutil.copyfile(source_path, target)
                self.images[name] = target
