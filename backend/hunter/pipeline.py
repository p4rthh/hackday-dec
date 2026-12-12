"""End-to-end code-first Claim Hunter orchestration."""

from __future__ import annotations

import datetime as dt
import hashlib
import os
import threading
import time
import urllib.parse
from dataclasses import dataclass
from typing import Callable

import httpx

from backend.agent import auditor, geometry
from backend.agent.llm import Gemini, GeminiUnavailable
from backend.core.quota import redact_secrets
from backend.contract import (
    AuditEvent,
    CandidateClaim,
    RejectedClaim,
    Source,
    Watchlist,
    WatchlistItem,
)

from . import clean, extract, prefilter, score, search, store
from .fetch import MAX_ARTICLES, FetchError

MAX_WINDOWS = 8


@dataclass(frozen=True)
class OverrideArticle:
    url: str
    title: str
    text: str


def _safe_override_url(url: str) -> str:
    parsed = urllib.parse.urlsplit(url.strip())
    if parsed.scheme.lower() not in ("https", "http") or not parsed.hostname:
        raise ValueError(f"Disallowed override article URL scheme: {url!r}")
    return url.strip()


def run_hunt(
    region: str,
    *,
    limit: int = 3,
    articles_override: list[OverrideArticle] | None = None,
    llm: Gemini | None = None,
    http_client: httpx.Client | None = None,
    locate_fn=None,
    audit_fn=None,
    emit: Callable[[AuditEvent], None] | None = None,
    today: dt.date | None = None,
    raise_on_gemini_error: bool = False,
    cancel: threading.Event | None = None,
) -> Watchlist:
    """Discover, validate, score, and queue top N checkable claims for a region."""
    def check_cancelled() -> None:
        if cancel is not None and cancel.is_set():
            raise TimeoutError("Claim Hunter scan cancelled after deadline")

    active_locate = locate_fn if locate_fn is not None else geometry.locate
    active_audit = audit_fn if audit_fn is not None else auditor.run_audit
    clean_region = search.sanitize_region(region)
    now = dt.datetime.now(dt.timezone.utc)
    run_id = "hunt-" + hashlib.sha1(f"{clean_region}|{now.isoformat()}".encode("utf-8")).hexdigest()[:10]
    events: list[AuditEvent] = []

    def emit_event(
        tool: str,
        status: str,
        summary: str = "",
        args: dict | None = None,
        started: float | None = None,
    ) -> None:
        event = AuditEvent(
            run_id=run_id,
            seq=len(events) + 1,
            timestamp=dt.datetime.now(dt.timezone.utc),
            tool=tool,
            status=status,
            args=args or {},
            summary=summary,
            duration_ms=None if started is None else int((time.monotonic() - started) * 1000),
        )
        events.append(event)
        if emit:
            emit(event)

    articles: list[search.FetchedArticle] = []
    articles_found = 0

    if articles_override is not None:
        if os.environ.get("GEOAUDIT_TEST") != "1":
            raise PermissionError("articles_override is only allowed when GEOAUDIT_TEST=1")
        t0 = time.monotonic()
        emit_event("search", "started", f"Using {len(articles_override)} test override article(s)", {"region": clean_region})
        limited = articles_override[:MAX_ARTICLES]
        articles_found = len(limited)
        emit_event("search", "ok", f"Loaded {articles_found} test article(s)", {"count": articles_found}, started=t0)

        t1 = time.monotonic()
        emit_event("fetched", "started", f"Cleaning {articles_found} override article(s)")
        for item in limited:
            try:
                safe_url = _safe_override_url(item.url)
            except ValueError:
                continue
            cleaned_text = clean.clean_html(item.text)
            cleaned_title = clean.sanitize_field(item.title or safe_url, max_chars=200)
            if cleaned_text:
                articles.append(
                    search.FetchedArticle(
                        url=safe_url,
                        title=cleaned_title,
                        text=cleaned_text,
                        provider="test_override",
                        fetched_html=False,
                    )
                )
        emit_event("fetched", "ok", f"Cleaned {len(articles)} test article(s)", {"articles_fetched": len(articles)}, started=t1)
    else:
        t0 = time.monotonic()
        emit_event("search", "started", f"Searching GDELT and Google News RSS for '{clean_region}'", {"region": clean_region})
        try:
            hits, fetched_articles, warnings = search.search_and_fetch(
                clean_region, client=http_client, max_articles=MAX_ARTICLES, cancel=cancel
            )
        except FetchError as error:
            emit_event("search", "error", str(error)[:200], started=t0)
            hits, fetched_articles, warnings = [], [], [str(error)]
        articles_found = len(hits)
        emit_event(
            "search",
            "ok",
            f"Found {articles_found} candidate article URL(s)",
            {"count": articles_found, "warnings": warnings[:5]},
            started=t0,
        )
        articles = fetched_articles
        emit_event(
            "fetched",
            "ok",
            f"Fetched and cleaned {len(articles)} article(s)",
            {"articles_fetched": len(articles), "warnings": warnings[:10]},
        )

    # Step 3: Rule-based pre-filter (deduplicate syndicated near-identical windows to stay within quota)
    t2 = time.monotonic()
    emit_event("filtered", "started", f"Pre-filtering {len(articles)} cleaned article(s)")
    windows: list[prefilter.FilteredWindow] = []
    seen_win_sigs: list[tuple[frozenset[str], frozenset[str], frozenset[str]]] = []
    for article in articles:
        for win in prefilter.filter_article(article.url, article.title, article.text):
            places_sig = frozenset(p.casefold() for p in win.places)
            qty_sig = frozenset(q.casefold() for q in win.quantities)
            tokens = frozenset(w for w in win.text.casefold().split() if len(w) > 2)
            near_dup = any(
                p == places_sig
                and q == qty_sig
                and len(tokens & t) / max(1, len(tokens | t)) >= 0.72
                for p, q, t in seen_win_sigs
            )
            if near_dup:
                continue
            seen_win_sigs.append((places_sig, qty_sig, tokens))
            windows.append(win)
    windows = windows[:MAX_WINDOWS]
    emit_event(
        "filtered",
        "ok",
        f"Kept {len(windows)} window(s) matching work-type, quantity, and Indian place rules",
        {"windows_kept": len(windows), "articles_in": len(articles)},
        started=t2,
    )

    # Step 4 & 5: Gemini structured extraction (no tools) + deterministic post-validation
    t3 = time.monotonic()
    emit_event("extracted", "started", f"Extracting structured claims from {len(windows)} window(s)")
    gemini = llm or Gemini()
    seen_keys: set[tuple] = set()
    candidates: list[CandidateClaim] = []
    rejected: list[RejectedClaim] = []

    for window in windows:
        check_cancelled()
        try:
            result = extract.extract_from_window(window, gemini, seen_keys=seen_keys)
        except GeminiUnavailable as error:
            if raise_on_gemini_error:
                raise
            emit_event("extracted", "error", redact_secrets(str(error))[:200], {"url": window.url}, started=t3)
            continue
        for rej in result.rejected:
            rejected.append(rej)
            emit_event(
                f"rejected:{rej.rule}",
                "ok",
                f"rejected: {rej.rule} ({rej.detail})"[:240],
                {"rule": rej.rule, "place": rej.place, "source_url": rej.source_url},
            )
        candidates.extend(result.accepted)

    emit_event(
        "extracted",
        "ok",
        f"Extracted {len(candidates)} grounded claim(s); rejected {len(rejected)}",
        {"accepted": len(candidates), "rejected": len(rejected)},
        started=t3,
    )

    # Step 6: Deterministic checkability scoring (no LLM)
    t4 = time.monotonic()
    emit_event("scored", "started", f"Scoring checkability for {len(candidates)} candidate claim(s)")
    scored_pairs: list[tuple[WatchlistItem, tuple[float, float, float, float] | None]] = []
    for candidate in candidates:
        check_cancelled()
        checkability, bbox = score.score_candidate(candidate, locate_fn=active_locate, today=today)
        scored_pairs.append(
            (
                WatchlistItem(
                    candidate=candidate,
                    checkability=checkability,
                    aoi_bbox=bbox,
                ),
                bbox,
            )
        )

    scored_pairs.sort(key=lambda pair: (pair[0].checkability.checkable, pair[0].checkability.score), reverse=True)
    items = [pair[0] for pair in scored_pairs]
    checkable_count = sum(1 for item in items if item.checkability.checkable)
    emit_event(
        "scored",
        "ok",
        f"Scored {len(items)} claim(s); {checkable_count} checkable from space",
        {"checkable": checkable_count, "total": len(items)},
        started=t4,
    )

    # Step 7: Audit top N checkable claims via backend.agent.auditor (no article text passed!)
    queued_count = 0
    for idx, item in enumerate(items):
        check_cancelled()
        if queued_count >= limit or not item.checkability.checkable:
            continue
        queued_count += 1
        structured_claim = score.to_audit_claim(item.candidate)
        t_audit = time.monotonic()
        emit_event(
            "queued",
            "started",
            f"Queued audit {queued_count}/{min(limit, checkable_count)} for {structured_claim.place}",
            {"claim_id": structured_claim.id, "candidate_id": item.candidate.id, "score": item.checkability.score},
        )
        try:
            dossier = active_audit(structured_claim, llm=gemini)
            items[idx] = item.model_copy(
                update={
                    "queued": True,
                    "claim_id": structured_claim.id,
                    "dossier_id": dossier.id,
                    "verdict": dossier.verdict,
                    "aoi_bbox": dossier.aoi.bbox,
                }
            )
            emit_event(
                "verdict",
                "ok",
                f"{dossier.verdict.value.value}: {structured_claim.place}",
                {
                    "claim_id": structured_claim.id,
                    "dossier_id": dossier.id,
                    "verdict": dossier.verdict.value.value,
                    "confidence": dossier.verdict.confidence,
                },
                started=t_audit,
            )
        except Exception as error:
            msg = redact_secrets(str(error))[:200] or type(error).__name__
            items[idx] = item.model_copy(
                update={"queued": True, "claim_id": structured_claim.id, "audit_error": msg}
            )
            emit_event(
                "verdict",
                "error",
                f"Audit failed for {structured_claim.place}: {msg}",
                {"claim_id": structured_claim.id},
                started=t_audit,
            )

    if queued_count == 0:
        emit_event("queued", "ok", "No checkable claims met the space-audit criteria")

    article_sources = [Source(title=a.title or a.url, url=a.url) for a in articles]
    watchlist = Watchlist(
        id=run_id,
        region=clean_region,
        generated_at=now,
        articles_found=articles_found,
        articles_fetched=len(articles),
        windows_kept=len(windows),
        articles=article_sources,
        items=items,
        rejected=rejected,
        events=events,
    )
    store.save(watchlist)
    return watchlist
