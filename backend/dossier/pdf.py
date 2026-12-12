"""The dossier as a one-page A4 PDF (fpdf2: pure Python, installs on Windows)."""

from __future__ import annotations

from pathlib import Path

from fpdf import FPDF
from PIL import Image

from backend.contract import Dossier

MARGIN, WIDTH, BOTTOM = 10.0, 190.0, 287.0
INK, GREY = (20, 24, 32), (110, 116, 128)
VERDICT_COLOURS = {
    "Verified": (22, 128, 72), "Partly visible": (176, 112, 0),
    "No evidence of change": (184, 40, 40), "Cannot tell from space": (90, 96, 110),
}
REPLACEMENTS = str.maketrans({
    "‘": "'", "’": "'", "“": '"', "”": '"', "–": "-", "—": "-",
    "…": "...", "₹": "Rs ", "→": "->", "≤": "<=", "≥": ">=",
})


def _latin(text: str) -> str:
    """The built-in PDF fonts are Latin-1 only; other scripts show as '?'."""
    return text.translate(REPLACEMENTS).encode("latin-1", "replace").decode("latin-1")


class _Page(FPDF):
    def __init__(self):
        super().__init__(format="A4", unit="mm")
        self.set_auto_page_break(False)  # one page: text is clipped to fit, never pushed over
        self.set_margins(MARGIN, MARGIN, MARGIN)
        self.c_margin = 0
        self.add_page()

    def text_block(self, text: str, size: float = 8, style: str = "", colour=INK, lines: int = 4,
                   x: float = MARGIN, width: float = WIDTH) -> None:
        """Wrapped text of at most ``lines`` lines at the current height."""
        self.set_font("Helvetica", style, size)
        self.set_text_color(*colour)
        height = size * 0.42
        wrapped = self.multi_cell(width, height, _latin(text), dry_run=True, output="LINES")
        if len(wrapped) > lines:
            wrapped = wrapped[:lines]
            wrapped[-1] = wrapped[-1][:-3] + "..."
        for line in wrapped:
            if self.get_y() + height > BOTTOM:
                return
            self.set_x(x)
            self.cell(width, height, line, new_x="LEFT", new_y="NEXT")

    def heading(self, text: str, x: float = MARGIN, width: float = WIDTH) -> None:
        self.ln(1.8)
        self.text_block(text.upper(), 7.5, "B", GREY, 1, x, width)
        self.ln(0.6)


def _image(page: _Page, path: Path | None, x: float, y: float, side: float, height: float, label: str) -> None:
    page.set_draw_color(200, 204, 212)
    page.rect(x, y, side, height)
    if path:
        with Image.open(path) as image:
            page.image(image.convert("RGB"), x, y, side, height, keep_aspect_ratio=True)
    page.set_xy(x, y + height + 0.8)
    page.text_block(label if path else f"{label}: not available", 7, "", GREY, 1, x, side)


def _chart(page: _Page, points: list, x: float, y: float, width: float, height: float) -> None:
    page.set_draw_color(200, 204, 212)
    page.rect(x, y, width, height)
    if len(points) < 2:
        page.set_xy(x + 2, y + height / 2 - 2)
        page.text_block("No elevation profile for this audit", 7, "", GREY, 1, x + 2, width - 4)
        return
    far = max(p.distance_m for p in points) or 1
    low = min(p.elevation_m for p in points)
    span = max(max(p.elevation_m for p in points) - low, 1)
    line = [
        (x + 2 + (width - 4) * p.distance_m / far, y + height - 5 - (height - 10) * (p.elevation_m - low) / span)
        for p in points
    ]
    page.set_draw_color(30, 90, 200)
    page.set_line_width(0.4)
    page.polyline(line)
    page.set_line_width(0.2)
    page.set_font("Helvetica", "", 6.5)
    page.set_text_color(*GREY)
    page.text(x + 2, y + 3.5, f"{low + span:.0f} m")
    page.text(x + 2, y + height - 1.5, f"{low:.0f} m")
    page.text(x + width - 22, y + height - 1.5, f"{far / 1000:.1f} km along")


