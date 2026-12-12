"""Live-mode configuration, secret redaction, and in-memory quota guards."""

from __future__ import annotations

import datetime as dt
import os
import re
import threading
import time
from dataclasses import dataclass
from typing import Callable, Literal

from fastapi import Request

QuotaKind = Literal["audit", "hunter", "claim"]

DEFAULT_DAILY_CAP = 40
DEFAULT_AUDIT_PER_HOUR = 3
DEFAULT_HUNTER_PER_HOUR = 2
DEFAULT_CLAIM_PER_HOUR = 6
DEFAULT_RUN_TIMEOUT_S = 90.0
DEFAULT_GEMINI_TIMEOUT_S = 30.0
_WINDOW_S = 3600.0
_MAX_BUCKETS = 10_000

_API_KEY_RE = re.compile(r"AIza[0-9A-Za-z_-]{10,}")
_QUERY_KEY_RE = re.compile(r"([?&]key=)[^&\s\"']+", re.I)


def live_requested() -> bool:
    return os.environ.get("GEOAUDIT_LIVE") == "1"


def env_api_key() -> str | None:
    """Read GEMINI_API_KEY strictly from environment variables."""
    value = (os.environ.get("GEMINI_API_KEY") or "").strip()
    return value or None


def is_live() -> bool:
    return live_requested() and env_api_key() is not None


def _env_int(name: str, default: int) -> int:
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        return max(0, int(raw))
    except ValueError:
        return default


def _env_float(name: str, default: float) -> float:
    raw = os.environ.get(name)
    if raw is None:
        return default
    try:
        value = float(raw)
        return value if value > 0 else default
    except ValueError:
        return default


def daily_cap() -> int:
    return _env_int("GEOAUDIT_LIVE_DAILY_CAP", DEFAULT_DAILY_CAP)


def audit_per_hour() -> int:
    return _env_int("GEOAUDIT_LIVE_AUDIT_PER_HOUR", DEFAULT_AUDIT_PER_HOUR)


def hunter_per_hour() -> int:
    return _env_int("GEOAUDIT_LIVE_HUNTER_PER_HOUR", DEFAULT_HUNTER_PER_HOUR)


def claim_per_hour() -> int:
    return _env_int("GEOAUDIT_LIVE_CLAIM_PER_HOUR", DEFAULT_CLAIM_PER_HOUR)


def run_timeout_s() -> float:
    return _env_float("GEOAUDIT_LIVE_TIMEOUT_S", DEFAULT_RUN_TIMEOUT_S)


def gemini_timeout_s() -> float:
    return _env_float("GEOAUDIT_GEMINI_TIMEOUT_S", DEFAULT_GEMINI_TIMEOUT_S)


def redact_secrets(text: str) -> str:
    """Remove any GEMINI_API_KEY or Google API key pattern from log/error strings."""
    if not text:
        return text
    cleaned = str(text)
    key = env_api_key()
    if key:
        cleaned = cleaned.replace(key, "[REDACTED]")
    cleaned = _API_KEY_RE.sub("[REDACTED]", cleaned)
    cleaned = _QUERY_KEY_RE.sub(r"\1[REDACTED]", cleaned)
    return cleaned


def client_ip(request: Request) -> str:
    """Extract client IP using the first hop of X-Forwarded-For, falling back to peer host."""
    forwarded = request.headers.get("x-forwarded-for") or ""
    if forwarded:
        first_hop = forwarded.split(",", 1)[0].strip()
        if first_hop:
            return first_hop
    if request.client and request.client.host:
        return request.client.host
    return "unknown"


@dataclass
class _Bucket:
    tokens: float
    last_refill: float

    def take(self, *, capacity: int, window_s: float, now: float) -> bool:
        if capacity <= 0:
            return False
        elapsed = max(0.0, now - self.last_refill)
        refill_rate = capacity / window_s
        self.tokens = min(float(capacity), self.tokens + elapsed * refill_rate)
        self.last_refill = now
        if self.tokens >= 1.0:
            self.tokens -= 1.0
            return True
        return False


class Lease:
    """Concurrency lease for a single in-flight live run; idempotently releases on exit."""

    def __init__(self, manager: QuotaManager, ip: str, kind: QuotaKind, reason: str = "ok") -> None:
        self._manager = manager
        self._ip = ip
        self.kind = kind
        self.reason = reason
        self._released = False

    def release(self) -> None:
        if self._released:
            return
        self._released = True
        self._manager._release_ip(self._ip)

    def __enter__(self) -> Lease:
        return self

    def __exit__(self, *args) -> None:
        self.release()


class QuotaManager:
    """In-memory per-IP token buckets, per-IP concurrency guard, and global daily cap."""

    def __init__(
        self,
        *,
        clock: Callable[[], float] | None = None,
        today_fn: Callable[[], dt.date] | None = None,
    ) -> None:
        self._lock = threading.Lock()
        self._clock = clock or time.monotonic
        self._today_fn = today_fn or (lambda: dt.datetime.now(dt.timezone.utc).date())
        self._day = self._today_fn()
        self._used_today = 0
        self._buckets: dict[tuple[QuotaKind, str], _Bucket] = {}
        self._in_flight: set[str] = set()

    def _rollover_day(self) -> None:
        today = self._today_fn()
        if today != self._day:
            self._day = today
            self._used_today = 0

    def _prune_buckets(self, now: float) -> None:
        if len(self._buckets) <= _MAX_BUCKETS:
            return
        stale = [k for k, b in self._buckets.items() if now - b.last_refill > _WINDOW_S * 2]
        for k in stale:
            del self._buckets[k]

    def _capacity_for(self, kind: QuotaKind) -> int:
        if kind == "audit":
            return audit_per_hour()
        if kind == "hunter":
            return hunter_per_hour()
        return claim_per_hour()

    def acquire(self, kind: QuotaKind, ip: str) -> tuple[Lease | None, str]:
        """Try to reserve a live run slot for ``ip``. Returns ``(lease, reason)``."""
        with self._lock:
            if not live_requested():
                return None, "live_disabled"
            if env_api_key() is None:
                return None, "missing_key"
            self._rollover_day()
            if ip in self._in_flight:
                return None, "concurrent_limit"
            if self._used_today >= daily_cap():
                return None, "daily_cap"
            capacity = self._capacity_for(kind)
            now = self._clock()
            self._prune_buckets(now)
            key = (kind, ip)
            bucket = self._buckets.get(key)
            if bucket is None:
                bucket = _Bucket(tokens=float(capacity), last_refill=now)
                self._buckets[key] = bucket
            if not bucket.take(capacity=capacity, window_s=_WINDOW_S, now=now):
                return None, "ip_rate_limit"
            if kind in ("audit", "hunter"):
                self._used_today += 1
            self._in_flight.add(ip)
            return Lease(self, ip, kind), "ok"

    def _release_ip(self, ip: str) -> None:
        with self._lock:
            self._in_flight.discard(ip)

    def health_status(self) -> dict[str, bool | int]:
        with self._lock:
            self._rollover_day()
            live = is_live()
            remaining = max(0, daily_cap() - self._used_today) if live else 0
            return {"live": live, "remaining_today": remaining}

    def reset(self) -> None:
        with self._lock:
            self._day = self._today_fn()
            self._used_today = 0
            self._buckets.clear()
            self._in_flight.clear()


quota = QuotaManager()
