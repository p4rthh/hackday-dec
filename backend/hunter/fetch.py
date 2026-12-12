"""SSRF-guarded HTTPS fetcher with strict scheme, IP, redirect, size, and timeout limits."""

from __future__ import annotations

import ipaddress
import socket
import time
import urllib.parse
from dataclasses import dataclass

import httpx

USER_AGENT = "GeoAudit-ClaimHunter"
MAX_ARTICLES = 25
FETCH_TIMEOUT_S = 10.0
MAX_BYTES = 200 * 1024  # 200 KB hard limit per article page
SEARCH_MAX_BYTES = 1024 * 1024  # 1 MB hard limit for search API feeds
MAX_REDIRECTS = 2

_BLOCKED_HOSTS = frozenset({"localhost", "ip6-localhost", "metadata.google.internal"})
_REDIRECT_CODES = frozenset({301, 302, 303, 307, 308})
_ALLOWED_HTML_TYPES = frozenset({"text/html"})


class FetchError(RuntimeError):
    """Base error for rejected or failed fetches."""


class UnsafeURLError(FetchError):
    """Raised when a URL fails scheme, host, or DNS/IP SSRF checks."""


class FetchLimitError(FetchError):
    """Raised when size, timeout, or redirect limits are exceeded."""


@dataclass(frozen=True)
class FetchedResponse:
    url: str
    status_code: int
    content_type: str
    text: str
    byte_length: int


def _is_unsafe_ip(ip: ipaddress.IPv4Address | ipaddress.IPv6Address) -> bool:
    if isinstance(ip, ipaddress.IPv6Address) and ip.ipv4_mapped is not None:
        ip = ip.ipv4_mapped
    return bool(
        ip.is_private
        or ip.is_loopback
        or ip.is_link_local
        or ip.is_multicast
        or ip.is_reserved
        or ip.is_unspecified
        or not ip.is_global
    )


def _check_hostname_and_dns(host: str, port: int = 443) -> None:
    lowered = host.rstrip(".").lower()
    if not lowered or lowered in _BLOCKED_HOSTS or lowered.endswith((".localhost", ".local", ".internal")):
        raise UnsafeURLError(f"Blocked internal hostname: {host}")

    # Check literal IP syntax before DNS resolution.
    try:
        literal = ipaddress.ip_address(lowered.strip("[]"))
    except ValueError:
        literal = None
    if literal is not None and _is_unsafe_ip(literal):
        raise UnsafeURLError(f"Blocked non-public IP literal: {host}")

    try:
        infos = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except (socket.gaierror, UnicodeError) as error:
        raise UnsafeURLError(f"DNS resolution failed for {host}") from error

    if not infos:
        raise UnsafeURLError(f"No DNS records returned for {host}")

    for _, _, _, _, sockaddr in infos:
        addr = sockaddr[0].split("%")[0]
        try:
            resolved = ipaddress.ip_address(addr)
        except ValueError as error:
            raise UnsafeURLError(f"Invalid resolved address {addr} for {host}") from error
        if _is_unsafe_ip(resolved):
            raise UnsafeURLError(f"Blocked resolved IP {addr} for {host}")


def validate_url(url: str) -> str:
    """Validate HTTPS URL syntax and verify all DNS resolutions point to public IPs."""
    if not isinstance(url, str):
        raise UnsafeURLError("URL must be a string")
    cleaned = url.strip()
    if not cleaned or any(ord(ch) < 32 or ch.isspace() for ch in cleaned):
        raise UnsafeURLError("URL contains whitespace or control characters")

    try:
        parsed = urllib.parse.urlsplit(cleaned)
        host = parsed.hostname
        port = parsed.port
    except (ValueError, UnicodeError) as error:
        raise UnsafeURLError("Invalid URL syntax") from error
    if parsed.scheme.lower() != "https":
        raise UnsafeURLError(f"Only https URLs are allowed (got {parsed.scheme or 'none'})")
    if parsed.username is not None or parsed.password is not None:
        raise UnsafeURLError("Credentials in URLs are not allowed")
    if not host:
        raise UnsafeURLError("URL must include a hostname")
    if port not in (None, 443):
        raise UnsafeURLError(f"Only standard HTTPS port 443 is allowed (got {port})")

    _check_hostname_and_dns(host, 443)
    return cleaned


