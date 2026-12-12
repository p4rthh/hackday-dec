"""Deterministic news & notice search via GDELT DOC 2.0 API and Google News RSS."""

from __future__ import annotations

import email.utils
import json
import re
import threading
import xml.etree.ElementTree as ET
from dataclasses import dataclass

import httpx

from .clean import clean_html, clean_text, sanitize_field
from .fetch import (
    MAX_ARTICLES,
    SEARCH_MAX_BYTES,
    FetchError,
    UnsafeURLError,
    fetch_html,
    safe_fetch,
    validate_url,
)

GDELT_DOC_URL = "https://api.gdeltproject.org/api/v2/doc/doc"
GOOGLE_NEWS_RSS_URL = "https://news.google.com/rss/search"
_ALLOWED_JSON = frozenset({"application/json", "text/plain"})
_ALLOWED_RSS = frozenset({"application/rss+xml", "application/xml", "text/xml", "text/html"})


@dataclass(frozen=True)
class SearchHit:
    url: str
    title: str
    provider: str
    fallback_text: str = ""


@dataclass(frozen=True)
class FetchedArticle:
    url: str
    title: str
    text: str
    provider: str
    fetched_html: bool


def sanitize_region(region: str) -> str:
    """Normalize and validate a user-entered region query."""
    cleaned = clean_text(region, max_chars=120)
    cleaned = re.sub(r"[^\w\s,.-]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        raise ValueError("Region query is empty")
    return cleaned


def _query_terms(region: str) -> str:
    tokens = [t for t in re.split(r"[\s,]+", region) if len(t) >= 2]
    prefix = " ".join(tokens) if tokens else region
    return (
        f"{prefix} (road OR highway OR expressway OR lake OR drain OR \"check dam\") "
        "(completed OR inaugurated OR km OR crore)"
    )


def search_gdelt(region: str, *, client: httpx.Client | None = None, limit: int = MAX_ARTICLES) -> list[SearchHit]:
    query = f"{_query_terms(region)} sourcelang:eng"
    response = safe_fetch(
        GDELT_DOC_URL,
        params={
            "query": query,
            "mode": "ArtList",
            "maxrecords": str(min(max(limit, 1), MAX_ARTICLES)),
            "format": "json",
            "sort": "DateDesc",
        },
        allowed_types=_ALLOWED_JSON,
        max_bytes=SEARCH_MAX_BYTES,
        client=client,
    )
    try:
        payload = json.loads(response.text)
    except ValueError as error:
        raise FetchError("GDELT returned invalid JSON") from error

    hits: list[SearchHit] = []
    for item in payload.get("articles") or []:
        url = (item.get("url") or "").strip()
        if not url:
            continue
        title = sanitize_field(item.get("title") or url, max_chars=200)
        hits.append(SearchHit(url=url, title=title, provider="gdelt"))
        if len(hits) >= limit:
            break
    return hits


def _parse_pubdate(raw: str | None) -> str:
    if not raw:
        return ""
    try:
        parsed = email.utils.parsedate_to_datetime(raw.strip())
        return parsed.date().isoformat()
    except (ValueError, TypeError):
        return ""


def search_google_news(region: str, *, client: httpx.Client | None = None, limit: int = MAX_ARTICLES) -> list[SearchHit]:
    response = safe_fetch(
        GOOGLE_NEWS_RSS_URL,
        params={"q": _query_terms(region), "hl": "en-IN", "gl": "IN", "ceid": "IN:en"},
        allowed_types=_ALLOWED_RSS,
        max_bytes=SEARCH_MAX_BYTES,
        client=client,
    )
    upper_body = response.text.upper()
    if "<!DOCTYPE" in upper_body or "<!ENTITY" in upper_body:
        raise FetchError("Blocked XML document with DOCTYPE/ENTITY declaration")
    try:
        root = ET.fromstring(response.text)
    except ET.ParseError as error:
        raise FetchError("Google News RSS returned invalid XML") from error

    hits: list[SearchHit] = []
    for item in root.findall("./channel/item"):
        link = (item.findtext("link") or "").strip()
        if not link:
            continue
        title = sanitize_field(item.findtext("title") or link, max_chars=200)
        desc = clean_html(item.findtext("description") or "", max_chars=400)
        pub_iso = _parse_pubdate(item.findtext("pubDate"))
        parts = [title]
        if desc and desc.casefold() not in title.casefold():
            parts.append(desc)
        if pub_iso:
            parts.append(f"Published {pub_iso}.")
        fallback = clean_text(" ".join(parts))
        hits.append(SearchHit(url=link, title=title, provider="google_news_rss", fallback_text=fallback))
        if len(hits) >= limit:
            break
    return hits


def search_and_fetch(
    region: str,
    *,
    client: httpx.Client | None = None,
    max_articles: int = MAX_ARTICLES,
    cancel: threading.Event | None = None,
) -> tuple[list[SearchHit], list[FetchedArticle], list[str]]:
    """Query GDELT + Google News RSS, dedupe up to max_articles, and fetch HTML pages strictly."""
    clean_region = sanitize_region(region)
    warnings: list[str] = []
    raw_hits: list[SearchHit] = []

    for name, fn in (("GDELT", search_gdelt), ("Google News RSS", search_google_news)):
        if cancel is not None and cancel.is_set():
            raise TimeoutError("Claim Hunter scan cancelled after deadline")
        try:
            raw_hits.extend(fn(clean_region, client=client, limit=max_articles))
        except (FetchError, ValueError) as error:
            warnings.append(f"{name}: {error}")

    deduped: list[SearchHit] = []
    seen_urls: set[str] = set()
    for hit in raw_hits:
        try:
            valid = validate_url(hit.url)
        except (FetchError, ValueError):
            continue
        if valid in seen_urls:
            continue
        seen_urls.add(valid)
        deduped.append(SearchHit(url=valid, title=hit.title, provider=hit.provider, fallback_text=hit.fallback_text))
        if len(deduped) >= min(max_articles, MAX_ARTICLES):
            break

    articles: list[FetchedArticle] = []
    for hit in deduped:
        if cancel is not None and cancel.is_set():
            raise TimeoutError("Claim Hunter scan cancelled after deadline")
        try:
            page = fetch_html(hit.url, client=client)
            cleaned = clean_html(page.text)
            if cleaned:
                articles.append(
                    FetchedArticle(
                        url=page.url,
                        title=hit.title,
                        text=cleaned,
                        provider=hit.provider,
                        fetched_html=True,
                    )
                )
                continue
        except UnsafeURLError as error:
            warnings.append(f"Blocked {hit.url[:80]}: {error}")
        except (FetchError, ValueError) as error:
            if (
                hit.provider == "google_news_rss"
                and hit.url.startswith("https://news.google.com/")
                and hit.fallback_text
            ):
                articles.append(
                    FetchedArticle(
                        url=hit.url,
                        title=hit.title,
                        text=hit.fallback_text,
                        provider=hit.provider,
                        fetched_html=False,
                    )
                )
            else:
                warnings.append(f"Skipped {hit.url[:80]}: {error}")

    return deduped, articles, warnings