def _measurements(dossier: Dossier) -> list[tuple[str, str]]:
    rows = []
    claim = dossier.claim
    if claim.quantity:
        rows.append(("Claimed", f"{claim.quantity.value:g} {claim.quantity.unit}"))
    if change := dossier.change:
        if change.changed_length_km is not None:
            rows.append(("Length showing new surface", f"{change.changed_length_km:g} km"))
        if change.changed_area_ha is not None:
            rows.append(("Area showing change", f"{change.changed_area_ha:g} ha"))
        rows.append(("Share of site changed", f"{change.changed_fraction:.0%}"))
        values = {m.name: m.value for m in change.metrics}
        for name, label in (("water_area_before_ha", "Open water before"), ("water_area_after_ha", "Open water after")):
            if name in values:
                rows.append((label, f"{values[name]:g} ha"))
    if terrain := dossier.terrain:
        if terrain.max_gradient_pct is not None:
            rows.append(("Steepest gradient (ground)", f"{terrain.max_gradient_pct:g}%"))
        rows.append(("Elevation", f"{terrain.elevation_min_m:g} to {terrain.elevation_max_m:g} m"))
    if flow := dossier.flow:
        if flow.on_drainage_line is not None:
            rows.append(("On a drainage line", "yes" if flow.on_drainage_line else "not shown"))
        if flow.runs_downhill is not None:
            rows.append(("Runs downhill", "yes" if flow.runs_downhill else "not shown"))
    return rows


def render(dossier: Dossier, images: dict[str, Path] | None = None) -> bytes:
    images = images or {}
    page = _Page()
    page.text_block("GeoAudit evidence dossier", 16, "B", lines=1)
    page.text_block(
        f"{dossier.aoi.name}  |  generated {dossier.generated_at:%Y-%m-%d %H:%M} UTC  |  {dossier.id}",
        7.5, "", GREY, 1,
    )
    page.heading("Claim audited")
    page.text_block(dossier.claim.text, 8.5, lines=3)

    value = dossier.verdict.value.value
    page.ln(2)
    top = page.get_y()
    page.set_fill_color(*VERDICT_COLOURS[value])
    page.rect(MARGIN, top, WIDTH, 8, "F")
    page.set_xy(MARGIN + 2, top + 2.2)
    page.text_block(f"{value.upper()}   confidence {dossier.verdict.confidence:.0%}", 10.5, "B",
                    (255, 255, 255), 1, MARGIN + 2, WIDTH - 4)
    page.set_y(top + 9)
    page.text_block(dossier.verdict.summary, 9, "B", lines=2)

    page.ln(1.5)
    top, side, gap = page.get_y(), 62.0, 2.0
    change = dossier.change
    labels = {
        "before": f"Before {change.before.date}" if change else "Before",
        "after": f"After {change.after.date}" if change else "After",
        "overlay": "Change map",
    }
    for i, name in enumerate(("before", "after", "overlay")):
        _image(page, images.get(name), MARGIN + i * (side + gap), top, side, 62, labels[name])
    page.set_y(top + 66)

    top = page.get_y()
    page.heading("Measurements (computed by code)", width=92)
    for label, figure in _measurements(dossier)[:9]:
        y = page.get_y()
        page.text_block(label, 7.5, "", GREY, 1, MARGIN, 55)
        page.set_y(y)
        page.text_block(figure, 7.5, "B", INK, 1, MARGIN + 56, 36)
    left_end = page.get_y()
    page.set_y(top)
    page.heading("Elevation profile (30 m terrain model)", x=106, width=94)
    profile = (dossier.terrain.profile if dossier.terrain else []) or (dossier.flow.profile if dossier.flow else [])
    _chart(page, profile, 106, page.get_y(), 94, 30)
    page.set_y(max(left_end, page.get_y() + 30))

    page.heading("Honesty gate")
    for check in dossier.gate.checks[:5]:
        page.text_block(f"{'PASS' if check.passed else 'LIMIT'}  {check.detail}", 7.5,
                        "" if check.passed else "B", lines=2)
    failed = {c.detail for c in dossier.gate.checks}
    for reason in [r for r in dossier.verdict.reasons if r not in failed][:4]:
        page.text_block(f"NOTE  {reason}", 7.5, lines=2)

    page.heading("Findings")
    findings = dossier.narrative.removeprefix(dossier.verdict.summary).strip()
    room = int((BOTTOM - 34 - page.get_y()) / (7.8 * 0.42))
    page.text_block(findings.replace("\n\n", " "), 7.8, lines=max(3, room))

    page.heading("Sources")
    for i, source in enumerate(dossier.sources[:4], 1):
        page.set_font("Helvetica", "", 7)
        page.set_text_color(30, 70, 160)
        if page.get_y() + 3 <= BOTTOM:
            page.cell(WIDTH, 3, _latin(f"{i}. {source.title}")[:130], link=source.url, new_x="LMARGIN", new_y="NEXT")
    if not dossier.sources:
        page.text_block("No source notice was found for this claim.", 7, "", GREY, 1)
    page.ln(1)
    page.text_block(
        "Imagery: Copernicus Sentinel-2 via Microsoft Planetary Computer. Terrain: Copernicus DEM GLO-30. "
        "Map data (c) OpenStreetMap contributors. Satellite evidence has limits: it shows surface change, "
        "not quality, cost or intent. This is not an accusation against anyone.",
        6.5, "", GREY, 3,
    )
    return bytes(page.output())
