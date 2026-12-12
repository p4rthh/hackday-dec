"""Claim Hunter API: SSE scan stream, recorded demo cases, and stored Watchlists."""

from __future__ import annotations

import json
import logging
import os
import queue
import threading

from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from backend.agent import config
from backend.contract import Watchlist

from . import demo, store
from .pipeline import OverrideArticle, run_hunt

KEEPALIVE_S = 10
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


def _sse(event: str, data: str) -> str:
    return f"event: {event}\ndata: {data}\n\n"


def _prepare(request: ScanRequest):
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
    return lambda emit: run_hunt(
        request.region,
        limit=request.limit,
        articles_override=overrides,
        emit=emit,
    )


def _stream(runner):
    items: queue.Queue = queue.Queue()

    def work():
        try:
            watchlist = runner(lambda e: items.put(_sse("audit", e.model_dump_json())))
            items.put(_sse("watchlist", watchlist.model_dump_json()))
        except ValueError as error:
            items.put(_sse("failed", json.dumps({"message": str(error)})))
        except PermissionError as error:
            items.put(_sse("failed", json.dumps({"message": str(error)})))
        except Exception:
            log.exception("Claim Hunter scan failed")
            items.put(_sse("failed", json.dumps({"message": "The Claim Hunter scan failed unexpectedly"})))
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


@router.post("/scan")
def post_scan(request: ScanRequest) -> StreamingResponse:
    """Stream AuditEvents followed by the final Watchlist over SSE."""
    runner = _prepare(request)
    return StreamingResponse(
        _stream(runner),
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
