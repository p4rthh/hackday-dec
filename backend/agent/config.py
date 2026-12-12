"""Settings read from the environment at call time, so tests and demo mode can change them."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

from backend.core.stac import cache_dir

DEV_MODEL = "gemini-3.5-flash-lite"
SHARED_ENV = Path.home() / ".config" / ".env"


def api_key() -> str | None:
    if not os.environ.get("GEMINI_API_KEY") and SHARED_ENV.is_file():
        load_dotenv(SHARED_ENV)
    return os.environ.get("GEMINI_API_KEY") or None


def model() -> str:
    return os.environ.get("GEMINI_MODEL") or DEV_MODEL


def demo() -> bool:
    return os.environ.get("GEOAUDIT_DEMO") == "1"


def subdir(name: str) -> Path:
    path = cache_dir() / name
    path.mkdir(parents=True, exist_ok=True)
    return path
