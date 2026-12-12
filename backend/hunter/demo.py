"""Demo replay for recorded Claim Hunter scans under cases/hunter/<region-slug>/."""

from __future__ import annotations

import re
import shutil
import time
from pathlib import Path
from typing import Callable

from backend.agent import config
from backend.contract import AuditEvent, Dossier, Watchlist
from backend.dossier import store as dossier_store

from . import store

MIN_STEP_S, MAX_STEP_S = 0.15, 0.9


def slugify_region(region: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", region.strip().lower()).strip("-")


def list_recordings() -> list[tuple[str, Path, Watchlist]]:
    if not store.CASES_HUNTER_ROOT.is_dir():
        return []
    found: list[tuple[str, Path, Watchlist]] = []
    for path in sorted(store.CASES_HUNTER_ROOT.glob("*/recording.json")):
        try:
            watchlist = Watchlist.model_validate_json(path.read_text(encoding="utf-8"))
        except ValueError:
            continue
        found.append((path.parent.name, path.parent, watchlist))
    return found


def pick(region: str) -> tuple[Path, Watchlist]:
    """Find a recorded hunter watchlist matching ``region`` by slug or region substring."""
    recordings = list_recordings()
    if not recordings:
        raise LookupError("No recorded Claim Hunter scan is available for demo mode")

    wanted_slug = slugify_region(region)
    wanted_lower = region.strip().casefold()

    for slug, folder, watchlist in recordings:
        if wanted_slug and slug == wanted_slug:
            return folder, watchlist

    for slug, folder, watchlist in recordings:
        reg_lower = watchlist.region.casefold()
        if wanted_lower and (wanted_lower in reg_lower or reg_lower in wanted_lower):
            return folder, watchlist

    raise LookupError(f"No recorded Claim Hunter scan for '{region}'")


def _hydrate_dossiers(folder: Path, watchlist: Watchlist) -> None:
    store.save(watchlist)
    dossiers_dir = folder / "dossiers"
    if dossiers_dir.is_dir():
        for path in sorted(dossiers_dir.glob("*.json")):
            try:
                dossier = Dossier.model_validate_json(path.read_text(encoding="utf-8"))
            except ValueError:
                continue
            dossier_store.save(dossier)
            audits_src = folder / "audits" / dossier.id
            if audits_src.is_dir():
                audits_dst = config.subdir("audits") / dossier.id
                audits_dst.mkdir(parents=True, exist_ok=True)
                for png in audits_src.glob("*.png"):
                    shutil.copyfile(png, audits_dst / png.name)


def delay(event: AuditEvent) -> float:
    seconds = (event.duration_ms or 0) / 1000
    return min(MAX_STEP_S, max(MIN_STEP_S, seconds))


def replay(
    folder: Path,
    watchlist: Watchlist,
    emit: Callable[[AuditEvent], None],
    sleep=time.sleep,
) -> Watchlist:
    _hydrate_dossiers(folder, watchlist)
    for event in watchlist.events:
        sleep(delay(event))
        emit(event)
    return watchlist
