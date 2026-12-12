"""Demo mode: replay a recorded audit from ``cases/`` with its own timing. No network, no Gemini."""

from __future__ import annotations

import time

from backend.contract import AuditEvent, ClaimType, Dossier

from . import cases

MIN_STEP_S, MAX_STEP_S = 0.6, 3.0


def pick(key: str | None = None, claim_type: ClaimType | None = None, text: str | None = None) -> Dossier:
    recorded = [c for c in cases.all_cases() if c.recording()]
    if not recorded:
        raise LookupError("No recorded case is available for demo mode")
    case = None
    if key:
        case = next((c for c in recorded if key in (c.slug, c.claim.id)), None)
        if case is None:
            raise LookupError(f"There is no recorded case '{key}'")
    elif text and (found := cases.match_text(text)):
        case = found if found.recording() else None
    if case is None and not text:
        case = next((c for c in recorded if claim_type in (None, c.claim.type)), None)
    if case is None:
        raise LookupError("Demo mode only audits the recorded cases")
    return Dossier.model_validate(case.recording())


def delay(event: AuditEvent) -> float:
    """Realistic pacing: the recorded duration, kept watchable."""
    seconds = (event.duration_ms or 0) / 1000
    return min(MAX_STEP_S, max(MIN_STEP_S, seconds))


def replay(dossier: Dossier, emit, sleep=time.sleep) -> Dossier:
    for event in dossier.events:
        sleep(delay(event))
        emit(event)
    return dossier
