"""Shared SSE streaming and paced fallback-replay helpers."""

from __future__ import annotations

import datetime as dt
import json
import logging
import queue
import threading
import time
from typing import Callable

from backend.contract import AuditEvent

KEEPALIVE_S = 10
QUOTA_FALLBACK_SUMMARY = "live quota reached, showing recorded run"


def sse_event(event: str, data: str) -> str:
    return f"event: {event}\ndata: {data}\n\n"


def replay_events(
    events: list[AuditEvent],
    emit: Callable[[AuditEvent], None],
    *,
    run_id: str,
    delay_fn: Callable[[AuditEvent], float],
    sleep_fn: Callable[[float], None],
    announce_quota: bool,
    start_seq: int = 1,
) -> None:
    """Emit an optional quota-fallback AuditEvent followed by paced recorded events."""
    seq = start_seq
    if announce_quota:
        emit(
            AuditEvent(
                run_id=run_id,
                seq=seq,
                timestamp=dt.datetime.now(dt.timezone.utc),
                tool="gemini",
                status="error",
                summary=QUOTA_FALLBACK_SUMMARY,
            )
        )
        seq += 1
    for event in events:
        sleep_fn(delay_fn(event))
        emit(event if seq == event.seq and not announce_quota else event.model_copy(update={"seq": seq}))
        seq += 1


def stream_sse(
    runner: Callable[[Callable[[AuditEvent], None]], object],
    *,
    result_event: str,
    user_errors: tuple[type[Exception], ...],
    unexpected_message: str,
    log: logging.Logger,
    redact_fn: Callable[[str], str],
    timeout_s: float | None = None,
    on_timeout: Callable[[Callable[[AuditEvent], None], int], object] | None = None,
    timeout_message: str = "The request timed out",
    cancel: threading.Event | None = None,
):
    """Run ``runner`` on a worker thread and stream AuditEvents + result over SSE."""
    items: queue.Queue[str | None] = queue.Queue()
    timed_out = cancel if cancel is not None else threading.Event()
    seq_lock = threading.Lock()
    last_seq = 0

    def emit(event: AuditEvent) -> None:
        nonlocal last_seq
        if timed_out.is_set():
            return
        with seq_lock:
            last_seq = max(last_seq, event.seq)
        items.put(sse_event("audit", event.model_dump_json()))

    def work() -> None:
        try:
            result = runner(emit)
            if not timed_out.is_set():
                items.put(sse_event(result_event, result.model_dump_json()))  # type: ignore[attr-defined]
        except user_errors as error:
            if not timed_out.is_set():
                items.put(sse_event("failed", json.dumps({"message": redact_fn(str(error))})))
        except Exception as error:
            if not timed_out.is_set():
                log.error("%s: %s", unexpected_message, redact_fn(str(error)))
                items.put(sse_event("failed", json.dumps({"message": unexpected_message})))
        items.put(None)

    threading.Thread(target=work, daemon=True).start()
    deadline = time.monotonic() + timeout_s if timeout_s else None
    try:
        while True:
            wait_s = KEEPALIVE_S
            if deadline is not None:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    timed_out.set()
                    if on_timeout is not None:
                        fallback_items: queue.Queue[str | None] = queue.Queue()

                        def fallback_emit(event: AuditEvent) -> None:
                            fallback_items.put(sse_event("audit", event.model_dump_json()))

                        def run_fallback() -> None:
                            try:
                                result = on_timeout(fallback_emit, last_seq + 1)
                                fallback_items.put(sse_event(result_event, result.model_dump_json()))  # type: ignore[attr-defined]
                            except LookupError:
                                fallback_items.put(sse_event("failed", json.dumps({"message": timeout_message})))
                            except Exception as error:
                                log.error("%s fallback failed: %s", unexpected_message, redact_fn(str(error)))
                                fallback_items.put(sse_event("failed", json.dumps({"message": timeout_message})))
                            fallback_items.put(None)

                        threading.Thread(target=run_fallback, daemon=True).start()
                        while True:
                            try:
                                fb_item = fallback_items.get(timeout=KEEPALIVE_S)
                            except queue.Empty:
                                yield ": keep-alive\n\n"
                                continue
                            if fb_item is None:
                                return
                            yield fb_item
                    yield sse_event("failed", json.dumps({"message": timeout_message}))
                    return
                wait_s = min(KEEPALIVE_S, max(0.01, remaining))
            try:
                item = items.get(timeout=wait_s)
            except queue.Empty:
                if deadline is not None and time.monotonic() >= deadline:
                    continue
                yield ": keep-alive\n\n"
                continue
            if item is None:
                return
            yield item
    finally:
        timed_out.set()
