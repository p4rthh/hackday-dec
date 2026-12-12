"""Agent API: claim intake, the audit, and the audit as a live event stream."""

from __future__ import annotations

import concurrent.futures
import logging
import threading
from datetime import date

from fastapi import APIRouter, HTTPException, Query, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field, ValidationError

from backend.contract import AuditEvent, Claim, Dossier, Geometry
from backend.core import quota
from backend.core.quota import redact_secrets
from backend.core.stream import replay_events, stream_sse
from backend.dossier import store

from . import cases, claims, config, demo, geometry
from .auditor import run_audit
from .llm import GeminiUnavailable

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
        raise HTTPException(422, redact_secrets(str(error))) from error
    except GeminiUnavailable as error:
        raise HTTPException(503, redact_secrets(f"Claim reading needs Gemini. {error}")) from error
    store.save_claim(claim)
    return claim


@router.post("/claim")
def post_claim(request: ClaimRequest, http_request: Request) -> Claim:
    if config.demo():
        try:
            return demo.pick(text=request.text).claim
        except LookupError as error:
            raise HTTPException(404, str(error)) from error
    if config.live_requested():
        matched = cases.match_text(request.text)
        if matched:
            return matched.claim
        lease, reason = quota.quota.acquire("claim", quota.client_ip(http_request))
        if lease is None:
            status = 503 if reason == "missing_key" else 429
            raise HTTPException(status, "Live claim extraction quota reached")
        try:
            return _claim_from_text(request.text)
        except HTTPException:
            raise
        except Exception as error:
            log.error("Claim intake failed: %s", redact_secrets(str(error)))
            raise HTTPException(503, "Claim reading is temporarily unavailable") from error
        finally:
            lease.release()
    return _claim_from_text(request.text)


def _validate_request(request: AuditRequest) -> dict[str, tuple[str, str]]:
    if request.claim is not None:
        if len(request.claim.text) > claims.MAX_TEXT:
            raise HTTPException(422, f"Claim text must be at most {claims.MAX_TEXT} characters")
        if len(request.claim.place) > 120:
            raise HTTPException(422, "Claim place must be at most 120 characters")
        request.claim = request.claim.model_copy(update={"sources": []})
    if request.geometry is not None:
        try:
            geometry.validate_geometry(request.geometry)
        except LookupError as error:
            raise HTTPException(422, str(error)) from error
    windows: dict[str, tuple[str, str]] = {}
    for name in ("before", "after"):
        window = getattr(request, name)
        if window:
            if window[0] > window[1]:
                raise HTTPException(422, f"The {name} window starts after it ends")
            windows[name] = tuple(d.isoformat() for d in window)
    return windows


def _find_known_recording(request: AuditRequest) -> Dossier | None:
    key = request.case or (request.claim.id if request.claim else None)
    try:
        return demo.pick(key, text=request.text)
    except LookupError:
        return None


class LiveUnavailable(LookupError):
    """Raised when live execution is unavailable or capped and no recorded run matches."""


def _replay_fallback(
    emit,
    known: Dossier | None,
    *,
    announce_quota: bool,
    start_seq: int = 1,
) -> Dossier:
    if known is None:
        raise LiveUnavailable("Live audit is unavailable right now and no recorded audit exists for this claim.")
    store.save(known)
    replay_events(
        known.events,
        emit,
        run_id=known.id,
        delay_fn=demo.delay,
        sleep_fn=demo.time.sleep,
        announce_quota=announce_quota,
        start_seq=start_seq,
    )
    return known


