"""Claims and dossiers on disk, and the image files their URLs point at."""

from __future__ import annotations

import re
from pathlib import Path

from backend.agent import cases, config
from backend.contract import Claim, Dossier

_ID = re.compile(r"[A-Za-z0-9_-]+")
_FILE_URL = re.compile(r"/(?:roads|water)/files/(cases|audits)/([A-Za-z0-9_-]+)/([A-Za-z0-9_-]+\.png)$")


def _path(kind: str, key: str) -> Path | None:
    return config.subdir(kind) / f"{key}.json" if _ID.fullmatch(key) else None


def save(dossier: Dossier) -> None:
    path = _path("dossiers", dossier.id)
    if path is not None:
        path.write_text(dossier.model_dump_json(), encoding="utf-8")


def load(key: str) -> Dossier | None:
    path = _path("dossiers", key)
    if path and path.is_file():
        return Dossier.model_validate_json(path.read_text(encoding="utf-8"))
    for case in cases.all_cases():
        recording = case.recording()
        if recording and recording["id"] == key:
            return Dossier.model_validate(recording)
    return None


def save_claim(claim: Claim) -> None:
    if cases.get(claim.id) is not None:
        return
    path = _path("claims", claim.id)
    if path is not None:
        path.write_text(claim.model_dump_json(), encoding="utf-8")


def case_claim(key: str) -> Claim | None:
    """A claim by case slug, case claim id, or the id of a claim read earlier."""
    case = cases.get(key)
    if case:
        return case.claim
    path = _path("claims", key)
    if path and path.is_file():
        return Claim.model_validate_json(path.read_text(encoding="utf-8"))
    return None


def images(dossier: Dossier) -> dict[str, Path]:
    """Local before / after / overlay PNGs of a dossier, those that exist."""
    change = dossier.change
    urls = {
        "before": change and change.before.image_url,
        "after": change and change.after.image_url,
        "overlay": change and change.overlay_url,
    }
    found = {}
    for name, url in urls.items():
        path = None
        if url and (match := _FILE_URL.search(url)):
            kind, slug, filename = match.groups()
            area = "water" if url.startswith("/water/") else "roads"
            root = cases.CASES_ROOT / area if kind == "cases" else config.subdir("water-audits" if area == "water" else "audits")
            path = root / slug / filename
        if path is None or not path.is_file():
            path = config.subdir("audits") / dossier.id / f"{name}.png"
        if path.is_file():
            found[name] = path
    return found
