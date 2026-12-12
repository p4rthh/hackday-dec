"""Record a live Claim Hunter scan for demo mode: ``python -m backend.hunter.record "Hardoi"``."""

from __future__ import annotations

import shutil
import sys
from pathlib import Path

from backend.agent import config
from backend.dossier import store as dossier_store

from . import demo, pipeline, store


def record(region: str, *, limit: int = 3) -> Path:
    slug = demo.slugify_region(region)
    if not slug:
        raise SystemExit(f"Invalid region: {region!r}")
    watchlist = pipeline.run_hunt(
        region,
        limit=limit,
        emit=lambda e: print(f"{e.seq:02d} [{e.status}] {e.tool}: {e.summary}", flush=True),
    )
    out_dir = store.CASES_HUNTER_ROOT / slug
    out_dir.mkdir(parents=True, exist_ok=True)
    rec_path = out_dir / "recording.json"
    rec_path.write_text(watchlist.model_dump_json(indent=1) + "\n", encoding="utf-8")

    # Copy audited dossiers and rendered PNGs so /dossier/{id} works offline in demo mode.
    dossiers_dir = out_dir / "dossiers"
    dossiers_dir.mkdir(parents=True, exist_ok=True)
    for item in watchlist.items:
        if not item.dossier_id:
            continue
        dossier = dossier_store.load(item.dossier_id)
        if dossier is None:
            continue
        (dossiers_dir / f"{dossier.id}.json").write_text(
            dossier.model_dump_json(indent=1) + "\n", encoding="utf-8"
        )
        src_audits = config.subdir("audits") / dossier.id
        if src_audits.is_dir():
            dst_audits = out_dir / "audits" / dossier.id
            dst_audits.mkdir(parents=True, exist_ok=True)
            for png in src_audits.glob("*.png"):
                shutil.copyfile(png, dst_audits / png.name)

    print(
        f"Recorded {len(watchlist.items)} candidate(s), {len(watchlist.rejected)} rejected -> {rec_path}"
    )
    return rec_path


if __name__ == "__main__":
    region_arg = " ".join(sys.argv[1:]).strip() or "Hardoi"
    record(region_arg)
