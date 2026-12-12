"""Generate prebuilt static dossier PDFs and RTI drafts for cached cases.

Run from the repository root:

    python scripts/gen_static_dossiers.py

Outputs web/public/cases/<slug>/dossier.pdf and web/public/cases/<slug>/rti.txt
for every cached case that has a recording.json.
"""

from __future__ import annotations

from pathlib import Path

from backend.agent import cases
from backend.contract import Dossier
from backend.dossier import pdf, store

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "web" / "public" / "cases"


def _case_images(case: cases.Case, dossier: Dossier) -> dict[str, Path]:
    found = store.images(dossier)
    for name in ("before", "after", "overlay"):
        if name not in found:
            candidate = case.directory / f"{name}.png"
            if candidate.is_file():
                found[name] = candidate
    return found


def main() -> None:
    for case in cases.all_cases():
        recording = case.recording()
        if not recording:
            continue
        dossier = Dossier.model_validate(recording)
        target = OUT / case.slug
        target.mkdir(parents=True, exist_ok=True)
        pdf_bytes = pdf.render(dossier, _case_images(case, dossier))
        (target / "dossier.pdf").write_bytes(pdf_bytes)
        (target / "rti.txt").write_text(dossier.rti_draft, encoding="utf-8")
        print(f"{case.slug}: wrote dossier.pdf ({len(pdf_bytes)} bytes) and rti.txt ({len(dossier.rti_draft)} chars)")


if __name__ == "__main__":
    main()
