"""Record a case audit for demo mode: ``python -m backend.agent.record <slug>``."""

from __future__ import annotations

import sys

from . import cases
from .auditor import run_audit


def record(slug: str) -> None:
    case = cases.get(slug)
    if case is None:
        raise SystemExit(f"No case called {slug}")
    dossier = run_audit(case.claim, emit=lambda e: print(e.seq, e.tool, e.status, e.summary))
    (case.directory / cases.RECORDING).write_text(dossier.model_dump_json(indent=1) + "\n", encoding="utf-8")
    print(f"{dossier.verdict.value.value}: recorded to {case.directory / cases.RECORDING}")


if __name__ == "__main__":
    for name in sys.argv[1:]:
        record(name)
