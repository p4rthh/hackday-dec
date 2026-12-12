"""Copy the cached case files the site draws from into web/.

Run from the repository root (needs Pillow):

    python web/scripts/build-data.py

Nothing here is computed or invented; every figure on the site comes from cases/.
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
DATA = ROOT / "web" / "data"
PUBLIC = ROOT / "web" / "public" / "data"
ROAD = ROOT / "cases" / "roads" / "ganga-expressway-hardoi"
WATER = ROOT / "cases" / "water"


def road() -> None:
    result = json.loads((ROAD / "result.json").read_text())
    for name in ("result.json", "recording.json", "segments.geojson", "centreline.geojson", "claim.json"):
        target = DATA / "ganga" / name.replace(".geojson", ".json")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROAD / name, target)
    PUBLIC.joinpath("ganga").mkdir(parents=True, exist_ok=True)
    for name in ("before", "after"):
        Image.open(ROAD / f"{name}.png").convert("RGB").save(
            PUBLIC / "ganga" / f"{name}.webp", quality=80, method=6
        )


def water() -> None:
    target = DATA / "water"
    target.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(WATER / "bellandur" / "result.json", target / "bellandur.json")
    shutil.copyfile(WATER / "c103-drain" / "result.json", target / "c103.json")
    shutil.copyfile(WATER / "c103-drain" / "drain.geojson", target / "c103-line.json")
    PUBLIC.joinpath("bellandur").mkdir(parents=True, exist_ok=True)
    for name in ("before", "after"):
        Image.open(WATER / "bellandur" / f"{name}.png").save(PUBLIC / "bellandur" / f"{name}.webp", quality=80, method=6)
    # the classification is drawn on black; key that out so it can lie over the image
    classes = Image.open(WATER / "bellandur" / "overlay.png").convert("RGBA")
    classes.putdata([(r, g, b, 0 if max(r, g, b) < 16 else 255) for r, g, b, _ in classes.getdata()])
    classes.save(PUBLIC / "bellandur" / "overlay.png", optimize=True)


if __name__ == "__main__":
    road()
    water()
    for path in sorted([*DATA.rglob("*.json"), *PUBLIC.rglob("*.*")]):
        print(f"{path.stat().st_size / 1024:8.0f} kB  {path.relative_to(ROOT)}")