def _parse_content_length(value: str | None) -> int | None:
    if not value:
        return None
    try:
        parsed = int(value.strip())
    except ValueError:
        return None
    return parsed if parsed >= 0 else None


def safe_fetch(
    url: str,
    *,
    params: dict[str, str] | None = None,
    allowed_types: frozenset[str] = _ALLOWED_HTML_TYPES,
    max_bytes: int = MAX_BYTES,
    timeout: float = FETCH_TIMEOUT_S,
    client: httpx.Client | None = None,
) -> FetchedResponse:
    """Fetch an HTTPS URL with SSRF DNS checks, manual redirect limits, no cookies, and byte cap."""
    current = url
    if params:
        sep = "&" if "?" in current else "?"
        current = f"{current}{sep}{urllib.parse.urlencode(params)}"

    owns_client = client is None
    session = client or httpx.Client(follow_redirects=False, timeout=timeout)
    deadline = time.monotonic() + timeout
    try:
        for redirects in range(MAX_REDIRECTS + 1):
            current = validate_url(current)
            # Never store or replay cookies across requests.
            session.cookies.clear()
            try:
                with session.stream(
                    "GET",
                    current,
                    headers={"User-Agent": USER_AGENT},
                    follow_redirects=False,
                ) as response:
                    if response.status_code in _REDIRECT_CODES:
                        location = response.headers.get("location")
                        if not location:
                            raise FetchError("Redirect response missing Location header")
                        if redirects >= MAX_REDIRECTS:
                            raise FetchLimitError(f"Exceeded maximum of {MAX_REDIRECTS} redirects")
                        current = urllib.parse.urljoin(current, location.strip())
                        continue

                    if response.status_code != 200:
                        raise FetchError(f"HTTP {response.status_code}")

                    media_type = (response.headers.get("content-type") or "").split(";")[0].strip().lower()
                    if media_type not in allowed_types:
                        raise FetchError(f"Disallowed content-type: {media_type or 'missing'}")

                    declared_len = _parse_content_length(response.headers.get("content-length"))
                    if declared_len is not None and declared_len > max_bytes:
                        raise FetchLimitError(f"Content-Length {declared_len} exceeds {max_bytes} byte limit")

                    chunks: list[bytes] = []
                    total = 0
                    for chunk in response.iter_bytes():
                        if time.monotonic() > deadline:
                            raise FetchLimitError(f"Request timed out after {timeout}s")
                        if not chunk:
                            continue
                        total += len(chunk)
                        if total > max_bytes:
                            raise FetchLimitError(f"Response exceeded {max_bytes} byte limit")
                        chunks.append(chunk)

                    raw = b"".join(chunks)
                    encoding = response.encoding or "utf-8"
                    text = raw.decode(encoding, errors="replace")
                    return FetchedResponse(
                        url=current,
                        status_code=response.status_code,
                        content_type=media_type,
                        text=text,
                        byte_length=len(raw),
                    )
            except httpx.TimeoutException as error:
                raise FetchLimitError(f"Request timed out after {timeout}s") from error
            except httpx.HTTPError as error:
                raise FetchError(f"HTTP transport error: {type(error).__name__}") from error
        raise FetchLimitError(f"Exceeded maximum of {MAX_REDIRECTS} redirects")
    finally:
        session.cookies.clear()
        if owns_client:
            session.close()


def fetch_html(url: str, *, client: httpx.Client | None = None) -> FetchedResponse:
    """Fetch a single HTML page under the strict 200 KB, 10 s, text/html, https-only contract."""
    return safe_fetch(
        url,
        allowed_types=_ALLOWED_HTML_TYPES,
        max_bytes=MAX_BYTES,
        timeout=FETCH_TIMEOUT_S,
        client=client,
    )
