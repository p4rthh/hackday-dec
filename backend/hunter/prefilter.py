"""Deterministic rule-based pre-filter: drops non-matching windows before any LLM call."""

from __future__ import annotations

import re
from dataclasses import dataclass

from .places import find_indian_places

MAX_WINDOW_CHARS = 900
MAX_WINDOWS_PER_ARTICLE = 6

WORK_TYPE_RE = re.compile(
    r"\b("
    r"roads?|highways?|expressways?|carriageways?|bypasses?|flyovers?|corridors?|"
    r"lakes?|tanks?|ponds?|kere|talabs?|reservoirs?|wetlands?|water\s*bod(?:y|ies)|"
    r"desilt(?:ing|ed)?|dredg(?:ing|ed)|rejuvenat(?:ion|ed|ing)|restor(?:ation|ed|ing)|"
    r"check[\s-]?dams?|weirs?|anicuts?|bandharas?|"
    r"drains?|drainage|nalas?|nallahs?|nullahs?|stormwater|canals?|culverts?"
    r")\b",
    re.I,
)

QUANTITY_RE = re.compile(
    r"(?<![:\.])\b\d+(?:,\d{2,3})*(?:\.\d+)?\s*(?:-|\s)?(?:"
    r"km|kms|kilometres?|kilometers?|hectares?|ha|acres?|metres?|meters?|"
    r"crores?|cr\b|lakhs?|lacs?|"
    r"(?<![ap]\.)m\b"
    r")",
    re.I,
)

_SENTENCE_SPLIT_RE = re.compile(r"(?<=[.!?])\s+")


@dataclass(frozen=True)
class FilteredWindow:
    url: str
    title: str
    text: str
    work_types: tuple[str, ...]
    quantities: tuple[str, ...]
    places: tuple[str, ...]


def _windows(text: str, title: str = "") -> list[str]:
    """Split cleaned text into overlapping ~3-sentence windows capped at MAX_WINDOW_CHARS."""
    text = text.strip()
    if not text:
        return []
    title = title.strip()
    combined = f"{title}. {text}".strip() if (title and not text.casefold().startswith(title.casefold())) else text
    if len(combined) <= MAX_WINDOW_CHARS:
        return [combined]

    candidates: list[str] = []
    if title and not text.casefold().startswith(title.casefold()):
        candidates.append(combined[:MAX_WINDOW_CHARS].strip())

    sentences = [s.strip() for s in _SENTENCE_SPLIT_RE.split(text) if s.strip()]
    if not sentences:
        sentences = [text]

    if len(text) <= MAX_WINDOW_CHARS:
        candidates.append(text)
    else:
        for idx in range(len(sentences)):
            buf = ""
            for step in range(3):
                if idx + step >= len(sentences):
                    break
                nxt = sentences[idx + step]
                joined = f"{buf} {nxt}".strip() if buf else nxt
                if len(joined) > MAX_WINDOW_CHARS:
                    if not buf:
                        buf = nxt[:MAX_WINDOW_CHARS]
                    break
                buf = joined
            if buf:
                candidates.append(buf)

    deduped: list[str] = []
    seen: set[str] = set()
    for w in candidates:
        key = w.casefold()
        if key not in seen:
            seen.add(key)
            deduped.append(w)
    return deduped


def filter_article(url: str, title: str, text: str) -> list[FilteredWindow]:
    """Return only windows containing a work-type keyword, a quantity regex, and an Indian place."""
    kept: list[FilteredWindow] = []
    for window in _windows(text, title=title):
        works = tuple(dict.fromkeys(m.group(0) for m in WORK_TYPE_RE.finditer(window)))
        if not works:
            continue
        quantities = tuple(dict.fromkeys(m.group(0).strip() for m in QUANTITY_RE.finditer(window)))
        if not quantities:
            continue
        places = tuple(find_indian_places(window))
        if not places:
            continue
        kept.append(
            FilteredWindow(
                url=url,
                title=title,
                text=window,
                work_types=works,
                quantities=quantities,
                places=places,
            )
        )
        if len(kept) >= MAX_WINDOWS_PER_ARTICLE:
            break
    return kept
