"""Deterministic HTML stripping, Unicode normalization, and field sanitization."""

from __future__ import annotations

import re
import unicodedata
from html.parser import HTMLParser

MAX_CLEAN_CHARS = 8000

_SKIP_TAGS = frozenset({"script", "style", "noscript", "template", "svg", "iframe", "object", "embed", "head"})
_BLOCK_TAGS = frozenset({
    "p", "div", "br", "li", "tr", "td", "th", "h1", "h2", "h3", "h4", "h5", "h6",
    "article", "section", "header", "footer", "aside", "nav", "blockquote", "pre", "hr",
})
_EXTRA_INVISIBLE = frozenset({"\u034f", "\u061c", "\u115f", "\u1160", "\u180e", "\u3164", "\uffa0"})
_HTML_TAG_RE = re.compile(r"<[^>]{0,300}>")
_URL_RE = re.compile(r"(?:https?|ftp|file|javascript)://\S+|javascript:\S+|\bwww\.\S+", re.I)
_MD_LINK_RE = re.compile(r"!?\[([^\]]*)\]\([^)]*\)")
_MD_MARKERS_RE = re.compile(r"[`*_~]+")


class _PlainTextHTMLParser(HTMLParser):
    """Extract visible text only, ignoring scripts, styles, comments, and all attributes."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self._skip_stack: list[str] = []
        self._parts: list[str] = []

    def handle_starttag(self, tag: str, attrs) -> None:
        name = tag.lower()
        if name in _SKIP_TAGS:
            self._skip_stack.append(name)
        elif not self._skip_stack and name in _BLOCK_TAGS:
            self._parts.append(" ")

    def handle_endtag(self, tag: str) -> None:
        name = tag.lower()
        if self._skip_stack and name in _SKIP_TAGS:
            if name in self._skip_stack:
                idx = len(self._skip_stack) - 1 - self._skip_stack[::-1].index(name)
                del self._skip_stack[idx:]
        elif not self._skip_stack and name in _BLOCK_TAGS:
            self._parts.append(" ")

    def handle_startendtag(self, tag: str, attrs) -> None:
        name = tag.lower()
        if not self._skip_stack and name in _BLOCK_TAGS:
            self._parts.append(" ")

    def handle_data(self, data: str) -> None:
        if not self._skip_stack and data:
            self._parts.append(data)

    def handle_comment(self, data: str) -> None:
        return

    def text(self) -> str:
        return "".join(self._parts)


def strip_invisible(text: str) -> str:
    """NFKC-normalize and drop zero-width, bidi control, format, control, and tag characters."""
    normalized = unicodedata.normalize("NFKC", text)
    kept: list[str] = []
    for ch in normalized:
        code = ord(ch)
        if 0xE0000 <= code <= 0xE007F or 0xFE00 <= code <= 0xFE0F or 0xE0100 <= code <= 0xE01EF:
            continue
        if ch in _EXTRA_INVISIBLE:
            continue
        cat = unicodedata.category(ch)
        if cat in ("Cf", "Co"):
            continue
        if cat == "Cc" and ch not in ("\n", "\r", "\t"):
            continue
        kept.append(ch)
    return "".join(kept)


def clean_text(text: str, *, max_chars: int = MAX_CLEAN_CHARS) -> str:
    """Normalize Unicode, drop invisible/bidi chars, collapse whitespace, and cap length."""
    cleaned = strip_invisible(text)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    return cleaned[:max_chars]


def clean_html(raw: str, *, max_chars: int = MAX_CLEAN_CHARS) -> str:
    """Strip HTML tags, scripts, styles, comments, and attributes to normalized plain text."""
    parser = _PlainTextHTMLParser()
    parser.feed(raw)
    parser.close()
    return clean_text(parser.text(), max_chars=max_chars)


def sanitize_field(text: str, *, max_chars: int) -> str:
    """Drop HTML tags, URLs, markdown syntax, and invisible chars from an output field."""
    out = strip_invisible(text)
    out = _MD_LINK_RE.sub(lambda m: m.group(1), out)
    out = _HTML_TAG_RE.sub(" ", out)
    out = _URL_RE.sub(" ", out)
    out = _MD_MARKERS_RE.sub("", out)
    out = re.sub(r"^[#>\s\-]+", "", out)
    out = re.sub(r"\s+", " ", out).strip()
    return out[:max_chars]
