"""Agent API: claim intake, the audit, and the audit as a live event stream."""

from __future__ import annotations

import json
import logging
import queue
import threading
from datetime import date

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError

from backend.contract import Claim, Dossier, Geometry
from backend.dossier import store

from . import claims, config, demo
from .auditor import run_audit
from .llm import GeminiUnavailable

KEEPALIVE_S = 10
router = APIRouter(prefix="/agent", tags=["agent"])
log = logging.getLogger(__name__)


class ClaimRequest(BaseModel):
    text: str = Field(min_length=1, max_length=claims.MAX_TEXT, description="A claim, or a PDF page as text")


class AuditRequest(BaseModel):
    text: str | None = Field(None, max_length=claims.MAX_TEXT)
    claim: Claim | None = None
    case: str | None = None
    geometry: Geometry | None = None  # a polygon or line the user drew or adjusted
    before: tuple[date, date] | None = None
    after: tuple[date, date] | None = None


def _claim_from_text(text: str) -> Claim:
    try:
        claim = claims.extract_claim(text)
    except claims.NotAClaim as error:
        raise HTTPException(422, str(error)) from error
    except GeminiUnavailable as error:
        raise HTTPException(503, f"Claim reading needs Gemini. {error}") from error
    store.save_claim(claim)
    return claim


@router.post("/claim")
def post_claim(request: ClaimRequest) -> Claim:
    if config.demo():
        try:
            return demo.pick(text=request.text).claim
        except LookupError as error:
            raise HTTPException(404, str(error)) from error
    return _claim_from_text(request.text)


def _prepare(request: AuditRequest):
    """A function that runs the audit, after rejecting anything that can be rejected up front."""
    if config.demo():
        try:
            recorded = demo.pick(
                request.case or (request.claim.id if request.claim else None),
                text=request.text,
            )
        except LookupError as error:
            raise HTTPException(404, str(error)) from error

        def replay(emit):
            store.save(recorded)
            return demo.replay(recorded, emit)

        return replay

    claim = request.claim
    if claim is None and request.case:
        claim = store.case_claim(request.case)
        if claim is None:
            raise HTTPException(404, f"There is no case or claim '{request.case}'")
    if claim is None and request.text:
        claim = _claim_from_text(request.text)
    if claim is None:
        raise HTTPException(422, "Send a claim, its text, or a case id")
    windows = {}
    for name in ("before", "after"):
        window = getattr(request, name)
        if window:
            if window[0] > window[1]:
                raise HTTPException(422, f"The {name} window starts after it ends")
            windows[name] = tuple(d.isoformat() for d in window)
    return lambda emit: run_audit(claim, geometry=request.geometry, emit=emit, **windows)


@router.post("/audit")
def post_audit(request: AuditRequest) -> Dossier:
    run = _prepare(request)
    try:
        return run(lambda event: None)
    except LookupError as error:
        raise HTTPException(422, str(error)) from error


def _sse(event: str, data: str) -> str:
    return f"event: {event}\ndata: {data}\n\n"


def _stream(run):
    """Run the audit on a thread and yield each event as it is emitted."""
    items: queue.Queue = queue.Queue()

    def work():
        try:
            dossier = run(lambda e: items.put(_sse("audit", e.model_dump_json())))
            items.put(_sse("dossier", dossier.model_dump_json()))
        except LookupError as error:
            items.put(_sse("failed", _message(str(error))))
        except Exception:
            log.exception("Audit failed")
            items.put(_sse("failed", _message("The audit failed unexpectedly")))
        items.put(None)

    threading.Thread(target=work, daemon=True).start()
    while True:
        try:
            item = items.get(timeout=KEEPALIVE_S)
        except queue.Empty:
            yield ": keep-alive\n\n"
            continue
        if item is None:
            return
        yield item


def _message(text: str) -> str:
    return json.dumps({"message": text})


@router.get("/audit/stream")
def get_audit_stream(
    case: str | None = None,
    text: str | None = Query(None, max_length=claims.MAX_TEXT),
    claim_id: str | None = None,
) -> StreamingResponse:
    """Server-sent events: ``audit`` (AuditEvent), then ``dossier`` (Dossier) or ``failed``."""
    try:
        request = AuditRequest(text=text, case=claim_id or case)
    except ValidationError as error:
        raise HTTPException(422, "Invalid request") from error
    return StreamingResponse(
        _stream(_prepare(request)), media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