def _prepare(request: AuditRequest, client_ip: str = "unknown"):
    """Return a runner after validating inputs and checking demo/live mode."""
    windows = _validate_request(request)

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

    if config.live_requested():
        claim_from_case: Claim | None = None
        if request.claim is None and request.case:
            claim_from_case = store.case_claim(request.case)
            if claim_from_case is None:
                raise HTTPException(404, f"There is no case or claim '{request.case}'")
        elif request.claim is None and not request.text:
            raise HTTPException(422, "Send a claim, its text, or a case id")

        known = _find_known_recording(request)
        lease, _ = quota.quota.acquire("audit", client_ip)
        if lease is None:
            return lambda emit: _replay_fallback(emit, known, announce_quota=(known is None))

        def live_run(emit):
            seq_lock = threading.Lock()
            emitted = 0

            def tracked_emit(event: AuditEvent) -> None:
                nonlocal emitted
                with seq_lock:
                    emitted += 1
                emit(event)

            try:
                claim = request.claim or claim_from_case
                if claim is None and request.text:
                    matched = cases.match_text(request.text)
                    claim = matched.claim if matched else claims.extract_claim(request.text)
                    if matched is None:
                        store.save_claim(claim)
                return run_audit(
                    claim,
                    geometry=request.geometry,
                    emit=tracked_emit,
                    raise_on_initial_gemini_error=True,
                    **windows,
                )
            except GeminiUnavailable:
                return _replay_fallback(
                    tracked_emit,
                    known,
                    announce_quota=(known is None),
                    start_seq=emitted + 1,
                )
            except claims.NotAClaim as error:
                raise LookupError(redact_secrets(str(error))) from error
            except LookupError:
                raise
            except Exception as error:
                log.error("Live audit failed: %s", redact_secrets(str(error)))
                if known is not None:
                    return _replay_fallback(
                        tracked_emit,
                        known,
                        announce_quota=False,
                        start_seq=emitted + 1,
                    )
                raise LiveUnavailable("Live audit is unavailable right now and no recorded audit exists for this claim.") from error
            finally:
                lease.release()

        live_run._live_known = known  # type: ignore[attr-defined]
        return live_run

    claim = request.claim
    if claim is None and request.case:
        claim = store.case_claim(request.case)
        if claim is None:
            raise HTTPException(404, f"There is no case or claim '{request.case}'")
    if claim is None and request.text:
        claim = _claim_from_text(request.text)
    if claim is None:
        raise HTTPException(422, "Send a claim, its text, or a case id")
    return lambda emit: run_audit(claim, geometry=request.geometry, emit=emit, **windows)


@router.post("/audit")
def post_audit(request: AuditRequest, http_request: Request) -> Dossier:
    run = _prepare(request, quota.client_ip(http_request))
    if config.live_requested():
        known = getattr(run, "_live_known", _find_known_recording(request))
        executor = concurrent.futures.ThreadPoolExecutor(max_workers=1)
        future = executor.submit(run, lambda event: None)
        try:
            return future.result(timeout=quota.run_timeout_s())
        except LiveUnavailable as error:
            raise HTTPException(503, redact_secrets(str(error))) from error
        except LookupError as error:
            raise HTTPException(422, redact_secrets(str(error))) from error
        except (concurrent.futures.TimeoutError, Exception) as error:
            log.error("Live audit fallback: %s", redact_secrets(str(error) or type(error).__name__))
            try:
                return _replay_fallback(lambda event: None, known, announce_quota=(known is None))
            except LookupError as fallback_error:
                raise HTTPException(503, "Live quota reached and no recorded run is available") from fallback_error
        finally:
            executor.shutdown(wait=False)
    try:
        return run(lambda event: None)
    except LookupError as error:
        raise HTTPException(422, redact_secrets(str(error))) from error


@router.get("/audit/stream")
def get_audit_stream(
    http_request: Request,
    case: str | None = None,
    text: str | None = Query(None, max_length=claims.MAX_TEXT),
    claim_id: str | None = None,
) -> StreamingResponse:
    """Server-sent events: ``audit`` (AuditEvent), then ``dossier`` (Dossier) or ``failed``."""
    try:
        request = AuditRequest(text=text, case=claim_id or case)
    except ValidationError as error:
        raise HTTPException(422, "Invalid request") from error
    runner = _prepare(request, quota.client_ip(http_request))
    live_mode = config.live_requested()
    known = getattr(runner, "_live_known", None)
    return StreamingResponse(
        stream_sse(
            runner,
            result_event="dossier",
            user_errors=(LookupError,),
            unexpected_message="The audit failed unexpectedly",
            log=log,
            redact_fn=redact_secrets,
            timeout_s=quota.run_timeout_s() if live_mode else None,
            on_timeout=(
                (lambda emit, seq: _replay_fallback(emit, known, announce_quota=(known is None), start_seq=seq))
                if live_mode and known is not None
                else None
            ),
            timeout_message="The audit timed out",
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )
