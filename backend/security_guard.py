#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Adaptive Flood Rate Limiter, 1-Hour CAPTCHA Challenge Enforcement & SVG CAPTCHA Engine."""
import base64
import secrets
import time
from collections import defaultdict, deque
from typing import Any

# Separate sliding windows: read-only GET traffic never locks mutating endpoints into CAPTCHA mode
_READ_LOG: dict[str, deque] = defaultdict(deque)
_REQ_LOG: dict[str, deque] = defaultdict(deque)
_CAPTCHA_LOCKS: dict[str, float] = {}  # ip -> unlock_timestamp (1 hour)
_CAPTCHA_TOKENS: dict[str, tuple[str, float]] = {}  # token -> (answer, expires_at)

FLOOD_WINDOW_SEC = 60
FLOOD_MAX_REQ = 90          # >90 mutating/auth requests/min triggers 1-hour CAPTCHA mode
READ_MAX_REQ = 600          # Generous read-only throttle for GET polling (never triggers CAPTCHA lock)
CAPTCHA_LOCK_SEC = 3600     # 1 hour CAPTCHA enforcement
CAPTCHA_TTL_SEC = 300       # 5 minutes per challenge


def _prune_captchas(now: float) -> None:
    for k in [k for k, (_, exp) in _CAPTCHA_TOKENS.items() if exp < now]:
        _CAPTCHA_TOKENS.pop(k, None)
    for ip in [ip for ip, exp in _CAPTCHA_LOCKS.items() if exp < now]:
        _CAPTCHA_LOCKS.pop(ip, None)


def record_and_check_read_throttle(ip: str, enabled: bool = True, limit_per_min: int = READ_MAX_REQ) -> dict[str, Any]:
    """Generous sliding-window throttle for read-only GET requests; never triggers 1-hour CAPTCHA lock."""
    if not enabled:
        return {"throttled": False}
    now = time.time()
    q = _READ_LOG[ip]
    cutoff = now - FLOOD_WINDOW_SEC
    while q and q[0] < cutoff:
        q.popleft()
    q.append(now)
    return {"throttled": len(q) > max(120, int(limit_per_min or READ_MAX_REQ))}


def record_and_check_flood(ip: str, enabled: bool = True, limit_per_min: int = FLOOD_MAX_REQ) -> dict[str, Any]:
    """Track IP mutating/auth request velocity; if flooded, lock IP into 1-hour CAPTCHA challenge mode."""
    now = time.time()
    _prune_captchas(now)
    if not enabled:
        return {"locked": False, "remaining_sec": 0}

    q = _REQ_LOG[ip]
    cutoff = now - FLOOD_WINDOW_SEC
    while q and q[0] < cutoff:
        q.popleft()
    q.append(now)

    if len(q) > max(20, int(limit_per_min or FLOOD_MAX_REQ)):
        _CAPTCHA_LOCKS[ip] = now + CAPTCHA_LOCK_SEC

    unlock_at = _CAPTCHA_LOCKS.get(ip, 0)
    if unlock_at > now:
        return {"locked": True, "remaining_sec": int(unlock_at - now)}
    return {"locked": False, "remaining_sec": 0}


def unlock_ip_captcha(ip: str) -> None:
    """Clear an IP's CAPTCHA flood lock after a valid CAPTCHA challenge is solved."""
    _CAPTCHA_LOCKS.pop(ip, None)
    _REQ_LOG.pop(ip, None)


def is_ip_captcha_locked(ip: str) -> int:
    now = time.time()
    unlock_at = _CAPTCHA_LOCKS.get(ip, 0)
    return max(0, int(unlock_at - now))


def generate_captcha() -> dict[str, Any]:
    """Generate a crisp, self-hosted dark/light-compatible SVG CAPTCHA (zero external dependencies)."""
    now = time.time()
    _prune_captchas(now)
    token = secrets.token_urlsafe(18)

    # Mix clean 5-char unambiguous alphanumeric code for high security + readability
    alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"
    code = "".join(secrets.choice(alphabet) for _ in range(5))
    _CAPTCHA_TOKENS[token] = (code.upper(), now + CAPTCHA_TTL_SEC)

    # Neutral dark-slate borderless card with crisp high-contrast characters (readable on both light & dark themes)
    chars_svg = []
    for i, ch in enumerate(code):
        x = 18 + i * 27 + secrets.randbelow(5) - 2
        y = 30 + secrets.randbelow(8) - 4
        rot = secrets.randbelow(24) - 12
        chars_svg.append(
            f'<text x="{x}" y="{y}" transform="rotate({rot} {x} {y})" '
            f'font-family="ui-monospace,SFMono-Regular,Menlo,Consolas,monospace" font-size="22" font-weight="700" fill="#f8fafc">{ch}</text>'
        )
    lines = []
    for _ in range(4):
        x1, y1 = secrets.randbelow(160), secrets.randbelow(44)
        x2, y2 = secrets.randbelow(160), secrets.randbelow(44)
        lines.append(f'<line x1="{x1}" y1="{y1}" x2="{x2}" y2="{y2}" stroke="#64748b" stroke-width="1.2" opacity="0.55"/>')

    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="44" viewBox="0 0 160 44">'
        '<rect width="160" height="44" rx="8" fill="#1e293b"/>'
        + "".join(lines)
        + "".join(chars_svg)
        + "</svg>"
    )
    b64 = base64.b64encode(svg.encode("utf-8")).decode("ascii")
    return {"token": token, "image": f"data:image/svg+xml;base64,{b64}", "expires_in": CAPTCHA_TTL_SEC}


def verify_captcha(token: str, answer: str) -> bool:
    if not token or not answer:
        return False
    now = time.time()
    entry = _CAPTCHA_TOKENS.pop(token.strip(), None)
    if not entry:
        return False
    expected, exp = entry
    if exp < now:
        return False
    return secrets.compare_digest(
        str(expected).encode("utf-8"),
        str(answer).strip().upper().encode("utf-8"),
    )
