"""One door to Gemini: every response is cached on disk by a hash of its inputs.

The free tier allows very few requests a day, so an identical request never goes out twice.
"""

from __future__ import annotations

import hashlib
import inspect
import json
import re
import time

from google import genai
from google.genai import errors, types

from backend.core.quota import gemini_timeout_s, redact_secrets

from . import config


class GeminiUnavailable(RuntimeError):
    """No key, no quota or a server error. Callers fall back to deterministic code."""


def _plain(value):
    if isinstance(value, type) and hasattr(value, "model_json_schema"):
        return value.model_json_schema()
    if hasattr(value, "model_dump"):
        return value.model_dump(mode="json", exclude_none=True)
    return value


def cache_key(model: str, contents: list, cfg: types.GenerateContentConfig) -> str:
    settings = cfg.model_dump(mode="json", exclude_none=True, exclude={"response_schema"})
    if cfg.response_schema is not None:
        settings["response_schema"] = _plain(cfg.response_schema)
    payload = {"model": model, "contents": [_plain(c) for c in contents], "config": settings}
    return hashlib.sha256(json.dumps(payload, sort_keys=True).encode()).hexdigest()[:32]


class Gemini:
    def __init__(self, client=None, model: str | None = None):
        self._client = client
        self.model = model or config.model()

    @property
    def client(self):
        if self._client is None:
            key = config.api_key()
            if not key:
                raise GeminiUnavailable("GEMINI_API_KEY is not set")
            params = inspect.signature(genai.Client).parameters
            if "http_options" in params:
                timeout_ms = max(1000, int(gemini_timeout_s() * 1000))
                self._client = genai.Client(api_key=key, http_options=types.HttpOptions(timeout=timeout_ms))
            else:
                self._client = genai.Client(api_key=key)
        return self._client

    def generate(self, contents: list, cfg: types.GenerateContentConfig) -> types.GenerateContentResponse:
        path = config.subdir("gemini") / f"{cache_key(self.model, contents, cfg)}.json"
        if path.is_file():
            return types.GenerateContentResponse.model_validate_json(path.read_text(encoding="utf-8"))
        response = self._call(contents, cfg)
        if response.candidates and response.candidates[0].content and response.candidates[0].content.parts:
            path.write_text(
                response.model_dump_json(exclude_none=True, exclude={"parsed", "sdk_http_response"}),
                encoding="utf-8",
            )
        return response

    def _call(self, contents, cfg):
        for attempt in range(3):
            try:
                return self.client.models.generate_content(model=self.model, contents=contents, config=cfg)
            except errors.APIError as error:
                wait = _retry_after(error, attempt)
                if wait is None or attempt == 2:
                    msg = redact_secrets(f"Gemini {error.code}: {str(error.message)[:200]}")
                    raise GeminiUnavailable(msg) from error
                time.sleep(wait)
            except GeminiUnavailable:
                raise
            except Exception as error:  # network failure, timeout
                msg = redact_secrets(f"Gemini request failed: {type(error).__name__}")
                raise GeminiUnavailable(msg) from error

    def structured(self, parts: list, schema: type, system: str):
        """One request whose answer is validated against ``schema``."""
        response = self.generate(
            [types.Content(role="user", parts=parts)],
            types.GenerateContentConfig(
                system_instruction=system,
                response_mime_type="application/json",
                response_schema=schema,
                temperature=0,
            ),
        )
        try:
            return schema.model_validate_json(response.text or "")
        except ValueError as error:
            raise GeminiUnavailable("Gemini returned an unreadable answer") from error


def _status_code(error: errors.APIError) -> int | None:
    code = getattr(error, "code", None)
    try:
        return int(code) if code is not None else None
    except (TypeError, ValueError):
        return None


def _retry_after(error: errors.APIError, attempt: int) -> float | None:
    """Seconds to wait before retrying, or None when retrying cannot help."""
    code = _status_code(error)
    if isinstance(error, errors.ServerError) or (code is not None and 500 <= code < 600):
        return 3.0 * (attempt + 1)
    if code == 429:  # only a short per-minute limit is worth waiting for
        found = re.search(r"retry in ([\d.]+)s", str(error.message))
        if found and float(found.group(1)) <= 40:
            return float(found.group(1)) + 1
    return None
