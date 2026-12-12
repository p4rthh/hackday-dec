"""Cached cases under ``cases/<area>/<slug>/``: claim.json + result.json, and a recording."""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

from backend.contract import Claim

CASES_ROOT = Path(__file__).resolve().parents[2] / "cases"
RECORDING = "recording.json"


@dataclass(frozen=True)
class Case:
    slug: str
    directory: Path
    claim: Claim

    def result(self) -> dict | None:
        path = self.directory / "result.json"
        return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None

    def recording(self) -> dict | None:
        path = self.directory / RECORDING
        return json.loads(path.read_text(encoding="utf-8")) if path.is_file() else None


def all_cases() -> list[Case]:
    found = []
    for path in sorted(CASES_ROOT.glob("*/*/claim.json")):
        try:
            claim = Claim.model_validate_json(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
        found.append(Case(path.parent.name, path.parent, claim))
    return found


def _squash(text: str) -> str:
    return " ".join(text.split()).casefold()


def match_text(text: str) -> Case | None:
    return next((c for c in all_cases() if _squash(c.claim.text) == _squash(text)), None)


def match_claim(claim: Claim) -> Case | None:
    """The case for exactly this claim: a reused id with other contents gets no cached figures."""
    def facts(c: Claim) -> dict:
        return c.model_dump(exclude={"sources"})

    return next((c for c in all_cases() if facts(c.claim) == facts(claim)), None)


def get(key: str) -> Case | None:
    """By folder slug or claim id."""
    return next((c for c in all_cases() if key in (c.slug, c.claim.id)), None)
