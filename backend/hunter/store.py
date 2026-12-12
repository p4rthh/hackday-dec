"""Watchlist persistence and lookup under cache/watchlists and cases/hunter."""

from __future__ import annotations

import re
from pathlib import Path

from backend.agent import config
from backend.contract import Watchlist

CASES_HUNTER_ROOT = Path(__file__).resolve().parents[2] / "cases" / "hunter"
_ID_RE = re.compile(r"[A-Za-z0-9_-]+")


def _path(watchlist_id: str) -> Path | None:
    return config.subdir("watchlists") / f"{watchlist_id}.json" if _ID_RE.fullmatch(watchlist_id) else None


def save(watchlist: Watchlist) -> None:
    path = _path(watchlist.id)
    if path is None:
        raise ValueError(f"Invalid watchlist id: {watchlist.id!r}")
    path.write_text(watchlist.model_dump_json(), encoding="utf-8")


def load(watchlist_id: str) -> Watchlist | None:
    path = _path(watchlist_id)
    if path and path.is_file():
        return Watchlist.model_validate_json(path.read_text(encoding="utf-8"))
    if _ID_RE.fullmatch(watchlist_id) and CASES_HUNTER_ROOT.is_dir():
        for rec in sorted(CASES_HUNTER_ROOT.glob("*/recording.json")):
            try:
                loaded = Watchlist.model_validate_json(rec.read_text(encoding="utf-8"))
            except ValueError:
                continue
            if loaded.id == watchlist_id:
                return loaded
    return None
