"""Settings read from the environment at call time, so tests and demo mode can change them."""

from __future__ import annotations

import os
from pathlib import Path

from backend.core import quota
from backend.core.stac import cache_dir

DEV_MODEL = "gemini-3.5-flash-lite"


def api_key() -> str | None:
    return quota.env_api_key()


def model() -> str:
    return (os.environ.get("GEMINI_MODEL") or "").strip() or DEV_MODEL


def live_requested() -> bool:
    return quota.live_requested()


def live() -> bool:
    return quota.is_live()


def demo() -> bool:
    return os.environ.get("GEOAUDIT_DEMO") == "1" and not live_requested()


def subdir(name: str) -> Path:
    path = cache_dir() / name
    path.mkdir(parents=True, exist_ok=True)
    return path
