#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""RFC 6238 Google Authenticator TOTP 2FA & PeeringDB OAuth2 helpers."""
import base64
import hashlib
import hmac
import io
import secrets
import struct
import time
import urllib.parse
from typing import Any

import httpx
import qrcode
import qrcode.image.svg


def generate_totp_secret() -> str:
    """Generate a 160-bit Base32 secret compatible with Google Authenticator."""
    raw = secrets.token_bytes(20)
    return base64.b32encode(raw).decode("ascii").rstrip("=")


def _totp_at(secret: str, counter: int, digits: int = 6) -> str:
    padded = secret.strip().upper().replace(" ", "")
    padded += "=" * ((8 - len(padded) % 8) % 8)
    key = base64.b32decode(padded, casefold=True)
    msg = struct.pack(">Q", counter)
    digest = hmac.new(key, msg, hashlib.sha1).digest()
    offset = digest[-1] & 0x0F
    code = struct.unpack(">I", digest[offset : offset + 4])[0] & 0x7FFFFFFF
    return str(code % (10**digits)).zfill(digits)


def verify_totp(secret: str, code: str, window: int = 1) -> bool:
    """Verify a 6-digit Google Authenticator code within ±30s skew."""
    clean = "".join(ch for ch in (code or "") if ch.isdigit())
    if len(clean) != 6 or not secret:
        return False
    now_step = int(time.time() // 30)
    for delta in range(-window, window + 1):
        try:
            if secrets.compare_digest(_totp_at(secret, now_step + delta).encode("utf-8"), clean.encode("utf-8")):
                return True
        except Exception:
            return False
    return False


def build_otpauth_uri(secret: str, account_email: str, issuer: str = "OpenIX") -> str:
    label = urllib.parse.quote(f"{issuer}:{account_email}")
    iss = urllib.parse.quote(issuer)
    return f"otpauth://totp/{label}?secret={secret}&issuer={iss}&algorithm=SHA1&digits=6&period=30"


def render_qr_svg_data_uri(uri: str) -> str:
    """Render an inline SVG data URI QR code for Google Authenticator."""
    img = qrcode.make(uri, image_factory=qrcode.image.svg.SvgPathImage, box_size=8, border=2)
    buf = io.BytesIO()
    img.save(buf)
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{b64}"


# ---------------------------------------------------------------------------
# PeeringDB OAuth2 (https://docs.peeringdb.com/howto/oauth/)
# ---------------------------------------------------------------------------
PEERINGDB_AUTH_URL = "https://auth.peeringdb.com/oauth2/authorize/"
PEERINGDB_TOKEN_URL = "https://auth.peeringdb.com/oauth2/token/"
PEERINGDB_PROFILE_URL = "https://auth.peeringdb.com/profile/v1"


def build_peeringdb_auth_url(client_id: str, redirect_uri: str, state: str) -> str:
    params = {
        "response_type": "code",
        "client_id": client_id.strip(),
        "redirect_uri": redirect_uri.strip(),
        "scope": "profile email networks",
        "state": state,
    }
    return f"{PEERINGDB_AUTH_URL}?{urllib.parse.urlencode(params)}"


async def exchange_peeringdb_oauth(client_id: str, client_secret: str, redirect_uri: str, code: str) -> dict[str, Any]:
    cid = (client_id or "").strip()
    csec = (client_secret or "").strip()
    ruri = (redirect_uri or "").strip()
    async with httpx.AsyncClient(timeout=20.0, follow_redirects=True) as client:
        tok_resp = await client.post(
            PEERINGDB_TOKEN_URL,
            data={
                "grant_type": "authorization_code",
                "code": code,
                "redirect_uri": ruri,
                "client_id": cid,
                "client_secret": csec,
            },
            headers={"Accept": "application/json", "User-Agent": "OpenIX/3.0"},
        )
        if tok_resp.status_code == 401 and cid and csec:
            # Fallback to HTTP Basic Auth per RFC 6749 Section 2.3.1
            tok_resp = await client.post(
                PEERINGDB_TOKEN_URL,
                auth=(cid, csec),
                data={
                    "grant_type": "authorization_code",
                    "code": code,
                    "redirect_uri": ruri,
                },
                headers={"Accept": "application/json", "User-Agent": "OpenIX/3.0"},
            )
        if tok_resp.status_code != 200:
            raise RuntimeError(f"PeeringDB token error (HTTP {tok_resp.status_code}): {tok_resp.text[:240]}")
        tok_data = tok_resp.json()
        access_token = tok_data.get("access_token")
        if not access_token:
            raise RuntimeError("PeeringDB did not return an access_token.")

        prof_resp = await client.get(
            PEERINGDB_PROFILE_URL,
            headers={
                "Authorization": f"Bearer {access_token}",
                "Accept": "application/json",
                "User-Agent": "OpenIX/3.0",
            },
        )
        if prof_resp.status_code != 200:
            raise RuntimeError(f"PeeringDB profile error (HTTP {prof_resp.status_code}): {prof_resp.text[:240]}")
        return prof_resp.json()
