"""Claim Hunter API: SSE scan stream, recorded demo cases, and stored Watchlists."""

from __future__ import annotations

import logging
import os
import threading
from pathlib import Path

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from backend.agent import config
from backend.agent.llm import GeminiUnavailable
from backend.contract import AuditEvent, Watchlist
from backend.core import quota
from backend.core.quota import redact_secrets
from backend.core.stream import replay_events, stream_sse

from . import demo, store
from .pipeline import OverrideArticle, run_hunt

router = APIRouter(prefix="/hunter", tags=["hunter"])
log = logging.getLogger(__name__)


class ArticleOverrideInput(BaseModel):
    url: str = Field(min_length=1, max_length=2000)
    title: str = Field(default="", max_length=300)
    text: str = Field(min_length=1, max_length=200_000)


class ScanRequest(BaseModel):
    region: str = Field(min_length=1, max_length=120)
    limit: int = Field(default=3, ge=1, le=5)
    articles_override: list[ArticleOverrideInput] | None = None


def _find_known_recording(region: str) -> tuple[Path, Watchlist] | None:
    try:
        return demo.pick(region)
    except LookupError:
        return None


def _replay_fallback(
    emit,
    known: tuple[Path, Watchlist] | None,
    *,
    announce_quota: bool,
    start_seq: int = 1,
) -> Watchlist:
    if known is None:
        raise LookupError("Live Claim Hunter scan is unavailable right now and no recorded scan exists for this region.")
    folder, watchlist = known
    demo._hydrate_dossiers(folder, watchlist)
    replay_events(
        watchlist.events,
        emit,
        run_id=watchlist.id,
        delay_fn=demo.delay,
        sleep_fn=demo.time.sleep,
        announce_quota=announce_quota,
        start_seq=start_seq,
    )
    return watchlist


def _prepare(request: ScanRequest, client_ip: str = "unknown", cancel: threading.Event | None = None):
    if request.articles_override is not None and os.environ.get("GEOAUDIT_TEST") != "1":
        raise HTTPException(403, "articles_override is only allowed when GEOAUDIT_TEST=1")

    if config.demo() and request.articles_override is None:
        try:
            folder, recorded = demo.pick(request.region)
        except LookupError as error:
            raise HTTPException(404, str(error)) from error
        return lambda emit: demo.replay(folder, recorded, emit)

    overrides = (
        [OverrideArticle(url=a.url, title=a.title, text=a.text) for a in request.articles_override]
        if request.articles_override is not None
        else None
    )

    if config.live_requested():
        known = _find_known_recording(request.region) if overrides is None else None
        lease, _ = quota.quota.acquire("hunter", client_ip)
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
                return run_hunt(
                    request.region,
                    limit=request.limit,
                    articles_override=overrides,
                    emit=tracked_emit,
                    raise_on_gemini_error=True,
                    cancel=cancel,
                )
            except GeminiUnavailable:
                return _replay_fallback(
                    tracked_emit,
                    known,
                    announce_quota=(known is None),
                    start_seq=emitted + 1,
                )
            except (ValueError, PermissionError, TimeoutError):
                raise
            except Exception as error:
                log.error("Live Claim Hunter failed: %s", redact_secrets(str(error)))
                if known is not None:
                    return _replay_fallback(
                        tracked_emit,
                        known,
                        announce_quota=False,
                        start_seq=emitted + 1,
                    )
                raise LookupError(
                    "Live Claim Hunter scan is unavailable right now and no recorded scan exists for this region."
                ) from error
            finally:
                lease.release()

        live_run._live_known = known  # type: ignore[attr-defined]
        return live_run

    return lambda emit: run_hunt(
        request.region,
        limit=request.limit,
        articles_override=overrides,
        emit=emit,
        cancel=cancel,
    )


@router.post("/scan")
def post_scan(request: ScanRequest, http_request: Request) -> StreamingResponse:
    """Stream AuditEvents followed by the final Watchlist over SSE."""
    cancel = threading.Event()
    runner = _prepare(request, quota.client_ip(http_request), cancel=cancel)
    live_mode = config.live_requested()
    known = getattr(runner, "_live_known", None)
    return StreamingResponse(
        stream_sse(
            runner,
            result_event="watchlist",
            user_errors=(ValueError, PermissionError, LookupError),
            unexpected_message="The Claim Hunter scan failed unexpectedly",
            log=log,
            redact_fn=redact_secrets,
            timeout_s=quota.hunt_deadline_s() if live_mode else None,
            on_timeout=(
                (lambda emit, seq: _replay_fallback(emit, known, announce_quota=(known is None), start_seq=seq))
                if live_mode and known is not None
                else None
            ),
            timeout_message="The Claim Hunter scan timed out",
            cancel=cancel,
        ),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
    )


@router.get("/watchlist/{watchlist_id}")
def get_watchlist(watchlist_id: str) -> Watchlist:
    watchlist = store.load(watchlist_id)
    if watchlist is None:
        raise HTTPException(404, "Watchlist not found")
    return watchlist


@router.get("/cases")
def get_cases() -> list[dict]:
    """List recorded demo scans available under cases/hunter/."""
    return [
        {
            "slug": slug,
            "id": watchlist.id,
            "region": watchlist.region,
            "articles_found": watchlist.articles_found,
            "items_count": len(watchlist.items),
            "rejected_count": len(watchlist.rejected),
        }
        for slug, _, watchlist in demo.list_recordings()
    ]
