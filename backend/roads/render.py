"""PNG tiles for the UI and the auditor agent."""

from __future__ import annotations

from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFont
from shapely.geometry import LineString
from shapely.ops import substring

from ..core.stac import project_aoi
from ..core.types import Composite
from .corridor import CHANGED, NO_DATA, INCONCLUSIVE, UNCHANGED, CorridorChange

COLOURS = {CHANGED: (0, 230, 118), UNCHANGED: (255, 61, 61), INCONCLUSIVE: (255, 193, 7), NO_DATA: (180, 180, 180)}
LABELS = {CHANGED: "new surface", UNCHANGED: "still vegetated (no new surface)", INCONCLUSIVE: "inconclusive", NO_DATA: "no clear view"}
STRETCH = 0.25  # reflectance mapped to white; fixed so before and after are comparable


def _scale_for(shape, long_side: int = 1600) -> int:
    return max(1, min(8, long_side // max(shape)))


def true_colour(composite: Composite, scale: int | None = None) -> Image.Image:
    rgb = np.stack([composite.bands[b] for b in ("B04", "B03", "B02")], axis=-1)
    missing = ~np.isfinite(rgb).all(axis=-1)
    rgb = np.clip(np.nan_to_num(rgb) / STRETCH, 0, 1) ** (1 / 1.3)
    rgb[missing] = 0.5
    image = Image.fromarray((rgb * 255).astype("uint8"), "RGB")
    scale = scale or _scale_for(composite.grid.shape)
    return image.resize((image.width * scale, image.height * scale), Image.NEAREST)


def change_overlay(after: Composite, centreline: LineString, change: CorridorChange) -> Image.Image:
    """The "after" image with each corridor segment outlined in its status colour."""
    scale = _scale_for(after.grid.shape)
    base = true_colour(after, scale).convert("RGBA")
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(layer)
    line_utm = project_aoi(centreline, after.grid.crs)
    inverse = ~after.grid.affine

    def pixels(coords):
        return [tuple(v * scale for v in inverse * (x, y)) for x, y in coords]

    for seg in change.segments:
        polygon = substring(line_utm, seg.from_m, seg.to_m).buffer(
            change.corridor_half_width_m, cap_style="flat"
        )
        ring = pixels(polygon.exterior.coords)
        draw.polygon(ring, fill=COLOURS[seg.status] + (50,))
        draw.line(ring + ring[:1], fill=COLOURS[seg.status] + (255,), width=max(2, scale // 2))

    font = ImageFont.load_default(size=max(14, scale * 4))
    for km in range(int(line_utm.length // 1000) + 1):
        point = line_utm.interpolate(km * 1000)
        (x, y), = pixels([(point.x, point.y)])
        draw.ellipse([x - 4, y - 4, x + 4, y + 4], fill=(255, 255, 255, 255))
        draw.text((x + 8, y - 8), f"km {km}", font=font, fill=(255, 255, 255, 255),
                  stroke_width=2, stroke_fill=(0, 0, 0, 255))

    y = 10
    for status, label in LABELS.items():
        draw.rectangle([10, y, 30, y + 16], fill=COLOURS[status] + (255,))
        draw.text((38, y - 1), label, font=font, fill=(255, 255, 255, 255),
                  stroke_width=2, stroke_fill=(0, 0, 0, 255))
        y += max(22, scale * 5)
    return Image.alpha_composite(base, layer).convert("RGB")


def write_pngs(directory: Path, before: Composite, after: Composite,
               centreline: LineString, change: CorridorChange) -> dict[str, str]:
    directory.mkdir(parents=True, exist_ok=True)
    files = {"before": "before.png", "after": "after.png", "overlay": "overlay.png"}
    true_colour(before).save(directory / files["before"], optimize=True)
    true_colour(after).save(directory / files["after"], optimize=True)
    change_overlay(after, centreline, change).save(directory / files["overlay"], optimize=True)
    return files
