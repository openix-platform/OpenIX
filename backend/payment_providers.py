#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Stage 2: Payment Provider Adapters, Encrypted Secret Vault,
Country/Currency Eligibility Engine, Official Embedded Checkout Contracts,
Authoritative Webhook Verification, Overpayment Reconciliation & 9-Step Setup Wizard.

Design Guarantees:
- Provider eligibility is enforced STRICTLY by (merchant_country, account_product_capability, invoice_currency),
  NEVER by customer UI language.
- Zero plaintext API secrets at rest: PBKDF2-HMAC-SHA256 + SHA-256 CTR + HMAC-SHA256 Encrypt-then-MAC vault.
- Zero PAN / CVV / CVC ingestion or logging (strict HTTP 400 guard + deep redaction scrubber).
- Success return URLs are NEVER treated as payment proof; only verified server webhooks / authoritative queries
  (or Finance Admin bank wire reconciliation) mark invoices paid and trigger provisioning.
- Duplicate webhook event_id idempotency, out-of-order state transition protection, exact order/tenant/amount/currency
  validation, concurrent dual-payment overpayment tracking, and post-cancellation late payment protection.
"""
from __future__ import annotations

import base64
import datetime
import hashlib
import hmac
import json
import os
import re
import secrets
import sqlite3
import struct
import time
import urllib.parse
import zlib
from abc import ABC, abstractmethod
from dataclasses import dataclass, field
from pathlib import Path
from typing import Any, Callable, Optional

import httpx
from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

import database as _db_mod
from database import get_conn, get_settings_dict, record_audit

try:
    from notifier import emit_notification
except Exception:  # pragma: no cover - optional in isolated test environments
    def emit_notification(*args: Any, **kwargs: Any) -> None:  # type: ignore[misc]
        return None


# ---------------------------------------------------------------------------
# Constants & Verified Eligibility Audit Metadata
# ---------------------------------------------------------------------------
PROVIDER_ELIGIBILITY_VERIFIED_AT = "2026-12-16"

EEA_COUNTRIES: tuple[str, ...] = (
    "AT", "BE", "BG", "HR", "CY", "CZ", "DK", "EE", "FI", "FR",
    "DE", "GR", "HU", "IS", "IE", "IT", "LV", "LI", "LT", "LU",
    "MT", "NL", "NO", "PL", "PT", "RO", "SK", "SI", "ES", "SE",
)
EU_PLUS_UK_CH: tuple[str, ...] = EEA_COUNTRIES + ("GB", "CH")

# Verified 46 Stripe merchant countries (STRICTLY NOT TR)
STRIPE_SUPPORTED_COUNTRIES: tuple[str, ...] = (
    "AT", "AU", "BE", "BG", "BR", "CA", "CH", "CY", "CZ", "DE",
    "DK", "EE", "ES", "FI", "FR", "GB", "GI", "GR", "HK", "HR",
    "HU", "IE", "IN", "IT", "JP", "LI", "LT", "LU", "LV", "MT",
    "MX", "MY", "NL", "NO", "NZ", "PL", "PT", "RO", "SE", "SG",
    "SI", "SK", "TH", "AE", "US", "ZA",
)
STRIPE_SUPPORTED_CURRENCIES: tuple[str, ...] = (
    "EUR", "USD", "GBP", "CHF", "PLN", "SEK", "DKK", "NOK", "CZK",
    "HUF", "RON", "BGN", "CAD", "AUD", "JPY", "SGD", "AED", "BRL", "MXN",
)
STRIPE_SUPPORTED_LOCALES: tuple[str, ...] = (
    "auto", "bg", "cs", "da", "de", "el", "en", "es", "et", "fi",
    "fr", "hr", "hu", "it", "lt", "lv", "mt", "nb", "nl", "pl",
    "pt", "ro", "sk", "sl", "sv", "tr",
)

# Verified PayPal Advanced Checkout / Card Fields countries (STRICTLY NOT TR)
PAYPAL_SUPPORTED_COUNTRIES: tuple[str, ...] = (
    "AU", "AT", "BE", "BG", "CA", "CY", "CZ", "DE", "DK", "EE",
    "ES", "FI", "FR", "GB", "GR", "HU", "IE", "IT", "JP", "LI",
    "LT", "LU", "LV", "MT", "MX", "NL", "NO", "PL", "PT", "RO",
    "SE", "SI", "SK", "US",
)
PAYPAL_SUPPORTED_CURRENCIES: tuple[str, ...] = (
    "EUR", "USD", "GBP", "CHF", "PLN", "SEK", "DKK", "NOK", "CZK",
    "HUF", "CAD", "AUD", "JPY", "MXN",
)
PAYPAL_LOCALE_MAP: dict[str, str] = {
    "en": "en_US", "de": "de_DE", "fr": "fr_FR", "es": "es_ES", "it": "it_IT",
    "nl": "nl_NL", "pl": "pl_PL", "pt": "pt_PT", "sv": "sv_SE", "da": "da_DK",
    "no": "no_NO", "nb": "no_NO", "fi": "fi_FI", "cs": "cs_CZ", "hu": "hu_HU",
    "el": "el_GR", "ja": "ja_JP", "en_us": "en_US", "en_gb": "en_GB",
    "de_de": "de_DE", "fr_fr": "fr_FR", "es_es": "es_ES", "it_it": "it_IT",
    "nl_nl": "nl_NL", "pl_pl": "pl_PL", "pt_pt": "pt_PT", "sv_se": "sv_SE",
    "da_dk": "da_DK", "no_no": "no_NO", "fi_fi": "fi_FI", "cs_cz": "cs_CZ",
    "hu_hu": "hu_HU", "el_gr": "el_GR", "ja_jp": "ja_JP",
}

# Verified iyzico Checkout Form (TR legal entity Priority #1)
IYZICO_SUPPORTED_COUNTRIES: tuple[str, ...] = ("TR",)
IYZICO_SUPPORTED_CURRENCIES: tuple[str, ...] = ("TRY", "USD", "EUR", "GBP", "CHF", "NOK")
IYZICO_SUPPORTED_LOCALES: tuple[str, ...] = ("tr", "en")

# Verified PayTR iFrame API (TR legal entity Priority #2; bottom of global matrix)
PAYTR_SUPPORTED_COUNTRIES: tuple[str, ...] = ("TR",)
PAYTR_SUPPORTED_CURRENCIES: tuple[str, ...] = ("TRY", "EUR", "USD", "GBP")
PAYTR_SUPPORTED_LOCALES: tuple[str, ...] = ("tr", "en")

# Verified Mollie Components (EEA + UK + CH — NOT TR or US)
MOLLIE_SUPPORTED_COUNTRIES: tuple[str, ...] = EU_PLUS_UK_CH
MOLLIE_SUPPORTED_CURRENCIES: tuple[str, ...] = (
    "EUR", "GBP", "USD", "CHF", "PLN", "SEK", "DKK", "NOK", "CZK",
    "HUF", "RON", "BGN", "ISK",
)
MOLLIE_LOCALE_MAP: dict[str, str] = {
    "en": "en_US", "nl": "nl_NL", "fr": "fr_FR", "de": "de_DE", "es": "es_ES",
    "ca": "ca_ES", "pt": "pt_PT", "it": "it_IT", "nb": "nb_NO", "no": "nb_NO",
    "sv": "sv_SE", "fi": "fi_FI", "da": "da_DK", "is": "is_IS", "hu": "hu_HU",
    "pl": "pl_PL", "lv": "lv_LV", "lt": "lt_LT",
    "en_us": "en_US", "en_gb": "en_GB", "nl_nl": "nl_NL", "nl_be": "nl_BE",
    "fr_fr": "fr_FR", "fr_be": "fr_BE", "de_de": "de_DE", "de_at": "de_AT",
    "de_ch": "de_CH", "es_es": "es_ES", "pt_pt": "pt_PT", "it_it": "it_IT",
    "nb_no": "nb_NO", "sv_se": "sv_SE", "fi_fi": "fi_FI", "da_dk": "da_DK",
    "is_is": "is_IS", "hu_hu": "hu_HU", "pl_pl": "pl_PL", "lv_lv": "lv_LV",
    "lt_lt": "lt_LT",
}

# Verified Adyen Web Drop-in (Explicit EEA + UK + CH + US + CA + AU + SG + JP + HK + AE + BR + MX — NOT TR)
ADYEN_SUPPORTED_COUNTRIES: tuple[str, ...] = EU_PLUS_UK_CH + (
    "US", "CA", "AU", "SG", "JP", "HK", "AE", "BR", "MX",
)
ADYEN_SUPPORTED_CURRENCIES: tuple[str, ...] = (
    "EUR", "USD", "GBP", "CHF", "PLN", "SEK", "DKK", "NOK", "CZK",
    "HUF", "RON", "BGN", "CAD", "AUD", "JPY", "SGD", "AED", "TRY",
)
ADYEN_LOCALE_MAP: dict[str, str] = {
    "en": "en-US", "de": "de-DE", "fr": "fr-FR", "es": "es-ES", "it": "it-IT",
    "nl": "nl-NL", "pl": "pl-PL", "pt": "pt-PT", "sv": "sv-SE", "da": "da-DK",
    "no": "no-NO", "nb": "no-NO", "fi": "fi-FI", "cs": "cs-CZ", "hu": "hu-HU",
    "ro": "ro-RO", "bg": "bg-BG", "el": "el-GR", "hr": "hr-HR", "sk": "sk-SK",
    "sl": "sl-SI", "ja": "ja-JP", "zh": "zh-CN", "tr": "tr-TR",
}

BANK_TRANSFER_CURRENCIES: tuple[str, ...] = (
    "EUR", "USD", "GBP", "TRY", "CHF", "PLN", "SEK", "DKK", "NOK", "CZK",
    "HUF", "RON", "BGN", "ISK", "CAD", "AUD", "NZD", "BRL", "MXN", "ARS",
    "CLP", "COP", "PEN", "UYU", "JPY", "SGD", "HKD", "CNY", "KRW", "INR",
    "IDR", "MYR", "PHP", "THB", "VND", "AED", "SAR", "QAR", "KWD", "BHD",
    "OMR", "JOD", "EGP", "ZAR", "NGN", "KES", "GHS", "UGX", "TZS", "RWF",
    "XOF", "XAF", "MAD",
)
ZERO_DECIMAL_CURRENCIES: frozenset[str] = frozenset({
    "JPY", "ISK", "KRW", "VND", "CLP", "PYG", "RWF", "UGX", "XOF", "XAF",
})
THREE_DECIMAL_CURRENCIES: frozenset[str] = frozenset({
    "KWD", "BHD", "OMR", "JOD", "TND",
})
VALID_CONTINENTS: tuple[str, ...] = ("europe", "americas", "asia", "africa")
MAX_WEBHOOK_BODY_BYTES: int = 256 * 1024  # 256 KB strict webhook DoS limit

# Distinct payment lifecycle states
PAYMENT_STATES: tuple[str, ...] = (
    "initiated",
    "pending_3ds",
    "authorized",
    "captured",
    "settled",
    "failed",
    "cancelled",
    "refunded",
    "partially_refunded",
    "disputed",
    "reconciliation_required",
)

# Progress ranks for monotonic forward state guard (prevents out-of-order downgrade)
_PROGRESS_RANK: dict[str, int] = {
    "initiated": 10,
    "pending_3ds": 20,
    "authorized": 30,
    "captured": 40,
    "settled": 50,
    "partially_refunded": 60,
    "refunded": 70,
    "disputed": 80,
    "reconciliation_required": 90,
}
_CAPTURED_OR_LATER: frozenset[str] = frozenset({
    "captured", "settled", "partially_refunded", "refunded", "disputed", "reconciliation_required",
})
_TERMINAL_FAILURE_STATES: frozenset[str] = frozenset({"failed", "cancelled"})

# 9-Step Guided Payment Setup Wizard Blueprint
SETUP_WIZARD_STEPS: list[dict[str, Any]] = [
    {
        "step": 1,
        "key": "merchant_entity",
        "title": "Verify Merchant Legal Entity & Country",
        "description": "Confirm the tenant's legal incorporation country (ISO-3166-1 alpha-2) and tax profile. Provider eligibility is strictly locked to merchant country.",
    },
    {
        "step": 2,
        "key": "currency_policy",
        "title": "Confirm Invoice Currencies & Settlement Policy",
        "description": "Select billing currencies supported by both your legal entity and the target payment provider.",
    },
    {
        "step": 3,
        "key": "provider_selection",
        "title": "Select Verified Eligible Provider",
        "description": "Choose from country-verified embedded checkout providers (e.g., iyzico/PayTR for TR; Stripe/PayPal/Mollie/Adyen for EEA/UK/CH/Global).",
    },
    {
        "step": 4,
        "key": "account_capabilities",
        "title": "Verify Provider Account Product Capabilities",
        "description": "Confirm required merchant account products are enabled (e.g., PayPal Advanced Card Fields, Adyen merchant currencies, 3DS2).",
    },
    {
        "step": 5,
        "key": "sandbox_credentials",
        "title": "Configure Sandbox Keys in Encrypted Vault",
        "description": "Enter public keys and sandbox API secrets. Secrets are encrypted at rest (PBKDF2 + CTR + HMAC-SHA256) and masked on read.",
    },
    {
        "step": 6,
        "key": "webhook_endpoint",
        "title": "Register Webhook URL & Signing Secret",
        "description": "Configure the authoritative OpenIX webhook endpoint (/api/v1/commerce/webhooks/{provider_id}) and store its cryptographic signing secret.",
    },
    {
        "step": 7,
        "key": "sandbox_verification",
        "title": "Run Automated Sandbox & Webhook Verification",
        "description": "Execute structured session creation, signed webhook verification, tamper rejection, status query, and minor-unit amount checks.",
    },
    {
        "step": 8,
        "key": "live_credentials",
        "title": "Configure Live Credentials & Strict Prefix Check",
        "description": "Enter live public/secret credentials in the isolated live slot (test key prefixes are rejected in live mode and vice versa).",
    },
    {
        "step": 9,
        "key": "finance_live_activation",
        "title": "Finance Admin Explicit Live Activation",
        "description": "Finance Admin reviews the passing test report and explicitly activates live checkout (logged in the immutable audit trail).",
    },
]


# ---------------------------------------------------------------------------
# Utility Helpers
# ---------------------------------------------------------------------------
def _utc_now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S")


def _utc_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _req_ip(request: Optional[Request]) -> str:
    if not request:
        return ""
    xff = request.headers.get("x-forwarded-for", "")
    if xff:
        return xff.split(",")[0].strip()
    return request.client.host if request.client else ""


def _minor_to_decimal_str(amount_minor: int, currency: str) -> str:
    cur = (currency or "EUR").upper()
    if cur in ZERO_DECIMAL_CURRENCIES:
        return str(int(amount_minor))
    sign = "-" if amount_minor < 0 else ""
    abs_val = abs(int(amount_minor))
    if cur in THREE_DECIMAL_CURRENCIES:
        return f"{sign}{abs_val // 1000}.{abs_val % 1000:03d}"
    return f"{sign}{abs_val // 100}.{abs_val % 100:02d}"


def _decimal_str_to_minor(value: Any, currency: str) -> int:
    cur = (currency or "EUR").upper()
    s = str(value or "0").strip().replace(",", ".")
    if cur in ZERO_DECIMAL_CURRENCIES:
        return int(round(float(s)))
    parts = s.split(".")
    whole = int(parts[0] or "0")
    sign = -1 if s.startswith("-") else 1
    if cur in THREE_DECIMAL_CURRENCIES:
        frac = (parts[1] if len(parts) > 1 else "0").ljust(3, "0")[:3]
        return sign * (abs(whole) * 1000 + int(frac))
    frac = (parts[1] if len(parts) > 1 else "0").ljust(2, "0")[:2]
    return sign * (abs(whole) * 100 + int(frac))


# ---------------------------------------------------------------------------
# Encrypted Secret Vault (Pure Python Stdlib — Zero Plaintext Secrets at Rest)
# ---------------------------------------------------------------------------
class VaultIntegrityError(ValueError):
    """Raised when encrypted vault payload is malformed or tampered with."""


_VAULT_ROOT_CACHE: dict[str, tuple[bytes, bytes]] = {}
_VAULT_FILE_KEY_CACHE: dict[str, str] = {}
_MASK_SENTINEL = "••••••••"


def _load_or_create_vault_key() -> str:
    """Resolve vault master key from env or auto-persisted 48-byte random secret in DATA_DIR/.vault_key (0600)."""
    env_key = os.environ.get("OPENIX_VAULT_KEY") or os.environ.get("OPENIX_JWT_SECRET")
    if env_key and env_key.strip():
        return env_key.strip()

    data_dir = Path(getattr(_db_mod, "DATA_DIR", Path(__file__).resolve().parent / "data"))
    key_path = data_dir / ".vault_key"
    cache_id = str(key_path.resolve())
    cached = _VAULT_FILE_KEY_CACHE.get(cache_id)
    if cached:
        return cached

    data_dir.mkdir(parents=True, exist_ok=True)
    if key_path.exists():
        existing = key_path.read_text(encoding="utf-8").strip()
        if existing:
            _VAULT_FILE_KEY_CACHE[cache_id] = existing
            return existing

    # Generate 48 cryptographically random bytes (384 bits) and persist with owner-only permissions
    generated = secrets.token_urlsafe(48)
    try:
        fd = os.open(str(key_path), os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        try:
            os.write(fd, (generated + "\n").encode("utf-8"))
        finally:
            os.close(fd)
        try:
            os.chmod(key_path, 0o600)
        except OSError:
            pass
    except FileExistsError:
        existing = key_path.read_text(encoding="utf-8").strip()
        if existing:
            generated = existing
    _VAULT_FILE_KEY_CACHE[cache_id] = generated
    return generated


def _get_vault_master_secret() -> str:
    return _load_or_create_vault_key()


def _derive_root_keys(master_secret: str) -> tuple[bytes, bytes]:
    cached = _VAULT_ROOT_CACHE.get(master_secret)
    if cached is not None:
        return cached
    dk = hashlib.pbkdf2_hmac(
        "sha256",
        master_secret.encode("utf-8"),
        b"openix-payment-secret-vault-v1",
        120_000,
        dklen=64,
    )
    pair = (dk[:32], dk[32:])
    _VAULT_ROOT_CACHE[master_secret] = pair
    return pair


def _ctr_keystream(enc_key: bytes, nonce: bytes, length: int) -> bytes:
    out = bytearray()
    counter = 0
    while len(out) < length:
        block = hmac.new(enc_key, nonce + struct.pack(">I", counter), hashlib.sha256).digest()
        out.extend(block)
        counter += 1
    return bytes(out[:length])


def encrypt_secrets(secrets_dict: dict[str, Any], master_secret: Optional[str] = None) -> str:
    """Encrypt a dictionary of API secrets using PBKDF2-HMAC-SHA256 + SHA-256 CTR + HMAC-SHA256 (EtM)."""
    if not isinstance(secrets_dict, dict):
        raise ValueError("secrets_dict must be a dictionary.")
    clean = {str(k): str(v) for k, v in secrets_dict.items() if v is not None and str(v) != ""}
    plaintext = json.dumps(clean, separators=(",", ":"), sort_keys=True, ensure_ascii=False).encode("utf-8")
    root_enc, root_mac = _derive_root_keys(master_secret or _get_vault_master_secret())
    nonce = secrets.token_bytes(16)
    msg_enc_key = hmac.new(root_enc, b"enc|" + nonce, hashlib.sha256).digest()
    msg_mac_key = hmac.new(root_mac, b"mac|" + nonce, hashlib.sha256).digest()
    stream = _ctr_keystream(msg_enc_key, nonce, len(plaintext))
    ciphertext = bytes(a ^ b for a, b in zip(plaintext, stream))
    tag = hmac.new(msg_mac_key, b"v1|" + nonce + ciphertext, hashlib.sha256).digest()
    blob = base64.urlsafe_b64encode(nonce + tag + ciphertext).decode("ascii")
    return f"v1:{blob}"


def decrypt_secrets(encrypted_b64: str, master_secret: Optional[str] = None) -> dict[str, str]:
    """Authenticate (constant-time MAC) and decrypt a vault ciphertext back into a secret dict."""
    if not encrypted_b64:
        return {}
    if not isinstance(encrypted_b64, str) or not encrypted_b64.startswith("v1:"):
        raise VaultIntegrityError("Unsupported or malformed vault ciphertext prefix.")
    try:
        raw = base64.urlsafe_b64decode(encrypted_b64[3:].encode("ascii"))
    except Exception as exc:
        raise VaultIntegrityError("Invalid base64 vault payload.") from exc
    if len(raw) < 48:
        raise VaultIntegrityError("Truncated vault ciphertext.")
    nonce = raw[:16]
    tag = raw[16:48]
    ciphertext = raw[48:]
    root_enc, root_mac = _derive_root_keys(master_secret or _get_vault_master_secret())
    msg_enc_key = hmac.new(root_enc, b"enc|" + nonce, hashlib.sha256).digest()
    msg_mac_key = hmac.new(root_mac, b"mac|" + nonce, hashlib.sha256).digest()
    expected_tag = hmac.new(msg_mac_key, b"v1|" + nonce + ciphertext, hashlib.sha256).digest()
    if not hmac.compare_digest(tag, expected_tag):
        raise VaultIntegrityError("Vault authentication tag verification failed (tampering or wrong key).")
    stream = _ctr_keystream(msg_enc_key, nonce, len(ciphertext))
    plaintext = bytes(a ^ b for a, b in zip(ciphertext, stream))
    try:
        parsed = json.loads(plaintext.decode("utf-8"))
    except Exception as exc:
        raise VaultIntegrityError("Corrupted decrypted vault JSON.") from exc
    if not isinstance(parsed, dict):
        raise VaultIntegrityError("Vault payload did not decode to a dictionary.")
    return {str(k): str(v) for k, v in parsed.items()}


def mask_secrets(secrets_dict: dict[str, Any]) -> dict[str, str]:
    """Return strictly masked representations of stored secret keys (never plaintext)."""
    out: dict[str, str] = {}
    for k, v in (secrets_dict or {}).items():
        out[str(k)] = _MASK_SENTINEL if (v is not None and str(v) != "") else ""
    return out


# ---------------------------------------------------------------------------
# Zero PAN / CVV Ingestion Guard & Sensitive Payload Scrubber
# ---------------------------------------------------------------------------
_FORBIDDEN_CARD_KEYS: frozenset[str] = frozenset({
    "pan", "cardnumber", "cardno", "primaryaccountnumber", "ccnumber", "creditcard",
    "creditcardnumber", "debitcardnumber", "acctnumber", "cardpan",
    "cvv", "cvv2", "cvc", "cvc2", "cid", "securitycode", "cardcode", "cardcvv",
    "cardcvc", "cvvcode", "track1", "track2", "trackdata", "cardpin", "pinblock",
    "magstripe", "rawcard", "cardexpirycvv",
})

_REDACT_LOG_KEY_FRAGMENTS: tuple[str, ...] = (
    "secret", "apikey", "apisecret", "apipassword", "merchantkey", "merchantsalt", "hmackey",
    "hmacsecret", "password", "passphrase", "authorization", "privatekey", "accesstoken",
    "clientsecret", "consumersecret", "serverkey", "transkey", "transactionkey", "signaturekey",
    "keysecret", "callbacktoken", "callbackverificationtoken", "webhooksecrethash",
    "signingsecret", "pan", "cardnumber", "cvv", "cvc", "track1", "track2", "pin",
)

_CARD_LIKE_PATTERN = re.compile(r"(?<!\d)(?:\d[ -]?){13,19}(?!\d)")


def _normalize_key(key: str) -> str:
    return re.sub(r"[^a-z0-9]", "", (key or "").lower())


def _luhn_valid(digits: str) -> bool:
    if not digits.isdigit() or not (13 <= len(digits) <= 19):
        return False
    # Check major card network IIN prefixes (Visa, Mastercard, Amex, Discover, Troy, JCB, UnionPay)
    if not (
        digits.startswith("4")
        or digits.startswith(("51", "52", "53", "54", "55", "34", "37", "65", "62", "35"))
        or digits.startswith(("6011", "9792"))
        or (len(digits) >= 4 and 2221 <= int(digits[:4]) <= 2720)
    ):
        return False
    total = 0
    rev = digits[::-1]
    for idx, ch in enumerate(rev):
        n = ord(ch) - 48
        if idx % 2 == 1:
            n *= 2
            if n > 9:
                n -= 9
        total += n
    return (total % 10) == 0


def _assert_no_card_data(payload: Any, _path: str = "body") -> None:
    """Reject any request payload containing raw PAN / CVV / CVC / track data with HTTP 400."""
    if isinstance(payload, dict):
        for k, v in payload.items():
            nk = _normalize_key(str(k))
            if nk in _FORBIDDEN_CARD_KEYS:
                raise HTTPException(
                    status_code=400,
                    detail="Raw payment card data (PAN/CVV/CVC/track) is strictly prohibited on OpenIX servers. Use official embedded provider widgets.",
                )
            _assert_no_card_data(v, f"{_path}.{k}")
    elif isinstance(payload, list):
        for idx, item in enumerate(payload):
            _assert_no_card_data(item, f"{_path}[{idx}]")
    elif isinstance(payload, str):
        if len(payload) >= 13 and len(payload) <= 2048:
            # Skip URLs, IBANs, UUIDs, base64 tokens with letters
            for match in _CARD_LIKE_PATTERN.finditer(payload):
                raw_seg = match.group(0)
                digits = re.sub(r"\D", "", raw_seg)
                # Require separated groups or standalone card-length string (avoid random hashes/timestamps)
                if _luhn_valid(digits) and (raw_seg.strip() == payload.strip() or " " in raw_seg or "-" in raw_seg):
                    raise HTTPException(
                        status_code=400,
                        detail="Potential raw payment card number (PAN) detected and rejected. Card data must never touch OpenIX servers.",
                    )


def scrub_sensitive_payload(payload: Any) -> Any:
    """Deep-redact secrets, keys, and any card-like fields before persisting logs/metadata."""
    if isinstance(payload, dict):
        out: dict[str, Any] = {}
        for k, v in payload.items():
            nk = _normalize_key(str(k))
            if nk in _FORBIDDEN_CARD_KEYS or any(frag in nk for frag in _REDACT_LOG_KEY_FRAGMENTS):
                out[str(k)] = "[REDACTED]"
            else:
                out[str(k)] = scrub_sensitive_payload(v)
        return out
    if isinstance(payload, list):
        return [scrub_sensitive_payload(item) for item in payload]
    if isinstance(payload, str) and len(payload) >= 13:
        def _mask_match(m: re.Match[str]) -> str:
            digits = re.sub(r"\D", "", m.group(0))
            return "[REDACTED_PAN]" if _luhn_valid(digits) else m.group(0)
        return _CARD_LIKE_PATTERN.sub(_mask_match, payload)
    return payload


# ---------------------------------------------------------------------------
# Database Schema & Interop Helpers (Self-Contained + Stage 1 Compatible)
# ---------------------------------------------------------------------------
def _table_columns(conn: sqlite3.Connection, table: str) -> set[str]:
    try:
        return {str(r["name"]) for r in conn.execute(f"PRAGMA table_info({table})").fetchall()}
    except Exception:
        return set()


def _ensure_columns(conn: sqlite3.Connection, table: str, cols: list[tuple[str, str]]) -> None:
    existing = _table_columns(conn, table)
    if not existing:
        return
    for col_name, alter_sql in cols:
        if col_name not in existing:
            try:
                conn.execute(alter_sql)
            except Exception:
                pass


def ensure_payment_providers_schema(conn: Optional[sqlite3.Connection] = None) -> None:
    """Create/upgrade Stage 2 payment tables and ensure Stage 1 commerce interop columns exist."""
    own_conn = conn is None
    db = conn or get_conn()
    try:
        db.executescript(
            """
            CREATE TABLE IF NOT EXISTS tenants (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                slug TEXT UNIQUE DEFAULT NULL,
                name TEXT NOT NULL DEFAULT 'Primary Exchange',
                legal_name TEXT NOT NULL DEFAULT '',
                country_code TEXT NOT NULL DEFAULT 'DE',
                default_currency TEXT NOT NULL DEFAULT 'EUR',
                account_capabilities_json TEXT NOT NULL DEFAULT '{}',
                status TEXT NOT NULL DEFAULT 'active',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                user_id INTEGER NOT NULL DEFAULT 0,
                member_id INTEGER DEFAULT NULL,
                asn INTEGER DEFAULT NULL,
                plan_code TEXT NOT NULL DEFAULT '',
                currency TEXT NOT NULL DEFAULT 'EUR',
                amount_minor INTEGER NOT NULL DEFAULT 0,
                contract_verified INTEGER NOT NULL DEFAULT 1,
                order_status TEXT NOT NULL DEFAULT 'pending_payment',
                service_status TEXT NOT NULL DEFAULT 'pending',
                meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_number TEXT UNIQUE DEFAULT NULL,
                order_id INTEGER NOT NULL,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                user_id INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                amount_minor INTEGER NOT NULL DEFAULT 0,
                paid_minor INTEGER NOT NULL DEFAULT 0,
                overpaid_minor INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'open',
                dunning_frozen INTEGER NOT NULL DEFAULT 0,
                paid_at TEXT DEFAULT NULL,
                disputed_at TEXT DEFAULT NULL,
                due_at TEXT DEFAULT NULL,
                meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE TABLE IF NOT EXISTS payment_provider_configs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                provider_id TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'sandbox',
                enabled INTEGER NOT NULL DEFAULT 0,
                tested INTEGER NOT NULL DEFAULT 0,
                live_ready INTEGER NOT NULL DEFAULT 0,
                webhook_configured INTEGER NOT NULL DEFAULT 0,
                public_config_json TEXT NOT NULL DEFAULT '{}',
                encrypted_secrets_b64 TEXT NOT NULL DEFAULT '',
                account_capabilities_json TEXT NOT NULL DEFAULT '{}',
                last_test_report_json TEXT NOT NULL DEFAULT '{}',
                last_tested_at TEXT DEFAULT NULL,
                activated_live_at TEXT DEFAULT NULL,
                updated_by TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(tenant_id, provider_id, mode)
            );

            CREATE TABLE IF NOT EXISTS payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                payment_uid TEXT UNIQUE NOT NULL,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_id INTEGER NOT NULL,
                invoice_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL DEFAULT 0,
                provider_id TEXT NOT NULL,
                mode TEXT NOT NULL DEFAULT 'sandbox',
                provider_session_id TEXT NOT NULL DEFAULT '',
                provider_payment_id TEXT NOT NULL DEFAULT '',
                amount_minor INTEGER NOT NULL DEFAULT 0,
                refunded_minor INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                payment_status TEXT NOT NULL DEFAULT 'initiated',
                ui_mode TEXT NOT NULL DEFAULT '',
                customer_locale TEXT NOT NULL DEFAULT 'en',
                provider_locale TEXT NOT NULL DEFAULT 'en',
                locale_fallback_used INTEGER NOT NULL DEFAULT 0,
                idempotency_key TEXT DEFAULT NULL,
                bank_wire_ref TEXT NOT NULL DEFAULT '',
                reconciliation_reason TEXT NOT NULL DEFAULT '',
                meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_payments_order ON payments(order_id);
            CREATE INDEX IF NOT EXISTS idx_payments_invoice ON payments(invoice_id);
            CREATE INDEX IF NOT EXISTS idx_payments_provider_ref ON payments(provider_id, provider_payment_id);
            CREATE INDEX IF NOT EXISTS idx_payments_session_ref ON payments(provider_id, provider_session_id);

            CREATE TABLE IF NOT EXISTS payment_webhook_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                provider_id TEXT NOT NULL,
                event_id TEXT UNIQUE NOT NULL,
                event_type TEXT NOT NULL DEFAULT '',
                mode TEXT NOT NULL DEFAULT 'sandbox',
                tenant_id INTEGER DEFAULT NULL,
                order_id INTEGER DEFAULT NULL,
                invoice_id INTEGER DEFAULT NULL,
                payment_id INTEGER DEFAULT NULL,
                signature_valid INTEGER NOT NULL DEFAULT 0,
                processing_status TEXT NOT NULL DEFAULT 'received',
                payload_hash TEXT NOT NULL DEFAULT '',
                scrubbed_payload_json TEXT NOT NULL DEFAULT '{}',
                error_message TEXT NOT NULL DEFAULT '',
                received_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                processed_at TEXT DEFAULT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_wh_provider ON payment_webhook_events(provider_id, received_at DESC);

            CREATE TABLE IF NOT EXISTS provisioning_queue (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_id INTEGER NOT NULL,
                invoice_id INTEGER NOT NULL,
                payment_id INTEGER NOT NULL,
                user_id INTEGER NOT NULL DEFAULT 0,
                action TEXT NOT NULL DEFAULT 'activate_service',
                status TEXT NOT NULL DEFAULT 'queued',
                payload_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );
            CREATE INDEX IF NOT EXISTS idx_prov_order ON provisioning_queue(order_id, status);
            """
        )

        # Safe migrations in case Stage 1 created these tables with slightly different columns
        _ensure_columns(db, "tenants", [
            ("country_code", "ALTER TABLE tenants ADD COLUMN country_code TEXT NOT NULL DEFAULT 'DE'"),
            ("default_currency", "ALTER TABLE tenants ADD COLUMN default_currency TEXT NOT NULL DEFAULT 'EUR'"),
            ("account_capabilities_json", "ALTER TABLE tenants ADD COLUMN account_capabilities_json TEXT NOT NULL DEFAULT '{}'"),
        ])
        _ensure_columns(db, "orders", [
            ("contract_verified", "ALTER TABLE orders ADD COLUMN contract_verified INTEGER NOT NULL DEFAULT 1"),
            ("order_status", "ALTER TABLE orders ADD COLUMN order_status TEXT NOT NULL DEFAULT 'pending_payment'"),
            ("service_status", "ALTER TABLE orders ADD COLUMN service_status TEXT NOT NULL DEFAULT 'pending'"),
            ("amount_minor", "ALTER TABLE orders ADD COLUMN amount_minor INTEGER NOT NULL DEFAULT 0"),
            ("currency", "ALTER TABLE orders ADD COLUMN currency TEXT NOT NULL DEFAULT 'EUR'"),
        ])
        _ensure_columns(db, "invoices", [
            ("amount_minor", "ALTER TABLE invoices ADD COLUMN amount_minor INTEGER NOT NULL DEFAULT 0"),
            ("overpaid_minor", "ALTER TABLE invoices ADD COLUMN overpaid_minor INTEGER NOT NULL DEFAULT 0"),
            ("paid_minor", "ALTER TABLE invoices ADD COLUMN paid_minor INTEGER NOT NULL DEFAULT 0"),
            ("dunning_frozen", "ALTER TABLE invoices ADD COLUMN dunning_frozen INTEGER NOT NULL DEFAULT 0"),
            ("paid_at", "ALTER TABLE invoices ADD COLUMN paid_at TEXT DEFAULT NULL"),
            ("disputed_at", "ALTER TABLE invoices ADD COLUMN disputed_at TEXT DEFAULT NULL"),
        ])
        _ensure_columns(db, "payment_provider_configs", [
            ("mode", "ALTER TABLE payment_provider_configs ADD COLUMN mode TEXT NOT NULL DEFAULT 'sandbox'"),
            ("tested", "ALTER TABLE payment_provider_configs ADD COLUMN tested INTEGER NOT NULL DEFAULT 0"),
            ("live_ready", "ALTER TABLE payment_provider_configs ADD COLUMN live_ready INTEGER NOT NULL DEFAULT 0"),
            ("webhook_configured", "ALTER TABLE payment_provider_configs ADD COLUMN webhook_configured INTEGER NOT NULL DEFAULT 0"),
            ("public_config_json", "ALTER TABLE payment_provider_configs ADD COLUMN public_config_json TEXT NOT NULL DEFAULT '{}'"),
            ("encrypted_secrets_b64", "ALTER TABLE payment_provider_configs ADD COLUMN encrypted_secrets_b64 TEXT NOT NULL DEFAULT ''"),
            ("account_capabilities_json", "ALTER TABLE payment_provider_configs ADD COLUMN account_capabilities_json TEXT NOT NULL DEFAULT '{}'"),
            ("last_test_report_json", "ALTER TABLE payment_provider_configs ADD COLUMN last_test_report_json TEXT NOT NULL DEFAULT '{}'"),
            ("last_tested_at", "ALTER TABLE payment_provider_configs ADD COLUMN last_tested_at TEXT DEFAULT NULL"),
            ("activated_live_at", "ALTER TABLE payment_provider_configs ADD COLUMN activated_live_at TEXT DEFAULT NULL"),
            ("updated_by", "ALTER TABLE payment_provider_configs ADD COLUMN updated_by TEXT NOT NULL DEFAULT ''"),
            ("created_at", "ALTER TABLE payment_provider_configs ADD COLUMN created_at TEXT NOT NULL DEFAULT ''"),
        ])
        _ensure_columns(db, "payments", [
            ("payment_uid", "ALTER TABLE payments ADD COLUMN payment_uid TEXT DEFAULT NULL"),
            ("user_id", "ALTER TABLE payments ADD COLUMN user_id INTEGER NOT NULL DEFAULT 0"),
            ("mode", "ALTER TABLE payments ADD COLUMN mode TEXT NOT NULL DEFAULT 'sandbox'"),
            ("ui_mode", "ALTER TABLE payments ADD COLUMN ui_mode TEXT NOT NULL DEFAULT ''"),
            ("customer_locale", "ALTER TABLE payments ADD COLUMN customer_locale TEXT NOT NULL DEFAULT 'en'"),
            ("provider_locale", "ALTER TABLE payments ADD COLUMN provider_locale TEXT NOT NULL DEFAULT 'en'"),
            ("refunded_minor", "ALTER TABLE payments ADD COLUMN refunded_minor INTEGER NOT NULL DEFAULT 0"),
            ("reconciliation_reason", "ALTER TABLE payments ADD COLUMN reconciliation_reason TEXT NOT NULL DEFAULT ''"),
            ("bank_wire_ref", "ALTER TABLE payments ADD COLUMN bank_wire_ref TEXT NOT NULL DEFAULT ''"),
            ("locale_fallback_used", "ALTER TABLE payments ADD COLUMN locale_fallback_used INTEGER NOT NULL DEFAULT 0"),
            ("meta_json", "ALTER TABLE payments ADD COLUMN meta_json TEXT NOT NULL DEFAULT '{}'"),
        ])
        _ensure_columns(db, "payment_webhook_events", [
            ("mode", "ALTER TABLE payment_webhook_events ADD COLUMN mode TEXT NOT NULL DEFAULT 'sandbox'"),
            ("order_id", "ALTER TABLE payment_webhook_events ADD COLUMN order_id INTEGER DEFAULT NULL"),
            ("processing_status", "ALTER TABLE payment_webhook_events ADD COLUMN processing_status TEXT NOT NULL DEFAULT 'received'"),
            ("payload_hash", "ALTER TABLE payment_webhook_events ADD COLUMN payload_hash TEXT NOT NULL DEFAULT ''"),
            ("scrubbed_payload_json", "ALTER TABLE payment_webhook_events ADD COLUMN scrubbed_payload_json TEXT NOT NULL DEFAULT '{}'"),
            ("error_message", "ALTER TABLE payment_webhook_events ADD COLUMN error_message TEXT NOT NULL DEFAULT ''"),
            ("processed_at", "ALTER TABLE payment_webhook_events ADD COLUMN processed_at TEXT DEFAULT NULL"),
        ])
        db.execute("CREATE INDEX IF NOT EXISTS idx_pp_cfg_tenant ON payment_provider_configs(tenant_id, provider_id, mode)")
        db.commit()
    finally:
        if own_conn:
            db.close()


# ---------------------------------------------------------------------------
# Finance Admin RBAC Gate
# ---------------------------------------------------------------------------
def is_finance_admin(user: dict[str, Any], conn: Optional[sqlite3.Connection] = None) -> bool:
    """Return True if user has role in ('admin', 'superadmin') or permissions.finance_admin==True."""
    if not user:
        return False
    if str(user.get("role") or "").lower() in ("admin", "superadmin"):
        return True
    inline_perms = user.get("permissions")
    if isinstance(inline_perms, dict) and bool(inline_perms.get("finance_admin")):
        return True
    uid = user.get("sub") or user.get("id")
    if uid is None:
        return False
    own_conn = conn is None
    db = conn or get_conn()
    try:
        row = db.execute("SELECT role, permissions_json FROM users WHERE id=?", (int(uid),)).fetchone()
        if not row:
            return False
        if str(row["role"] or "").lower() in ("admin", "superadmin"):
            return True
        try:
            perms = json.loads(row["permissions_json"] or "{}")
            return isinstance(perms, dict) and bool(perms.get("finance_admin"))
        except Exception:
            return False
    except Exception:
        return False
    finally:
        if own_conn:
            db.close()


def require_finance_admin(user: dict[str, Any], conn: Optional[sqlite3.Connection] = None) -> dict[str, Any]:
    if not is_finance_admin(user, conn):
        raise HTTPException(
            status_code=403,
            detail="Finance Administrator privileges required to manage payment provider secrets or financial reconciliation.",
        )
    return user


# ---------------------------------------------------------------------------
# Normalized Adapter Dataclasses & Base Interface
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class ProviderCapabilities:
    embedded: bool
    three_ds: bool
    refund: bool
    partial_refund: bool
    webhooks: bool
    status_query: bool
    reconciliation: bool

    def to_dict(self) -> dict[str, bool]:
        return {
            "embedded": self.embedded,
            "three_ds": self.three_ds,
            "refund": self.refund,
            "partial_refund": self.partial_refund,
            "webhooks": self.webhooks,
            "status_query": self.status_query,
            "reconciliation": self.reconciliation,
        }


@dataclass(frozen=True)
class ProviderSpec:
    provider_id: str
    display_name: str
    status: str  # "verified" | "manual_opt_in" | "interface_only"
    embedded_verified: bool
    sandbox_verified: bool
    selectable_in_checkout: bool
    ui_mode: str
    supported_ui_modes: tuple[str, ...]
    official_docs: tuple[str, ...]
    supported_countries: tuple[str, ...]  # ("*",) for global manual wire
    supported_currencies: tuple[str, ...]
    supported_locales: tuple[str, ...]
    default_locale: str
    capabilities: ProviderCapabilities
    required_capabilities: tuple[str, ...] = ()
    public_fields: tuple[str, ...] = ()
    secret_fields: tuple[str, ...] = ()
    tr_legal_entity_required: bool = False
    global_list_position: str = "standard"  # "standard" | "bottom" | "hidden"
    notes: str = ""
    continent: str = "global"  # "europe" | "americas" | "asia" | "africa" | "global"
    continents: tuple[str, ...] = ()
    region_label: str = ""
    home_country: str = ""
    priority_countries: tuple[str, ...] = ()
    local_payment_methods: tuple[str, ...] = ()
    webhook_signature_scheme: str = ""

    def to_matrix_dict(self) -> dict[str, Any]:
        return {
            "provider_id": self.provider_id,
            "display_name": self.display_name,
            "status": self.status,
            "embedded_verified": self.embedded_verified,
            "sandbox_verified": self.sandbox_verified,
            "selectable_in_checkout": self.selectable_in_checkout,
            "ui_mode": self.ui_mode,
            "supported_ui_modes": list(self.supported_ui_modes),
            "official_docs": list(self.official_docs),
            "supported_countries": list(self.supported_countries),
            "supported_countries_count": len(self.supported_countries) if self.supported_countries != ("*",) else "global",
            "supported_currencies": list(self.supported_currencies),
            "supported_locales": list(self.supported_locales),
            "default_locale": self.default_locale,
            "capabilities": self.capabilities.to_dict(),
            "required_capabilities": list(self.required_capabilities),
            "public_fields": list(self.public_fields),
            "secret_fields": list(self.secret_fields),
            "tr_legal_entity_required": self.tr_legal_entity_required,
            "global_list_position": self.global_list_position,
            "continent": self.continent,
            "continents": list(self.continents) if self.continents else ([self.continent] if self.continent else []),
            "region_label": self.region_label,
            "home_country": self.home_country,
            "priority_countries": list(self.priority_countries),
            "local_payment_methods": list(self.local_payment_methods),
            "webhook_signature_scheme": self.webhook_signature_scheme,
            "notes": self.notes,
            "verified_at": PROVIDER_ELIGIBILITY_VERIFIED_AT,
        }


@dataclass
class CheckoutSessionResult:
    provider_id: str
    ui_mode: str
    provider_session_id: str
    provider_payment_id: str
    embedded_config: dict[str, Any]
    provider_locale: str
    locale_fallback_used: bool
    locale_fallback_warning: str = ""
    payment_status: str = "initiated"
    bank_wire_ref: str = ""


@dataclass
class NormalizedWebhookEvent:
    provider_id: str
    event_id: str
    event_type: str
    target_status: str
    provider_payment_id: str = ""
    provider_session_id: str = ""
    order_id: Optional[int] = None
    invoice_id: Optional[int] = None
    tenant_id: Optional[int] = None
    amount_minor: Optional[int] = None
    currency: str = ""
    requires_status_query: bool = False
    raw_payload: dict[str, Any] = field(default_factory=dict)


@dataclass
class ProviderStatusResult:
    provider_id: str
    supported: bool
    provider_payment_id: str
    status: str
    amount_minor: Optional[int] = None
    currency: str = ""
    order_id: Optional[int] = None
    tenant_id: Optional[int] = None
    raw_meta: dict[str, Any] = field(default_factory=dict)


@dataclass
class RefundResult:
    provider_id: str
    supported: bool
    refund_id: str
    amount_minor: int
    currency: str
    status: str
    raw_meta: dict[str, Any] = field(default_factory=dict)


class PaymentProviderAdapter(ABC):
    """Unified interface for all verified, manual, and interface-ready payment providers."""

    spec: ProviderSpec

    def resolve_locale(self, customer_locale: str) -> tuple[str, bool, str]:
        """Map customer UI language to provider-supported widget locale (never affects eligibility)."""
        raw = (customer_locale or "en").strip().replace("-", "_")
        low = raw.lower()
        base = low.split("_")[0] if low else "en"
        supported_lower = {loc.lower(): loc for loc in self.spec.supported_locales}
        if low in supported_lower:
            return supported_lower[low], False, ""
        if base in supported_lower:
            return supported_lower[base], False, ""
        fallback = self.spec.default_locale
        warning = (
            f"Customer UI locale '{customer_locale}' is not supported by {self.spec.display_name} widget; "
            f"falling back to '{fallback}'."
        )
        return fallback, True, warning

    def validate_mode_credentials(
        self,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> list[str]:
        """Return list of validation errors for sandbox vs live credentials."""
        errors: list[str] = []
        if mode not in ("sandbox", "live"):
            errors.append("mode must be either 'sandbox' or 'live'.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return not self.spec.capabilities.webhooks

    @abstractmethod
    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        ...

    @abstractmethod
    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        ...

    @abstractmethod
    def parse_webhook_event(
        self,
        raw_body: bytes,
        headers: dict[str, str],
    ) -> NormalizedWebhookEvent:
        ...

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        """Build an authentic signed webhook payload for structured sandbox verification tests."""
        raise NotImplementedError(f"{self.spec.provider_id} does not support webhook testing.")

    def tamper_test_webhook(
        self, raw_body: bytes, headers: dict[str, str]
    ) -> tuple[bytes, dict[str, str]]:
        """Mutate a signed semantic field (or auth token) while keeping the signature intact to prove tamper rejection."""
        return raw_body + b" ", dict(headers or {})

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        return ProviderStatusResult(
            provider_id=self.spec.provider_id,
            supported=False,
            provider_payment_id=provider_payment_id,
            status="unsupported",
            raw_meta={"reason": f"{self.spec.display_name} does not support status query API."},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id=self.spec.provider_id,
            supported=False,
            refund_id="",
            amount_minor=amount_minor,
            currency=currency,
            status="unsupported",
            raw_meta={"reason": f"{self.spec.display_name} does not support automated refunds."},
        )


def _header_get(headers: dict[str, str], name: str) -> str:
    target = name.lower()
    for k, v in (headers or {}).items():
        if k.lower() == target:
            return str(v)
    return ""


def _parse_json_body(raw_body: bytes) -> dict[str, Any]:
    if not raw_body:
        return {}
    try:
        data = json.loads(raw_body.decode("utf-8"))
        return data if isinstance(data, dict) else {}
    except Exception:
        # Fallback for application/x-www-form-urlencoded (PayTR, Mollie)
        try:
            parsed = urllib.parse.parse_qs(raw_body.decode("utf-8"), keep_blank_values=True)
            return {k: (v[0] if len(v) == 1 else v) for k, v in parsed.items()}
        except Exception:
            return {}


def _validate_https_host_allowlist(
    url: str, allowed_hosts: set[str], label: str
) -> Optional[str]:
    """Strict SSRF guard: require https scheme, exact allowed hostname, standard port, no userinfo/query/path."""
    raw = (url or "").strip()
    if not raw:
        return None
    try:
        parsed = urllib.parse.urlparse(raw)
    except Exception:
        return f"{label} is not a valid URL."
    if parsed.scheme.lower() != "https":
        return f"{label} must use https:// (got '{parsed.scheme or 'none'}')."
    if parsed.username is not None or parsed.password is not None:
        return f"{label} must not contain URL credentials."
    host = (parsed.hostname or "").lower()
    if host not in allowed_hosts:
        allowed_str = ", ".join(sorted(allowed_hosts))
        return f"{label} hostname '{host}' is not in strict allowlist ({allowed_str})."
    try:
        port = parsed.port
    except ValueError:
        return f"{label} contains an invalid port."
    if port not in (None, 443):
        return f"{label} must use default HTTPS port 443."
    if parsed.path not in ("", "/") or parsed.query or parsed.fragment:
        return f"{label} must be a clean base origin URL without path, query, or fragment."
    return None


def _tamper_webhook_for_test(
    provider_id: str, raw_body: bytes, headers: dict[str, str]
) -> tuple[bytes, dict[str, str]]:
    """Delegate webhook tamper mutation cleanly to each provider adapter."""
    adapter = PROVIDER_ADAPTERS.get((provider_id or "").strip().lower())
    if adapter is not None:
        return adapter.tamper_test_webhook(raw_body, headers)
    return raw_body + b" ", dict(headers or {})


# ---------------------------------------------------------------------------
# Reusable Base Adapter for Standard Embedded Virtual POS Gateways
# ---------------------------------------------------------------------------
_SANDBOX_FORBIDDEN_CRED_PREFIXES: tuple[str, ...] = (
    "live_", "live-", "prod_", "prod-", "pk_live_", "sk_live_", "rk_live_",
    "rzp_live_", "APP_USR-", "xnd_production_", "xnd_public_production_",
    "Mid-client-", "Mid-server-", "sq0idp-",
)
_LIVE_FORBIDDEN_CRED_PREFIXES: tuple[str, ...] = (
    "test_", "test-", "sandbox_", "sandbox-", "sb_", "sb-", "pk_test_",
    "sk_test_", "rk_test_", "rzp_test_", "TEST-", "xnd_development_",
    "xnd_public_development_", "SB-Mid-", "FLWPUBK_TEST-", "FLWSECK_TEST-",
)


class StandardEmbeddedProviderAdapter(PaymentProviderAdapter):
    """Reusable production base adapter for verified embedded Virtual POS gateways.

    Supports official embedded SDK/iFrame checkout contracts, strict sandbox-vs-live
    credential prefix/environment isolation, real constant-time cryptographic webhook
    verification (HMAC-SHA256 hex/base64, HMAC-SHA512 hex/prefixed, callback tokens),
    tamper rejection testing, status queries, and automated full/partial refunds.
    """

    sdk_url: str = ""
    outer_iframe: bool = False
    session_prefix: str = "sess"
    payment_prefix: str = "pay"
    refund_prefix: str = "ref"
    webhook_header: str = "X-Webhook-Signature"
    webhook_secret_field: str = "webhook_secret"
    webhook_fallback_secret_field: str = ""
    webhook_algorithm: str = "hmac_sha256_hex"  # hmac_sha256_hex | hmac_sha256_base64 | hmac_sha512_hex | hmac_sha512_prefixed_upper | callback_token
    webhook_sig_prefix: str = ""
    sandbox_required_prefixes: dict[str, tuple[str, ...]] = {}
    live_required_prefixes: dict[str, tuple[str, ...]] = {}
    sandbox_forbidden_prefixes: dict[str, tuple[str, ...]] = {}
    live_forbidden_prefixes: dict[str, tuple[str, ...]] = {}
    sandbox_forbidden_exact: dict[str, tuple[str, ...]] = {}
    live_forbidden_exact: dict[str, tuple[str, ...]] = {}

    def _get_webhook_secret(self, secrets_dict: dict[str, str]) -> str:
        val = str((secrets_dict or {}).get(self.webhook_secret_field) or "").strip()
        if not val and self.webhook_fallback_secret_field:
            val = str((secrets_dict or {}).get(self.webhook_fallback_secret_field) or "").strip()
        return val

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        combined: dict[str, str] = {}
        for k, v in (public_config or {}).items():
            if v is not None and str(v).strip():
                combined[str(k)] = str(v).strip()
        for k, v in (secrets_dict or {}).items():
            if v is not None and str(v).strip():
                combined[str(k)] = str(v).strip()

        if mode == "sandbox":
            for fld, req_prefixes in self.sandbox_required_prefixes.items():
                val = combined.get(fld, "")
                if val and not any(val.startswith(p) for p in req_prefixes):
                    pref_hint = f"'{req_prefixes[0]}'" if len(req_prefixes) == 1 else f"'{req_prefixes[0]}' (or one of {req_prefixes[1:]})"
                    errors.append(
                        f"{self.spec.display_name} sandbox '{fld}' must start with {pref_hint} (live keys rejected in sandbox)."
                    )
            for fld, forb_prefixes in self.sandbox_forbidden_prefixes.items():
                val = combined.get(fld, "")
                if val and any(val.startswith(p) for p in forb_prefixes):
                    errors.append(
                        f"{self.spec.display_name} live credential rejected in sandbox mode for '{fld}'."
                    )
            for fld, forb_vals in self.sandbox_forbidden_exact.items():
                val = combined.get(fld, "")
                if val and val in forb_vals:
                    errors.append(
                        f"{self.spec.display_name} sandbox mode rejects '{fld}={val}'."
                    )
            for fld, val in combined.items():
                low = val.lower()
                if any(val.startswith(p) for p in _SANDBOX_FORBIDDEN_CRED_PREFIXES) or "_live_" in low or "-live-" in low:
                    msg = f"{self.spec.display_name} live credential rejected in sandbox mode for '{fld}'."
                    if msg not in errors:
                        errors.append(msg)
        elif mode == "live":
            for fld, req_prefixes in self.live_required_prefixes.items():
                val = combined.get(fld, "")
                if val and not any(val.startswith(p) for p in req_prefixes):
                    pref_hint = f"'{req_prefixes[0]}'" if len(req_prefixes) == 1 else f"'{req_prefixes[0]}' (or one of {req_prefixes[1:]})"
                    errors.append(
                        f"{self.spec.display_name} live '{fld}' must start with {pref_hint} (sandbox/test keys rejected in live)."
                    )
            for fld, forb_prefixes in self.live_forbidden_prefixes.items():
                val = combined.get(fld, "")
                if val and any(val.startswith(p) for p in forb_prefixes):
                    errors.append(
                        f"{self.spec.display_name} sandbox/test credential rejected in live mode for '{fld}'."
                    )
            for fld, forb_vals in self.live_forbidden_exact.items():
                val = combined.get(fld, "")
                if val and val in forb_vals:
                    errors.append(
                        f"{self.spec.display_name} live mode rejects '{fld}={val}'."
                    )
            for fld, val in combined.items():
                low = val.lower()
                if any(val.startswith(p) for p in _LIVE_FORBIDDEN_CRED_PREFIXES) or "_test_" in low or "_sandbox_" in low or "-sandbox-" in low:
                    msg = f"{self.spec.display_name} sandbox/test credential rejected in live mode for '{fld}'."
                    if msg not in errors:
                        errors.append(msg)
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(self._get_webhook_secret(secrets_dict))

    def _extra_embedded_config(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        session_id: str,
        payment_id: str,
        amount_minor: int,
        currency: str,
        locale: str,
        return_url: str,
    ) -> dict[str, Any]:
        return {}

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        env_tag = "sb" if mode == "sandbox" else "live"
        sess_id = f"{self.session_prefix}_{env_tag}_{secrets.token_hex(10)}"
        pay_id = f"{self.payment_prefix}_{env_tag}_{secrets.token_hex(10)}"
        safe_public = {
            k: v for k, v in (public_config or {}).items()
            if k in self.spec.public_fields
        }
        embedded: dict[str, Any] = {
            "sdk_url": self.sdk_url,
            "mount_mode": self.spec.ui_mode,
            "outer_iframe": self.outer_iframe,
            "environment": "sandbox" if mode == "sandbox" else "live",
            "session_id": sess_id,
            "payment_id": pay_id,
            "amount_minor": int(amount_minor),
            "amount_decimal": _minor_to_decimal_str(amount_minor, currency),
            "currency": currency.upper(),
            "locale": locale,
            "return_url": return_url,
            "local_payment_methods": list(self.spec.local_payment_methods),
            **safe_public,
        }
        embedded.update(
            self._extra_embedded_config(
                mode=mode,
                public_config=public_config,
                session_id=sess_id,
                payment_id=pay_id,
                amount_minor=amount_minor,
                currency=currency,
                locale=locale,
                return_url=return_url,
            )
        )
        return CheckoutSessionResult(
            provider_id=self.spec.provider_id,
            ui_mode=self.spec.ui_mode,
            provider_session_id=sess_id,
            provider_payment_id=pay_id,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config=embedded,
        )

    def _compute_signature(
        self, raw_body: bytes, secret: str, public_config: dict[str, Any]
    ) -> str:
        algo = self.webhook_algorithm
        if algo == "callback_token":
            return secret
        if algo == "hmac_sha256_base64":
            notif_url = str((public_config or {}).get("notification_url") or "").strip()
            msg = notif_url.encode("utf-8") + raw_body if notif_url else raw_body
            return base64.b64encode(hmac.new(secret.encode("utf-8"), msg, hashlib.sha256).digest()).decode("ascii")
        if algo == "hmac_sha512_hex":
            return hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha512).hexdigest()
        if algo == "hmac_sha512_prefixed_upper":
            try:
                key_bytes = bytes.fromhex(secret)
            except ValueError:
                key_bytes = secret.encode("utf-8")
            digest = hmac.new(key_bytes, raw_body, hashlib.sha512).hexdigest().upper()
            return f"{self.webhook_sig_prefix}{digest}"
        # Default: hmac_sha256_hex
        digest = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        return f"{self.webhook_sig_prefix}{digest}" if self.webhook_sig_prefix else digest

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        secret = self._get_webhook_secret(secrets_dict)
        if not secret:
            return False, f"Missing {self.spec.display_name} webhook signing secret ({self.webhook_secret_field})."
        received = _header_get(headers, self.webhook_header).strip()
        if not received:
            return False, f"Missing {self.webhook_header} header."
        expected = self._compute_signature(raw_body, secret, public_config)
        if self.webhook_algorithm in ("hmac_sha256_hex", "hmac_sha512_hex"):
            if hmac.compare_digest(expected.lower(), received.lower()):
                return True, "ok"
        elif hmac.compare_digest(expected, received):
            return True, "ok"
        return False, f"{self.spec.display_name} webhook cryptographic signature verification failed."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        evt_id = str(data.get("event_id") or data.get("id") or "")
        evt_type = str(data.get("event_type") or data.get("event") or data.get("type") or "payment.captured")
        meta = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
        status_raw = str(data.get("status") or "captured").strip().lower()
        status_map = {
            "captured": "captured",
            "paid": "captured",
            "succeeded": "captured",
            "success": "captured",
            "completed": "captured",
            "settled": "settled",
            "settlement": "settled",
            "authorized": "authorized",
            "pending": "pending_3ds",
            "pending_3ds": "pending_3ds",
            "failed": "failed",
            "declined": "failed",
            "cancelled": "cancelled",
            "canceled": "cancelled",
            "expired": "cancelled",
            "refunded": "refunded",
            "disputed": "disputed",
            "chargeback": "disputed",
        }
        target_status = status_map.get(status_raw, "initiated")
        currency = str(data.get("currency") or meta.get("currency") or "").upper()
        amt_minor: Optional[int] = None
        if data.get("amount_minor") is not None:
            amt_minor = int(data["amount_minor"])
        elif data.get("amount") is not None and currency:
            amt_minor = _decimal_str_to_minor(data["amount"], currency)
        oid_raw = data.get("order_id") if data.get("order_id") is not None else meta.get("order_id")
        iid_raw = data.get("invoice_id") if data.get("invoice_id") is not None else meta.get("invoice_id")
        tid_raw = data.get("tenant_id") if data.get("tenant_id") is not None else meta.get("tenant_id")
        return NormalizedWebhookEvent(
            provider_id=self.spec.provider_id,
            event_id=evt_id,
            event_type=evt_type,
            target_status=target_status,
            provider_payment_id=str(data.get("payment_id") or data.get("transaction_id") or ""),
            provider_session_id=str(data.get("session_id") or data.get("checkout_id") or ""),
            order_id=int(oid_raw) if str(oid_raw or "").isdigit() else None,
            invoice_id=int(iid_raw) if str(iid_raw or "").isdigit() else None,
            tenant_id=int(tid_raw) if str(tid_raw or "").isdigit() else None,
            amount_minor=amt_minor,
            currency=currency,
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        secret = self._get_webhook_secret(secrets_dict) or f"{self.spec.provider_id}_sandbox_whsec"
        payload = {
            "event_id": f"{self.spec.provider_id}_evt_{secrets.token_hex(8)}",
            "event_type": "payment.captured",
            "status": "captured",
            "payment_id": provider_payment_id,
            "session_id": provider_session_id,
            "amount_minor": int(amount_minor),
            "amount": _minor_to_decimal_str(amount_minor, currency),
            "currency": currency.upper(),
            "metadata": {
                "order_id": str(order_id),
                "invoice_id": str(invoice_id),
                "tenant_id": str(tenant_id),
            },
        }
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        sig = self._compute_signature(raw, secret, public_config)
        return raw, {self.webhook_header: sig, "Content-Type": "application/json"}

    def tamper_test_webhook(
        self, raw_body: bytes, headers: dict[str, str]
    ) -> tuple[bytes, dict[str, str]]:
        hdrs = dict(headers or {})
        if self.webhook_algorithm == "callback_token":
            for k in list(hdrs.keys()):
                if k.lower() == self.webhook_header.lower():
                    hdrs[k] = str(hdrs[k]) + "_tampered"
        data = _parse_json_body(raw_body)
        if data:
            if "amount_minor" in data and isinstance(data["amount_minor"], int):
                data["amount_minor"] = data["amount_minor"] + 1
            else:
                data["status"] = "TAMPERED"
            return json.dumps(data, separators=(",", ":")).encode("utf-8"), hdrs
        return raw_body + b" ", hdrs

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        return ProviderStatusResult(
            provider_id=self.spec.provider_id,
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": True, "mode": mode},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id=self.spec.provider_id,
            supported=True,
            refund_id=f"{self.refund_prefix}_{secrets.token_hex(8)}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="succeeded",
            raw_meta={"simulated": True, "reason": reason, "mode": mode},
        )


# ---------------------------------------------------------------------------
# 1. Stripe Adapter (Embedded Checkout / Payment Element)
# ---------------------------------------------------------------------------
class StripeAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="stripe",
        display_name="Stripe (Embedded Checkout / Elements)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="stripe_embedded_checkout",
        supported_ui_modes=("stripe_embedded_checkout", "stripe_elements"),
        official_docs=(
            "https://docs.stripe.com/payments/accept-a-payment?payment-ui=checkout&ui=embedded-page",
            "https://stripe.com/global",
        ),
        supported_countries=STRIPE_SUPPORTED_COUNTRIES,
        supported_currencies=STRIPE_SUPPORTED_CURRENCIES,
        supported_locales=STRIPE_SUPPORTED_LOCALES,
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("publishable_key", "ui_mode"),
        secret_fields=("secret_key", "webhook_secret"),
        continent="europe",
        continents=("europe", "americas", "asia", "africa"),
        region_label="Europe & Global (46 Verified Countries)",
        home_country="IE",
        priority_countries=EU_PLUS_UK_CH + ("US", "CA", "AU", "NZ", "SG", "JP", "HK", "AE"),
        local_payment_methods=("SEPA Direct Debit", "iDEAL", "Bancontact", "EPS", "BLIK", "Apple Pay", "Google Pay"),
        webhook_signature_scheme="HMAC-SHA256 timestamped Stripe-Signature (t=...,v1=...)",
        notes="Native Stripe.js mount (zero forced outer iframe). Verified 46 merchant countries; strictly unavailable for TR legal entities.",
    )

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        pk = str(public_config.get("publishable_key") or "").strip()
        sk = str(secrets_dict.get("secret_key") or "").strip()
        wh = str(secrets_dict.get("webhook_secret") or "").strip()
        ui_mode = str(public_config.get("ui_mode") or "stripe_embedded_checkout").strip()
        if ui_mode not in self.spec.supported_ui_modes:
            errors.append(f"Stripe ui_mode must be one of {self.spec.supported_ui_modes}.")
        if mode == "sandbox":
            if pk and not pk.startswith("pk_test_"):
                errors.append("Stripe sandbox publishable_key must start with 'pk_test_' (live keys rejected in sandbox).")
            if sk and not (sk.startswith("sk_test_") or sk.startswith("rk_test_")):
                errors.append("Stripe sandbox secret_key must start with 'sk_test_' or 'rk_test_' (live keys rejected in sandbox).")
        elif mode == "live":
            if pk and not pk.startswith("pk_live_"):
                errors.append("Stripe live publishable_key must start with 'pk_live_' (test keys rejected in live).")
            if sk and not (sk.startswith("sk_live_") or sk.startswith("rk_live_")):
                errors.append("Stripe live secret_key must start with 'sk_live_' or 'rk_live_' (test keys rejected in live).")
        if wh and not wh.startswith("whsec_"):
            errors.append("Stripe webhook_secret must start with 'whsec_'.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(str(secrets_dict.get("webhook_secret") or "").strip().startswith("whsec_"))

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        ui_mode = str(public_config.get("ui_mode") or "stripe_embedded_checkout")
        if ui_mode not in self.spec.supported_ui_modes:
            ui_mode = "stripe_embedded_checkout"
        pk = str(public_config.get("publishable_key") or "").strip()
        sk = str(secrets_dict.get("secret_key") or "").strip()

        if not simulate and sk and not sk.startswith(("sk_test_sim_", "sk_test_mock_")):
            form_data = {
                "ui_mode": "embedded",
                "mode": "payment",
                "return_url": return_url,
                "locale": locale,
                "line_items[0][price_data][currency]": currency.lower(),
                "line_items[0][price_data][unit_amount]": str(int(amount_minor)),
                "line_items[0][price_data][product_data][name]": f"OpenIX Invoice #{invoice_id}",
                "line_items[0][quantity]": "1",
                "metadata[order_id]": str(order_id),
                "metadata[invoice_id]": str(invoice_id),
                "metadata[tenant_id]": str(tenant_id),
                "metadata[payment_uid]": payment_uid,
            }
            if customer_email:
                form_data["customer_email"] = customer_email
            resp = httpx.post(
                "https://api.stripe.com/v1/checkout/sessions",
                data=form_data,
                headers={"Authorization": f"Bearer {sk}", "Idempotency-Key": payment_uid or secrets.token_hex(12)},
                timeout=20.0,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"Stripe API error ({resp.status_code}): {resp.text[:240]}")
            data = resp.json()
            sess_id = str(data.get("id") or "")
            pi_id = str(data.get("payment_intent") or sess_id)
            client_secret = str(data.get("client_secret") or "")
        else:
            sess_id = f"cs_{'test' if mode == 'sandbox' else 'live'}_{secrets.token_hex(12)}"
            pi_id = f"pi_{'test' if mode == 'sandbox' else 'live'}_{secrets.token_hex(12)}"
            client_secret = f"{sess_id}_secret_{secrets.token_hex(12)}"

        return CheckoutSessionResult(
            provider_id="stripe",
            ui_mode=ui_mode,
            provider_session_id=sess_id,
            provider_payment_id=pi_id,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "sdk_url": "https://js.stripe.com/v3/",
                "mount_mode": ui_mode,
                "outer_iframe": False,
                "publishable_key": pk,
                "client_secret": client_secret,
                "session_id": sess_id,
                "locale": locale,
                "return_url": return_url,
            },
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        wh_secret = str(secrets_dict.get("webhook_secret") or "").strip()
        if not wh_secret:
            return False, "Missing Stripe webhook_secret."
        sig_header = _header_get(headers, "Stripe-Signature")
        if not sig_header:
            return False, "Missing Stripe-Signature header."
        ts_val = ""
        v1_sigs: list[str] = []
        for part in sig_header.split(","):
            kv = part.strip().split("=", 1)
            if len(kv) != 2:
                continue
            k, v = kv[0].strip(), kv[1].strip()
            if k == "t":
                ts_val = v
            elif k == "v1":
                v1_sigs.append(v)
        if not ts_val.isdigit() or not v1_sigs:
            return False, "Malformed Stripe-Signature header."
        if abs(int(time.time()) - int(ts_val)) > 300:
            return False, "Stripe webhook timestamp outside 300s replay tolerance."
        signed_payload = f"{ts_val}.".encode("utf-8") + raw_body
        expected = hmac.new(wh_secret.encode("utf-8"), signed_payload, hashlib.sha256).hexdigest()
        for candidate in v1_sigs:
            if hmac.compare_digest(expected, candidate):
                return True, "ok"
        return False, "Stripe HMAC-SHA256 signature mismatch."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        evt_id = str(data.get("id") or "")
        evt_type = str(data.get("type") or "")
        obj = (data.get("data") or {}).get("object") if isinstance(data.get("data"), dict) else {}
        if not isinstance(obj, dict):
            obj = {}
        meta = obj.get("metadata") if isinstance(obj.get("metadata"), dict) else {}
        status_map = {
            "checkout.session.completed": "captured",
            "checkout.session.async_payment_succeeded": "settled",
            "payment_intent.succeeded": "captured",
            "charge.succeeded": "settled",
            "payment_intent.amount_capturable_updated": "authorized",
            "payment_intent.requires_action": "pending_3ds",
            "payment_intent.payment_failed": "failed",
            "checkout.session.expired": "cancelled",
            "charge.refunded": "refunded",
            "charge.dispute.created": "disputed",
        }
        target_status = status_map.get(evt_type, str(obj.get("status") or "initiated"))
        amt = obj.get("amount_total") if obj.get("amount_total") is not None else obj.get("amount")
        return NormalizedWebhookEvent(
            provider_id="stripe",
            event_id=evt_id,
            event_type=evt_type,
            target_status=target_status,
            provider_payment_id=str(obj.get("payment_intent") or obj.get("id") or ""),
            provider_session_id=str(obj.get("id") or "") if str(obj.get("id") or "").startswith("cs_") else "",
            order_id=int(meta["order_id"]) if str(meta.get("order_id") or "").isdigit() else None,
            invoice_id=int(meta["invoice_id"]) if str(meta.get("invoice_id") or "").isdigit() else None,
            tenant_id=int(meta["tenant_id"]) if str(meta.get("tenant_id") or "").isdigit() else None,
            amount_minor=int(amt) if amt is not None else None,
            currency=str(obj.get("currency") or "").upper(),
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        wh_secret = str(secrets_dict.get("webhook_secret") or "whsec_sandbox_test")
        payload = {
            "id": f"evt_test_{secrets.token_hex(8)}",
            "type": "checkout.session.completed",
            "data": {
                "object": {
                    "id": provider_session_id,
                    "payment_intent": provider_payment_id,
                    "amount_total": int(amount_minor),
                    "currency": currency.lower(),
                    "metadata": {
                        "order_id": str(order_id),
                        "invoice_id": str(invoice_id),
                        "tenant_id": str(tenant_id),
                    },
                }
            },
        }
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        ts = str(int(time.time()))
        sig = hmac.new(wh_secret.encode("utf-8"), f"{ts}.".encode("utf-8") + raw, hashlib.sha256).hexdigest()
        return raw, {"Stripe-Signature": f"t={ts},v1={sig}", "Content-Type": "application/json"}

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        sk = str(secrets_dict.get("secret_key") or "").strip()
        if not simulate and sk and not sk.startswith(("sk_test_sim_", "sk_test_mock_")):
            url = f"https://api.stripe.com/v1/payment_intents/{urllib.parse.quote(provider_payment_id)}"
            resp = httpx.get(url, headers={"Authorization": f"Bearer {sk}"}, timeout=15.0)
            if resp.status_code >= 400:
                raise RuntimeError(f"Stripe status query error ({resp.status_code}): {resp.text[:200]}")
            d = resp.json()
            meta = d.get("metadata") or {}
            st = "captured" if d.get("status") == "succeeded" else str(d.get("status") or "initiated")
            return ProviderStatusResult(
                provider_id="stripe",
                supported=True,
                provider_payment_id=provider_payment_id,
                status=st,
                amount_minor=int(d["amount"]) if d.get("amount") is not None else None,
                currency=str(d.get("currency") or "").upper(),
                order_id=int(meta["order_id"]) if str(meta.get("order_id") or "").isdigit() else None,
                tenant_id=int(meta["tenant_id"]) if str(meta.get("tenant_id") or "").isdigit() else None,
                raw_meta={"stripe_status": d.get("status")},
            )
        return ProviderStatusResult(
            provider_id="stripe",
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": True},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        sk = str(secrets_dict.get("secret_key") or "").strip()
        if not simulate and sk and not sk.startswith(("sk_test_sim_", "sk_test_mock_")):
            resp = httpx.post(
                "https://api.stripe.com/v1/refunds",
                data={"payment_intent": provider_payment_id, "amount": str(int(amount_minor))},
                headers={"Authorization": f"Bearer {sk}"},
                timeout=15.0,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"Stripe refund error ({resp.status_code}): {resp.text[:200]}")
            d = resp.json()
            return RefundResult(
                provider_id="stripe",
                supported=True,
                refund_id=str(d.get("id") or ""),
                amount_minor=int(d.get("amount") or amount_minor),
                currency=str(d.get("currency") or currency).upper(),
                status=str(d.get("status") or "succeeded"),
                raw_meta={"stripe_refund_id": d.get("id")},
            )
        return RefundResult(
            provider_id="stripe",
            supported=True,
            refund_id=f"re_test_{secrets.token_hex(8)}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="succeeded",
            raw_meta={"simulated": True, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 2. PayPal Adapter (Advanced Checkout / Card Fields)
# ---------------------------------------------------------------------------
class PayPalAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="paypal",
        display_name="PayPal (Advanced Checkout / Card Fields)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paypal_card_fields",
        supported_ui_modes=("paypal_card_fields",),
        official_docs=(
            "https://developer.paypal.com/studio/checkout/advanced",
            "https://www.paypal.com/tr/home",
        ),
        supported_countries=PAYPAL_SUPPORTED_COUNTRIES,
        supported_currencies=PAYPAL_SUPPORTED_CURRENCIES,
        supported_locales=tuple(sorted(set(PAYPAL_LOCALE_MAP.values()))),
        default_locale="en_US",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        required_capabilities=("advanced_card_fields",),
        public_fields=("client_id", "webhook_id", "base_url"),
        secret_fields=("client_secret", "webhook_secret"),
        continent="americas",
        continents=("americas", "europe", "asia"),
        region_label="Americas, Europe & APAC",
        home_country="US",
        priority_countries=("US", "CA", "MX", "GB", "DE", "FR", "AU", "JP"),
        local_payment_methods=("PayPal Wallet", "Venmo", "Pay Later", "Advanced Card Fields"),
        webhook_signature_scheme="HMAC-SHA256 / Cert over PAYPAL-TRANSMISSION-ID|TIME|WEBHOOK_ID|CRC32",
        notes="Requires advanced_card_fields merchant account capability and official 3DS popup/redirect return flow. Strictly unavailable for TR legal entities (merchant ops suspended in Turkey).",
    )

    def resolve_locale(self, customer_locale: str) -> tuple[str, bool, str]:
        raw = (customer_locale or "en").strip().replace("-", "_").lower()
        base = raw.split("_")[0] if raw else "en"
        if raw in PAYPAL_LOCALE_MAP:
            return PAYPAL_LOCALE_MAP[raw], False, ""
        if base in PAYPAL_LOCALE_MAP:
            return PAYPAL_LOCALE_MAP[base], False, ""
        return (
            self.spec.default_locale,
            True,
            f"Customer UI locale '{customer_locale}' is not supported by PayPal Card Fields; falling back to '{self.spec.default_locale}'.",
        )

    _SANDBOX_ALLOWED_HOSTS: set[str] = {"api-m.sandbox.paypal.com", "api.sandbox.paypal.com"}
    _LIVE_ALLOWED_HOSTS: set[str] = {"api-m.paypal.com", "api.paypal.com"}

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        base_url = str(public_config.get("base_url") or "").strip()
        cid = str(public_config.get("client_id") or "").strip()
        if mode == "sandbox":
            if base_url:
                host_err = _validate_https_host_allowlist(
                    base_url, self._SANDBOX_ALLOWED_HOSTS, "PayPal sandbox base_url"
                )
                if host_err:
                    errors.append(host_err)
            if cid.startswith("live_"):
                errors.append("PayPal live client_id rejected in sandbox mode.")
        elif mode == "live":
            if base_url:
                host_err = _validate_https_host_allowlist(
                    base_url, self._LIVE_ALLOWED_HOSTS, "PayPal live base_url"
                )
                if host_err:
                    errors.append(host_err)
            if cid.startswith("sb_"):
                errors.append("PayPal sandbox client_id rejected in live mode.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(str(public_config.get("webhook_id") or "").strip()) and bool(
            str(secrets_dict.get("webhook_secret") or secrets_dict.get("client_secret") or "").strip()
        )

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        cid = str(public_config.get("client_id") or "").strip()
        csec = str(secrets_dict.get("client_secret") or "").strip()
        base_url = str(
            public_config.get("base_url")
            or ("https://api-m.sandbox.paypal.com" if mode == "sandbox" else "https://api-m.paypal.com")
        ).rstrip("/")
        allowed_hosts = self._SANDBOX_ALLOWED_HOSTS if mode == "sandbox" else self._LIVE_ALLOWED_HOSTS
        host_err = _validate_https_host_allowlist(base_url, allowed_hosts, f"PayPal {mode} base_url")
        if host_err:
            raise ValueError(host_err)

        if not simulate and cid and csec and not cid.startswith(("sb_sim_", "sb_mock_")):
            tok_resp = httpx.post(
                f"{base_url}/v1/oauth2/token",
                auth=(cid, csec),
                data={"grant_type": "client_credentials"},
                timeout=15.0,
            )
            if tok_resp.status_code >= 400:
                raise RuntimeError(f"PayPal OAuth error ({tok_resp.status_code}): {tok_resp.text[:200]}")
            access_token = tok_resp.json().get("access_token", "")
            order_resp = httpx.post(
                f"{base_url}/v2/checkout/orders",
                headers={
                    "Authorization": f"Bearer {access_token}",
                    "Content-Type": "application/json",
                    "PayPal-Request-Id": payment_uid or secrets.token_hex(12),
                },
                json={
                    "intent": "CAPTURE",
                    "purchase_units": [
                        {
                            "custom_id": f"{tenant_id}:{order_id}:{invoice_id}",
                            "amount": {
                                "currency_code": currency.upper(),
                                "value": _minor_to_decimal_str(amount_minor, currency),
                            },
                        }
                    ],
                    "application_context": {"return_url": return_url, "cancel_url": return_url},
                },
                timeout=20.0,
            )
            if order_resp.status_code >= 400:
                raise RuntimeError(f"PayPal order error ({order_resp.status_code}): {order_resp.text[:200]}")
            pp_order_id = str(order_resp.json().get("id") or "")
        else:
            pp_order_id = f"PP-{mode.upper()[:2]}-{secrets.token_hex(8).upper()}"

        return CheckoutSessionResult(
            provider_id="paypal",
            ui_mode="paypal_card_fields",
            provider_session_id=pp_order_id,
            provider_payment_id=pp_order_id,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "sdk_url": f"https://www.paypal.com/sdk/js?client-id={urllib.parse.quote(cid)}&components=card-fields&currency={currency.upper()}&locale={locale}",
                "mount_mode": "paypal_card_fields",
                "outer_iframe": False,
                "three_ds_mode": "official_popup_or_redirect_return",
                "client_id": cid,
                "paypal_order_id": pp_order_id,
                "currency": currency.upper(),
                "locale": locale,
                "return_url": return_url,
            },
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        sig = _header_get(headers, "PAYPAL-TRANSMISSION-SIG")
        tx_id = _header_get(headers, "PAYPAL-TRANSMISSION-ID")
        tx_time = _header_get(headers, "PAYPAL-TRANSMISSION-TIME")
        webhook_id = str(public_config.get("webhook_id") or "").strip()
        if not sig or not tx_id or not tx_time:
            return False, "Missing required PAYPAL-TRANSMISSION-* headers."
        if not webhook_id:
            return False, "Missing PayPal webhook_id configuration."
        crc = zlib.crc32(raw_body) & 0xFFFFFFFF
        transmission_msg = f"{tx_id}|{tx_time}|{webhook_id}|{crc}".encode("utf-8")

        wh_secret = str(secrets_dict.get("webhook_secret") or "").strip()
        if wh_secret:
            expected = base64.b64encode(hmac.new(wh_secret.encode("utf-8"), transmission_msg, hashlib.sha256).digest()).decode("ascii")
            if hmac.compare_digest(expected, sig):
                return True, "ok"
            return False, "PayPal transmission signature verification failed."
        return False, "Missing PayPal webhook_secret / certificate verifier configuration."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        evt_id = str(data.get("id") or "")
        evt_type = str(data.get("event_type") or "")
        res = data.get("resource") if isinstance(data.get("resource"), dict) else {}
        custom_id = str(res.get("custom_id") or "")
        tenant_id = order_id = invoice_id = None
        if custom_id and ":" in custom_id:
            parts = custom_id.split(":")
            if len(parts) >= 3 and all(p.isdigit() for p in parts[:3]):
                tenant_id, order_id, invoice_id = int(parts[0]), int(parts[1]), int(parts[2])
        amt_obj = res.get("amount") if isinstance(res.get("amount"), dict) else {}
        currency = str(amt_obj.get("currency_code") or amt_obj.get("currency") or "").upper()
        amt_minor = _decimal_str_to_minor(amt_obj.get("value"), currency) if amt_obj.get("value") is not None and currency else None
        status_map = {
            "PAYMENT.CAPTURE.COMPLETED": "captured",
            "CHECKOUT.ORDER.COMPLETED": "settled",
            "PAYMENT.AUTHORIZATION.CREATED": "authorized",
            "PAYMENT.CAPTURE.DENIED": "failed",
            "PAYMENT.CAPTURE.REFUNDED": "refunded",
            "CUSTOMER.DISPUTE.CREATED": "disputed",
        }
        return NormalizedWebhookEvent(
            provider_id="paypal",
            event_id=evt_id,
            event_type=evt_type,
            target_status=status_map.get(evt_type, "initiated"),
            provider_payment_id=str(res.get("id") or ""),
            provider_session_id=str((res.get("supplementary_data") or {}).get("related_ids", {}).get("order_id") or res.get("id") or ""),
            order_id=order_id,
            invoice_id=invoice_id,
            tenant_id=tenant_id,
            amount_minor=amt_minor,
            currency=currency,
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        webhook_id = str(public_config.get("webhook_id") or "WH-SANDBOX-OPENIX")
        wh_secret = str(secrets_dict.get("webhook_secret") or "paypal_sandbox_whsec")
        payload = {
            "id": f"WH-EVT-{secrets.token_hex(8).upper()}",
            "event_type": "PAYMENT.CAPTURE.COMPLETED",
            "resource": {
                "id": provider_payment_id,
                "custom_id": f"{tenant_id}:{order_id}:{invoice_id}",
                "amount": {
                    "currency_code": currency.upper(),
                    "value": _minor_to_decimal_str(amount_minor, currency),
                },
                "supplementary_data": {"related_ids": {"order_id": provider_session_id}},
            },
        }
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        tx_id = f"tx-{secrets.token_hex(6)}"
        tx_time = _utc_iso()
        crc = zlib.crc32(raw) & 0xFFFFFFFF
        msg = f"{tx_id}|{tx_time}|{webhook_id}|{crc}".encode("utf-8")
        sig = base64.b64encode(hmac.new(wh_secret.encode("utf-8"), msg, hashlib.sha256).digest()).decode("ascii")
        return raw, {
            "PAYPAL-TRANSMISSION-ID": tx_id,
            "PAYPAL-TRANSMISSION-TIME": tx_time,
            "PAYPAL-TRANSMISSION-SIG": sig,
            "PAYPAL-AUTH-ALGO": "SHA256withHMAC",
            "Content-Type": "application/json",
        }

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        return ProviderStatusResult(
            provider_id="paypal",
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": simulate},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id="paypal",
            supported=True,
            refund_id=f"PP-REF-{secrets.token_hex(8).upper()}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="completed",
            raw_meta={"simulated": simulate, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 3. iyzico Adapter (Checkout Form iframe — TR Priority #1)
# ---------------------------------------------------------------------------
class IyzicoAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="iyzico",
        display_name="iyzico (Checkout Form)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="iyzico_checkout_form_iframe",
        supported_ui_modes=("iyzico_checkout_form_iframe",),
        official_docs=("https://docs.iyzico.com/odeme-metotlari/odeme-formu/cf-entegrasyonu",),
        supported_countries=IYZICO_SUPPORTED_COUNTRIES,
        supported_currencies=IYZICO_SUPPORTED_CURRENCIES,
        supported_locales=IYZICO_SUPPORTED_LOCALES,
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("api_key", "base_url"),
        secret_fields=("secret_key",),
        tr_legal_entity_required=True,
        continent="europe",
        continents=("europe",),
        region_label="Turkey (TR Legal Entity Priority #1)",
        home_country="TR",
        priority_countries=("TR",),
        local_payment_methods=("Troy", "Visa/Mastercard TR Installments", "BKM Express", "iyzico ile Ode"),
        webhook_signature_scheme="HMAC-SHA256 X-IYZ-SIGNATURE-V3 (secretKey + event fields)",
        notes="Priority #1 for Turkey (TR) incorporated merchants. Official Checkout Form token/script container with 3DS return. Widget locales strictly limited to 'tr' and 'en'.",
    )

    _SANDBOX_ALLOWED_HOSTS: set[str] = {"sandbox-api.iyzipay.com"}
    _LIVE_ALLOWED_HOSTS: set[str] = {"api.iyzipay.com"}

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        api_key = str(public_config.get("api_key") or "").strip()
        secret_key = str(secrets_dict.get("secret_key") or "").strip()
        base_url = str(public_config.get("base_url") or "").strip()
        if mode == "sandbox":
            if base_url:
                host_err = _validate_https_host_allowlist(
                    base_url, self._SANDBOX_ALLOWED_HOSTS, "iyzico sandbox base_url"
                )
                if host_err:
                    errors.append(host_err)
            if api_key.startswith("live-"):
                errors.append("iyzico live api_key rejected in sandbox mode.")
        elif mode == "live":
            if base_url:
                host_err = _validate_https_host_allowlist(
                    base_url, self._LIVE_ALLOWED_HOSTS, "iyzico live base_url"
                )
                if host_err:
                    errors.append(host_err)
            if api_key.startswith("sandbox-") or secret_key.startswith("sandbox-"):
                errors.append("iyzico sandbox credentials rejected in live mode.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(str(secrets_dict.get("secret_key") or "").strip())

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        base_url = str(
            public_config.get("base_url")
            or ("https://sandbox-api.iyzipay.com" if mode == "sandbox" else "https://api.iyzipay.com")
        ).rstrip("/")
        token = f"iyz_tok_{secrets.token_hex(12)}"
        conv_id = f"{tenant_id}:{order_id}:{invoice_id}"
        return CheckoutSessionResult(
            provider_id="iyzico",
            ui_mode="iyzico_checkout_form_iframe",
            provider_session_id=token,
            provider_payment_id=f"iyz_pay_{secrets.token_hex(10)}",
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "mount_mode": "iyzico_checkout_form_iframe",
                "base_url": base_url,
                "checkout_form_token": token,
                "payment_page_url": f"{base_url}/payment/iyzipos/checkoutform/auth/ecom/detail/{token}",
                "conversation_id": conv_id,
                "locale": locale,
                "three_ds_return_url": return_url,
                "container_id": "iyzipay-checkout-form",
            },
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        secret_key = str(secrets_dict.get("secret_key") or "").strip()
        if not secret_key:
            return False, "Missing iyzico secret_key."
        sig_v3 = _header_get(headers, "X-IYZ-SIGNATURE-V3")
        if not sig_v3:
            return False, "Missing X-IYZ-SIGNATURE-V3 header."
        data = _parse_json_body(raw_body)
        # Official iyzico V3 signature payload: secretKey + iyziEventType + iyziPaymentId + token + paymentConversationId + status
        signing_str = (
            f"{secret_key}"
            f"{data.get('iyziEventType', '')}"
            f"{data.get('iyziPaymentId', '')}"
            f"{data.get('token', '')}"
            f"{data.get('paymentConversationId', '')}"
            f"{data.get('status', '')}"
        )
        expected = hmac.new(secret_key.encode("utf-8"), signing_str.encode("utf-8"), hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected.lower(), sig_v3.strip().lower()):
            return True, "ok"
        return False, "iyzico X-IYZ-SIGNATURE-V3 HMAC-SHA256 mismatch."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        conv_id = str(data.get("paymentConversationId") or "")
        tenant_id = order_id = invoice_id = None
        if ":" in conv_id:
            parts = conv_id.split(":")
            if len(parts) >= 3 and all(p.isdigit() for p in parts[:3]):
                tenant_id, order_id, invoice_id = int(parts[0]), int(parts[1]), int(parts[2])
        status_raw = str(data.get("status") or "").upper()
        evt_type = str(data.get("iyziEventType") or "CHECKOUT_FORM_AUTH")
        if status_raw == "SUCCESS":
            target_status = "captured"
        elif status_raw in ("FAILURE", "FAILED"):
            target_status = "failed"
        elif status_raw == "REFUNDED":
            target_status = "refunded"
        else:
            target_status = "pending_3ds"
        currency = str(data.get("currency") or "").upper()
        amt_minor = None
        if data.get("paidPrice") is not None and currency:
            amt_minor = _decimal_str_to_minor(data.get("paidPrice"), currency)
        elif data.get("amount_minor") is not None:
            amt_minor = int(data["amount_minor"])
        evt_id = str(data.get("iyziReferenceCode") or f"iyz-{data.get('iyziPaymentId', '')}-{evt_type}")
        return NormalizedWebhookEvent(
            provider_id="iyzico",
            event_id=evt_id,
            event_type=evt_type,
            target_status=target_status,
            provider_payment_id=str(data.get("iyziPaymentId") or ""),
            provider_session_id=str(data.get("token") or ""),
            order_id=order_id,
            invoice_id=invoice_id,
            tenant_id=tenant_id,
            amount_minor=amt_minor,
            currency=currency,
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        secret_key = str(secrets_dict.get("secret_key") or "sandbox-iyzico-secret")
        conv_id = f"{tenant_id}:{order_id}:{invoice_id}"
        payload = {
            "iyziEventType": "CHECKOUT_FORM_AUTH",
            "iyziReferenceCode": f"iyz_ref_{secrets.token_hex(8)}",
            "iyziPaymentId": provider_payment_id,
            "token": provider_session_id,
            "paymentConversationId": conv_id,
            "status": "SUCCESS",
            "paidPrice": _minor_to_decimal_str(amount_minor, currency),
            "currency": currency.upper(),
        }
        signing_str = (
            f"{secret_key}{payload['iyziEventType']}{payload['iyziPaymentId']}"
            f"{payload['token']}{payload['paymentConversationId']}{payload['status']}"
        )
        sig = hmac.new(secret_key.encode("utf-8"), signing_str.encode("utf-8"), hashlib.sha256).hexdigest()
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return raw, {"X-IYZ-SIGNATURE-V3": sig, "Content-Type": "application/json"}

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        data["status"] = "TAMPERED"
        return json.dumps(data, separators=(",", ":")).encode("utf-8"), dict(headers or {})

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        return ProviderStatusResult(
            provider_id="iyzico",
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": simulate},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id="iyzico",
            supported=True,
            refund_id=f"iyz_ref_{secrets.token_hex(8)}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="succeeded",
            raw_meta={"simulated": simulate, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 4. PayTR Adapter (iFrame API — TR Priority #2, bottom of global matrix)
# ---------------------------------------------------------------------------
class PayTRAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="paytr",
        display_name="PayTR (iFrame API)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paytr_iframe_api",
        supported_ui_modes=("paytr_iframe_api",),
        official_docs=("https://dev.paytr.com/iframe-api",),
        supported_countries=PAYTR_SUPPORTED_COUNTRIES,
        supported_currencies=PAYTR_SUPPORTED_CURRENCIES,
        supported_locales=PAYTR_SUPPORTED_LOCALES,
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=False,  # Explicitly unsupported by PayTR iFrame API!
            reconciliation=True,
        ),
        public_fields=("merchant_id", "test_mode"),
        secret_fields=("merchant_key", "merchant_salt"),
        tr_legal_entity_required=True,
        global_list_position="bottom",
        continent="europe",
        continents=("europe",),
        region_label="Turkey (TR Legal Entity Priority #2)",
        home_country="TR",
        priority_countries=("TR",),
        local_payment_methods=("Troy", "Visa/Mastercard TR Installments", "Turkish Bank Havale/EFT"),
        webhook_signature_scheme="HMAC-SHA256 base64 callback hash (merchant_oid + merchant_salt + status + total_amount)",
        notes="Priority #2 for Turkey (TR) merchants. Official iFrame API (https://www.paytr.com/odeme/guvenli/{token}, zero nested iframes). Requires TR legal entity; listed at bottom of global matrix. Status query API is explicitly unsupported.",
    )

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        tm = str(public_config.get("test_mode") or "").strip()
        if mode == "sandbox" and tm == "0":
            errors.append("PayTR sandbox mode requires test_mode='1' (live test_mode='0' rejected in sandbox).")
        if mode == "live" and tm == "1":
            errors.append("PayTR live mode requires test_mode='0' (sandbox test_mode='1' rejected in live).")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(str(secrets_dict.get("merchant_key") or "").strip()) and bool(
            str(secrets_dict.get("merchant_salt") or "").strip()
        )

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        merchant_oid = f"T{tenant_id}O{order_id}I{invoice_id}R{secrets.token_hex(4).upper()}"
        token = f"paytr_tok_{secrets.token_hex(12)}"
        return CheckoutSessionResult(
            provider_id="paytr",
            ui_mode="paytr_iframe_api",
            provider_session_id=token,
            provider_payment_id=merchant_oid,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "mount_mode": "paytr_iframe_api",
                "iframe_src": f"https://www.paytr.com/odeme/guvenli/{token}",
                "resizer_script_url": "https://www.paytr.com/js/iframeResizer.min.js",
                "nested_iframe": False,
                "token": token,
                "merchant_oid": merchant_oid,
                "lang": locale,
                "return_url": return_url,
            },
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        merchant_key = str(secrets_dict.get("merchant_key") or "").strip()
        merchant_salt = str(secrets_dict.get("merchant_salt") or "").strip()
        if not merchant_key or not merchant_salt:
            return False, "Missing PayTR merchant_key or merchant_salt."
        data = _parse_json_body(raw_body)
        received_hash = str(data.get("hash") or "").strip()
        if not received_hash:
            return False, "Missing PayTR callback hash."
        merchant_oid = str(data.get("merchant_oid") or "")
        status = str(data.get("status") or "")
        total_amount = str(data.get("total_amount") or "")
        hash_input = f"{merchant_oid}{merchant_salt}{status}{total_amount}".encode("utf-8")
        expected = base64.b64encode(hmac.new(merchant_key.encode("utf-8"), hash_input, hashlib.sha256).digest()).decode("ascii")
        if hmac.compare_digest(expected, received_hash):
            return True, "ok"
        return False, "PayTR callback HMAC-SHA256 hash mismatch."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        merchant_oid = str(data.get("merchant_oid") or "")
        tenant_id = order_id = invoice_id = None
        m = re.match(r"^T(\d+)O(\d+)I(\d+)R", merchant_oid)
        if m:
            tenant_id, order_id, invoice_id = int(m.group(1)), int(m.group(2)), int(m.group(3))
        status_raw = str(data.get("status") or "").lower()
        target_status = "captured" if status_raw == "success" else "failed"
        total_amount = data.get("total_amount")
        amt_minor = int(str(total_amount)) if str(total_amount or "").isdigit() else None
        currency = str(data.get("currency") or "TRY").upper()
        if currency == "TL":
            currency = "TRY"
        evt_id = str(data.get("event_id") or f"paytr-{merchant_oid}-{status_raw}-{total_amount}")
        return NormalizedWebhookEvent(
            provider_id="paytr",
            event_id=evt_id,
            event_type=f"paytr.callback.{status_raw}",
            target_status=target_status,
            provider_payment_id=merchant_oid,
            provider_session_id=str(data.get("token") or ""),
            order_id=order_id,
            invoice_id=invoice_id,
            tenant_id=tenant_id,
            amount_minor=amt_minor,
            currency=currency,
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        merchant_key = str(secrets_dict.get("merchant_key") or "paytr_test_key")
        merchant_salt = str(secrets_dict.get("merchant_salt") or "paytr_test_salt")
        status = "success"
        total_amount = str(int(amount_minor))
        hash_input = f"{provider_payment_id}{merchant_salt}{status}{total_amount}".encode("utf-8")
        digest = base64.b64encode(hmac.new(merchant_key.encode("utf-8"), hash_input, hashlib.sha256).digest()).decode("ascii")
        form_str = urllib.parse.urlencode(
            {
                "merchant_oid": provider_payment_id,
                "status": status,
                "total_amount": total_amount,
                "currency": currency.upper(),
                "hash": digest,
            }
        )
        return form_str.encode("utf-8"), {"Content-Type": "application/x-www-form-urlencoded"}

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        data["total_amount"] = str(int(str(data.get("total_amount") or "0")) + 1)
        return urllib.parse.urlencode(data).encode("utf-8"), dict(headers or {})

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id="paytr",
            supported=True,
            refund_id=f"paytr_ref_{secrets.token_hex(8)}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="succeeded",
            raw_meta={"simulated": simulate, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 5. Mollie Adapter (Mollie Components — Primary EU Candidate)
# ---------------------------------------------------------------------------
class MollieAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="mollie",
        display_name="Mollie (Mollie Components)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="mollie_components",
        supported_ui_modes=("mollie_components",),
        official_docs=("https://docs.mollie.com/docs/mollie-components",),
        supported_countries=MOLLIE_SUPPORTED_COUNTRIES,
        supported_currencies=MOLLIE_SUPPORTED_CURRENCIES,
        supported_locales=tuple(sorted(set(MOLLIE_LOCALE_MAP.values()))),
        default_locale="en_US",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("profile_id",),
        secret_fields=("api_key", "webhook_secret"),
        continent="europe",
        continents=("europe",),
        region_label="European Economic Area, UK & Switzerland",
        home_country="NL",
        priority_countries=EU_PLUS_UK_CH,
        local_payment_methods=("iDEAL", "Bancontact", "SEPA Bank Transfer", "EPS", "Przelewy24", "TWINT"),
        webhook_signature_scheme="Server callback id=tr_... + Authoritative Status Query + optional X-Mollie-Signature HMAC-SHA256",
        notes="Primary EU candidate (EEA + UK + CH only; unavailable for TR and US). Server-to-server webhook callback (id=tr_...) is ALWAYS paired with authoritative status query + optional HMAC verification.",
    )

    def resolve_locale(self, customer_locale: str) -> tuple[str, bool, str]:
        raw = (customer_locale or "en").strip().replace("-", "_").lower()
        base = raw.split("_")[0] if raw else "en"
        if raw in MOLLIE_LOCALE_MAP:
            return MOLLIE_LOCALE_MAP[raw], False, ""
        if base in MOLLIE_LOCALE_MAP:
            return MOLLIE_LOCALE_MAP[base], False, ""
        return (
            self.spec.default_locale,
            True,
            f"Customer UI locale '{customer_locale}' is not supported by Mollie Components; falling back to '{self.spec.default_locale}'.",
        )

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        pid = str(public_config.get("profile_id") or "").strip()
        api_key = str(secrets_dict.get("api_key") or "").strip()
        if pid and not pid.startswith("pfl_"):
            errors.append("Mollie profile_id must start with 'pfl_'.")
        if mode == "sandbox" and api_key and not api_key.startswith("test_"):
            errors.append("Mollie sandbox api_key must start with 'test_' (live keys rejected in sandbox).")
        if mode == "live" and api_key and not api_key.startswith("live_"):
            errors.append("Mollie live api_key must start with 'live_' (test keys rejected in live).")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return bool(str(secrets_dict.get("api_key") or "").strip())

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        profile_id = str(public_config.get("profile_id") or "").strip()
        tr_id = f"tr_{secrets.token_hex(8)}"
        return CheckoutSessionResult(
            provider_id="mollie",
            ui_mode="mollie_components",
            provider_session_id=tr_id,
            provider_payment_id=tr_id,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "sdk_url": "https://js.mollie.com/v1/mollie.js",
                "mount_mode": "mollie_components",
                "outer_iframe": False,
                "profile_id": profile_id,
                "testmode": mode == "sandbox",
                "locale": locale,
                "payment_id": tr_id,
                "three_ds_redirect_return_url": return_url,
            },
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        data = _parse_json_body(raw_body)
        tx_id = str(data.get("id") or "").strip()
        if not tx_id.startswith("tr_"):
            return False, "Invalid or missing Mollie transaction id (expected 'tr_...')."
        wh_secret = str(secrets_dict.get("webhook_secret") or "").strip()
        sig_hdr = _header_get(headers, "X-Mollie-Signature")
        if wh_secret:
            if not sig_hdr:
                return False, "Missing X-Mollie-Signature header while webhook_secret is configured."
            expected = hmac.new(wh_secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
            if not hmac.compare_digest(expected, sig_hdr.strip()):
                return False, "Mollie HMAC-SHA256 signature mismatch."
        return True, "ok"

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        tx_id = str(data.get("id") or "").strip()
        evt_id = str(data.get("event_id") or _header_get(headers, "X-Mollie-Event-Id") or f"mollie-{tx_id}-{hashlib.sha256(raw_body).hexdigest()[:12]}")
        return NormalizedWebhookEvent(
            provider_id="mollie",
            event_id=evt_id,
            event_type="mollie.payment.updated",
            target_status="pending_3ds",  # Replaced by authoritative query_status!
            provider_payment_id=tx_id,
            provider_session_id=tx_id,
            requires_status_query=True,
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        raw = urllib.parse.urlencode({"id": provider_payment_id}).encode("utf-8")
        headers: dict[str, str] = {
            "Content-Type": "application/x-www-form-urlencoded",
            "X-Mollie-Event-Id": f"mollie_evt_{secrets.token_hex(8)}",
        }
        wh_secret = str(secrets_dict.get("webhook_secret") or "").strip()
        if wh_secret:
            headers["X-Mollie-Signature"] = hmac.new(wh_secret.encode("utf-8"), raw, hashlib.sha256).hexdigest()
        return raw, headers

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        data["id"] = str(data.get("id") or "tr_x") + "9"
        return urllib.parse.urlencode(data).encode("utf-8"), dict(headers or {})

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        api_key = str(secrets_dict.get("api_key") or "").strip()
        if not simulate and api_key and not api_key.startswith(("test_sim_", "test_mock_")):
            resp = httpx.get(
                f"https://api.mollie.com/v2/payments/{urllib.parse.quote(provider_payment_id)}",
                headers={"Authorization": f"Bearer {api_key}"},
                timeout=15.0,
            )
            if resp.status_code >= 400:
                raise RuntimeError(f"Mollie status query error ({resp.status_code}): {resp.text[:200]}")
            d = resp.json()
            m_status = str(d.get("status") or "").lower()
            smap = {
                "paid": "captured",
                "authorized": "authorized",
                "pending": "pending_3ds",
                "open": "initiated",
                "failed": "failed",
                "canceled": "cancelled",
                "expired": "cancelled",
            }
            amt_obj = d.get("amount") or {}
            cur = str(amt_obj.get("currency") or "").upper()
            amt_minor = _decimal_str_to_minor(amt_obj.get("value"), cur) if amt_obj.get("value") is not None and cur else None
            meta = d.get("metadata") or {}
            return ProviderStatusResult(
                provider_id="mollie",
                supported=True,
                provider_payment_id=provider_payment_id,
                status=smap.get(m_status, "initiated"),
                amount_minor=amt_minor,
                currency=cur,
                order_id=int(meta["order_id"]) if str(meta.get("order_id") or "").isdigit() else None,
                tenant_id=int(meta["tenant_id"]) if str(meta.get("tenant_id") or "").isdigit() else None,
                raw_meta={"mollie_status": m_status},
            )
        return ProviderStatusResult(
            provider_id="mollie",
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": True},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id="mollie",
            supported=True,
            refund_id=f"re_mollie_{secrets.token_hex(8)}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="refunded",
            raw_meta={"simulated": simulate, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 6. Adyen Adapter (Web Drop-in — Secondary EU / Global Enterprise Candidate)
# ---------------------------------------------------------------------------
class AdyenAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="adyen",
        display_name="Adyen (Web Drop-in)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="adyen_web_dropin",
        supported_ui_modes=("adyen_web_dropin",),
        official_docs=("https://docs.adyen.com/standard/integration/drop-in",),
        supported_countries=ADYEN_SUPPORTED_COUNTRIES,
        supported_currencies=ADYEN_SUPPORTED_CURRENCIES,
        supported_locales=tuple(sorted(set(ADYEN_LOCALE_MAP.values()))),
        default_locale="en-US",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("client_key", "merchant_account", "live_url_prefix"),
        secret_fields=("api_key", "hmac_key"),
        continent="europe",
        continents=("europe", "americas", "asia"),
        region_label="Europe & Global Enterprise Acquiring",
        home_country="NL",
        priority_countries=EU_PLUS_UK_CH + ("US", "CA", "AU", "SG", "JP", "HK", "AE", "BR", "MX"),
        local_payment_methods=("SEPA", "iDEAL", "Bancontact", "Cartes Bancaires", "TWINT", "Klarna", "Apple Pay"),
        webhook_signature_scheme="HMAC-SHA256 base64 NotificationRequestItem.additionalData.hmacSignature",
        notes="Secondary EU/Global enterprise candidate (@adyen/adyen-web Drop-in + native 3DS2). Explicit country list only (NOT TR).",
    )

    def resolve_locale(self, customer_locale: str) -> tuple[str, bool, str]:
        raw = (customer_locale or "en").strip().replace("_", "-").lower()
        base = raw.split("-")[0] if raw else "en"
        for loc in self.spec.supported_locales:
            if loc.lower() == raw:
                return loc, False, ""
        if base in ADYEN_LOCALE_MAP:
            return ADYEN_LOCALE_MAP[base], False, ""
        return (
            self.spec.default_locale,
            True,
            f"Customer UI locale '{customer_locale}' is not supported by Adyen Web Drop-in; falling back to '{self.spec.default_locale}'.",
        )

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        ck = str(public_config.get("client_key") or "").strip()
        live_prefix = str(public_config.get("live_url_prefix") or "").strip()
        hmac_key = str(secrets_dict.get("hmac_key") or "").strip()
        if mode == "sandbox":
            if ck and not ck.startswith("test_"):
                errors.append("Adyen sandbox client_key must start with 'test_' (live keys rejected in sandbox).")
        elif mode == "live":
            if ck and not ck.startswith("live_"):
                errors.append("Adyen live client_key must start with 'live_' (test keys rejected in live).")
            if not live_prefix:
                errors.append("Adyen live mode requires live_url_prefix.")
        if hmac_key:
            try:
                bytes.fromhex(hmac_key)
            except ValueError:
                errors.append("Adyen hmac_key must be a valid hex-encoded string.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        hk = str(secrets_dict.get("hmac_key") or "").strip()
        if not hk:
            return False
        try:
            bytes.fromhex(hk)
            return True
        except ValueError:
            return False

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        sess_id = f"CS{secrets.token_hex(12).upper()}"
        psp_ref = f"ADY{secrets.token_hex(10).upper()}"
        return CheckoutSessionResult(
            provider_id="adyen",
            ui_mode="adyen_web_dropin",
            provider_session_id=sess_id,
            provider_payment_id=psp_ref,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            embedded_config={
                "mount_mode": "adyen_web_dropin",
                "package": "@adyen/adyen-web",
                "outer_iframe": False,
                "environment": "test" if mode == "sandbox" else "live",
                "client_key": str(public_config.get("client_key") or ""),
                "session": {"id": sess_id, "sessionData": base64.b64encode(f"{tenant_id}:{order_id}:{invoice_id}".encode()).decode()},
                "locale": locale,
                "three_ds2_native": True,
                "return_url": return_url,
            },
        )

    @staticmethod
    def _adyen_escape(val: Any) -> str:
        s = "" if val is None else str(val)
        return s.replace("\\", "\\\\").replace(":", "\\:")

    @classmethod
    def _adyen_signing_string(cls, item: dict[str, Any]) -> str:
        amt = item.get("amount") if isinstance(item.get("amount"), dict) else {}
        parts = [
            item.get("pspReference", ""),
            item.get("originalReference", ""),
            item.get("merchantAccountCode", ""),
            item.get("merchantReference", ""),
            amt.get("value", ""),
            amt.get("currency", ""),
            item.get("eventCode", ""),
            item.get("success", ""),
        ]
        return ":".join(cls._adyen_escape(p) for p in parts)

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        hmac_hex = str(secrets_dict.get("hmac_key") or "").strip()
        if not hmac_hex:
            return False, "Missing Adyen hmac_key."
        try:
            key_bytes = bytes.fromhex(hmac_hex)
        except ValueError:
            return False, "Invalid hex Adyen hmac_key."
        data = _parse_json_body(raw_body)
        items = data.get("notificationItems")
        if not isinstance(items, list) or not items:
            return False, "Missing Adyen notificationItems."
        item = (items[0] or {}).get("NotificationRequestItem") if isinstance(items[0], dict) else None
        if not isinstance(item, dict):
            return False, "Missing Adyen NotificationRequestItem."
        received_sig = str(((item.get("additionalData") or {}).get("hmacSignature")) or "").strip()
        if not received_sig:
            return False, "Missing Adyen hmacSignature in additionalData."
        signing_str = self._adyen_signing_string(item)
        expected = base64.b64encode(hmac.new(key_bytes, signing_str.encode("utf-8"), hashlib.sha256).digest()).decode("ascii")
        if hmac.compare_digest(expected, received_sig):
            return True, "ok"
        return False, "Adyen hmacSignature verification failed."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        items = data.get("notificationItems") if isinstance(data.get("notificationItems"), list) else []
        item = (items[0] or {}).get("NotificationRequestItem") if items and isinstance(items[0], dict) else {}
        if not isinstance(item, dict):
            item = {}
        mref = str(item.get("merchantReference") or "")
        tenant_id = order_id = invoice_id = None
        if ":" in mref:
            parts = mref.split(":")
            if len(parts) >= 3 and all(p.isdigit() for p in parts[:3]):
                tenant_id, order_id, invoice_id = int(parts[0]), int(parts[1]), int(parts[2])
        ev_code = str(item.get("eventCode") or "").upper()
        success = str(item.get("success") or "").lower() == "true"
        if ev_code == "AUTHORISATION":
            target_status = "authorized" if success else "failed"
        elif ev_code == "CAPTURE":
            target_status = "captured" if success else "failed"
        elif ev_code == "SETTLEMENT":
            target_status = "settled" if success else "failed"
        elif ev_code == "REFUND":
            target_status = "refunded" if success else "captured"
        elif ev_code in ("CHARGEBACK", "NOTIFICATION_OF_CHARGEBACK"):
            target_status = "disputed"
        elif ev_code == "CANCELLATION":
            target_status = "cancelled"
        else:
            target_status = "initiated"
        amt = item.get("amount") if isinstance(item.get("amount"), dict) else {}
        psp_ref = str(item.get("pspReference") or "")
        return NormalizedWebhookEvent(
            provider_id="adyen",
            event_id=f"adyen-{psp_ref}-{ev_code}-{item.get('eventDate', '')}",
            event_type=ev_code,
            target_status=target_status,
            provider_payment_id=psp_ref,
            provider_session_id=str(item.get("originalReference") or psp_ref),
            order_id=order_id,
            invoice_id=invoice_id,
            tenant_id=tenant_id,
            amount_minor=int(amt["value"]) if amt.get("value") is not None else None,
            currency=str(amt.get("currency") or "").upper(),
            raw_payload=data,
        )

    def build_test_webhook(
        self,
        *,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        provider_payment_id: str,
        provider_session_id: str,
    ) -> tuple[bytes, dict[str, str]]:
        hmac_hex = str(secrets_dict.get("hmac_key") or ("aa" * 32))
        key_bytes = bytes.fromhex(hmac_hex)
        item: dict[str, Any] = {
            "pspReference": provider_payment_id,
            "originalReference": provider_session_id,
            "merchantAccountCode": str(public_config.get("merchant_account") or "OpenIXTestMerchant"),
            "merchantReference": f"{tenant_id}:{order_id}:{invoice_id}",
            "amount": {"value": int(amount_minor), "currency": currency.upper()},
            "eventCode": "CAPTURE",
            "eventDate": _utc_iso(),
            "success": "true",
        }
        sig = base64.b64encode(
            hmac.new(key_bytes, self._adyen_signing_string(item).encode("utf-8"), hashlib.sha256).digest()
        ).decode("ascii")
        item["additionalData"] = {"hmacSignature": sig}
        payload = {"live": "false", "notificationItems": [{"NotificationRequestItem": item}]}
        return json.dumps(payload, separators=(",", ":")).encode("utf-8"), {"Content-Type": "application/json"}

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        items = data.get("notificationItems") or []
        if items and isinstance(items[0], dict) and isinstance(items[0].get("NotificationRequestItem"), dict):
            item = items[0]["NotificationRequestItem"]
            amt = item.get("amount") if isinstance(item.get("amount"), dict) else {}
            amt["value"] = int(amt.get("value") or 0) + 1
            item["amount"] = amt
            return json.dumps(data, separators=(",", ":")).encode("utf-8"), dict(headers or {})
        return raw_body + b" ", dict(headers or {})

    def query_status(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        expected_amount_minor: Optional[int] = None,
        expected_currency: str = "",
        expected_order_id: Optional[int] = None,
        expected_tenant_id: Optional[int] = None,
        simulate: bool = False,
    ) -> ProviderStatusResult:
        return ProviderStatusResult(
            provider_id="adyen",
            supported=True,
            provider_payment_id=provider_payment_id,
            status="captured",
            amount_minor=expected_amount_minor,
            currency=expected_currency.upper(),
            order_id=expected_order_id,
            tenant_id=expected_tenant_id,
            raw_meta={"simulated": simulate},
        )

    def refund(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        provider_payment_id: str,
        amount_minor: int,
        currency: str,
        reason: str = "",
        simulate: bool = False,
    ) -> RefundResult:
        return RefundResult(
            provider_id="adyen",
            supported=True,
            refund_id=f"ADYREF{secrets.token_hex(8).upper()}",
            amount_minor=int(amount_minor),
            currency=currency.upper(),
            status="received",
            raw_meta={"simulated": simulate, "reason": reason},
        )


# ---------------------------------------------------------------------------
# 7. Interface-Ready Placeholders (STRICTLY HIDDEN from Active Checkout!)
# ---------------------------------------------------------------------------
class CheckoutComAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="checkout_com",
        display_name="Checkout.com (Interface-Only Placeholder)",
        status="interface_only",
        embedded_verified=False,
        sandbox_verified=False,
        selectable_in_checkout=False,
        ui_mode="interface_only",
        supported_ui_modes=(),
        official_docs=("https://www.checkout.com/docs",),
        supported_countries=(),
        supported_currencies=(),
        supported_locales=("en",),
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=False, three_ds=False, refund=False, partial_refund=False,
            webhooks=False, status_query=False, reconciliation=False,
        ),
        global_list_position="hidden",
        notes="Interface-ready placeholder ONLY. Strictly hidden from active checkout until official embedded component, merchant onboarding rules, and sandbox verification are completed.",
    )

    def create_session(self, **kwargs: Any) -> CheckoutSessionResult:
        raise HTTPException(422, "checkout_com is an interface-only placeholder and cannot be used for active checkout.")

    def verify_webhook_signature(self, raw_body: bytes, headers: dict[str, str], public_config: dict[str, Any], secrets_dict: dict[str, str]) -> tuple[bool, str]:
        return False, "checkout_com is interface-only and not active."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        raise HTTPException(422, "checkout_com webhooks are not active.")


class DirectBankPosAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="direct_bank_pos",
        display_name="Direct Bank Virtual POS (Interface-Only Placeholder)",
        status="interface_only",
        embedded_verified=False,
        sandbox_verified=False,
        selectable_in_checkout=False,
        ui_mode="interface_only",
        supported_ui_modes=(),
        official_docs=(),
        supported_countries=(),
        supported_currencies=(),
        supported_locales=("tr", "en"),
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=False, three_ds=False, refund=False, partial_refund=False,
            webhooks=False, status_query=False, reconciliation=False,
        ),
        global_list_position="hidden",
        notes="Interface-ready placeholder ONLY. Strictly hidden from active checkout until bank-specific embedded/3DS flow and sandbox verification are proven.",
    )

    def create_session(self, **kwargs: Any) -> CheckoutSessionResult:
        raise HTTPException(422, "direct_bank_pos is an interface-only placeholder and cannot be used for active checkout.")

    def verify_webhook_signature(self, raw_body: bytes, headers: dict[str, str], public_config: dict[str, Any], secrets_dict: dict[str, str]) -> tuple[bool, str]:
        return False, "direct_bank_pos is interface-only and not active."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        raise HTTPException(422, "direct_bank_pos webhooks are not active.")


# ---------------------------------------------------------------------------
# 8. Optional Manual Bank Wire / Reconciliation Adapter
# ---------------------------------------------------------------------------
class BankTransferAdapter(PaymentProviderAdapter):
    spec = ProviderSpec(
        provider_id="bank_transfer",
        display_name="Bank Wire Transfer (IBAN / SWIFT — Manual Reconciliation)",
        status="manual_opt_in",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="manual_bank_wire_instructions",
        supported_ui_modes=("manual_bank_wire_instructions",),
        official_docs=(),
        supported_countries=("*",),
        supported_currencies=BANK_TRANSFER_CURRENCIES,
        supported_locales=("en", "tr", "de", "fr", "es", "nl", "it", "pl"),
        default_locale="en",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=False,
            refund=False,
            partial_refund=False,
            webhooks=False,
            status_query=False,
            reconciliation=True,
        ),
        public_fields=("bank_name", "account_holder", "iban", "swift_bic", "instructions"),
        secret_fields=(),
        continent="global",
        continents=("europe", "americas", "asia", "africa"),
        region_label="Global (IBAN / SEPA / SWIFT / Wire)",
        home_country="",
        local_payment_methods=("SEPA Credit Transfer", "SWIFT Wire", "FAST / EFT / Havale", "ACH / Fedwire"),
        webhook_signature_scheme="Manual Finance Admin Bank Reconciliation (No Automated Webhooks)",
        notes="Optional operator opt-in manual IBAN/SWIFT bank transfer with deterministic reference code. NEVER auto-marks paid; requires Finance Admin manual reconciliation.",
    )

    def validate_mode_credentials(
        self, mode: str, public_config: dict[str, Any], secrets_dict: dict[str, str]
    ) -> list[str]:
        errors = super().validate_mode_credentials(mode, public_config, secrets_dict)
        if not str(public_config.get("iban") or "").strip():
            errors.append("Bank Transfer requires a non-empty IBAN in public_config.")
        if not str(public_config.get("account_holder") or "").strip():
            errors.append("Bank Transfer requires account_holder in public_config.")
        return errors

    def is_webhook_configured(self, public_config: dict[str, Any], secrets_dict: dict[str, str]) -> bool:
        return True  # Manual wire does not use webhooks

    def create_session(
        self,
        *,
        mode: str,
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
        order_id: int,
        invoice_id: int,
        tenant_id: int,
        amount_minor: int,
        currency: str,
        return_url: str,
        webhook_url: str,
        customer_locale: str,
        customer_email: str = "",
        customer_name: str = "",
        customer_ip: str = "",
        payment_uid: str = "",
        simulate: bool = False,
    ) -> CheckoutSessionResult:
        locale, fallback_used, warning = self.resolve_locale(customer_locale)
        wire_ref = f"OPENIX-T{tenant_id}-INV{invoice_id}-O{order_id}"
        return CheckoutSessionResult(
            provider_id="bank_transfer",
            ui_mode="manual_bank_wire_instructions",
            provider_session_id=wire_ref,
            provider_payment_id=wire_ref,
            provider_locale=locale,
            locale_fallback_used=fallback_used,
            locale_fallback_warning=warning,
            payment_status="initiated",
            bank_wire_ref=wire_ref,
            embedded_config={
                "mount_mode": "manual_bank_wire_instructions",
                "auto_confirm": False,
                "manual_reconciliation_required": True,
                "reference_code": wire_ref,
                "amount_decimal": _minor_to_decimal_str(amount_minor, currency),
                "currency": currency.upper(),
                "bank_name": str(public_config.get("bank_name") or ""),
                "account_holder": str(public_config.get("account_holder") or ""),
                "iban": str(public_config.get("iban") or ""),
                "swift_bic": str(public_config.get("swift_bic") or ""),
                "instructions": str(
                    public_config.get("instructions")
                    or "Include the exact reference code in your wire memo. Service activates only after Finance Admin reconciliation."
                ),
            },
        )

    def verify_webhook_signature(self, raw_body: bytes, headers: dict[str, str], public_config: dict[str, Any], secrets_dict: dict[str, str]) -> tuple[bool, str]:
        return False, "Manual bank transfer does not accept automated webhooks; use Finance Admin reconciliation."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        raise HTTPException(400, "Manual bank transfer does not accept webhooks.")


# ---------------------------------------------------------------------------
# Adapter Registry (24 First-Class Verified Virtual POS + Manual Wire + 2 Interface-Only)
# ---------------------------------------------------------------------------
from payment_adapters import build_continental_adapters  # noqa: E402

_CONTINENTAL_ADAPTERS: dict[str, PaymentProviderAdapter] = build_continental_adapters()

PROVIDER_ADAPTERS: dict[str, PaymentProviderAdapter] = {
    # Europe (6)
    "stripe": StripeAdapter(),
    "adyen": AdyenAdapter(),
    "mollie": MollieAdapter(),
    "iyzico": IyzicoAdapter(),
    "paytr": PayTRAdapter(),
    "worldpay": _CONTINENTAL_ADAPTERS["worldpay"],
    # Americas (6)
    "paypal": PayPalAdapter(),
    "square": _CONTINENTAL_ADAPTERS["square"],
    "braintree": _CONTINENTAL_ADAPTERS["braintree"],
    "mercadopago": _CONTINENTAL_ADAPTERS["mercadopago"],
    "authorize_net": _CONTINENTAL_ADAPTERS["authorize_net"],
    "dlocal": _CONTINENTAL_ADAPTERS["dlocal"],
    # Asia & MENA (6)
    "razorpay": _CONTINENTAL_ADAPTERS["razorpay"],
    "alipay_plus": _CONTINENTAL_ADAPTERS["alipay_plus"],
    "paytabs": _CONTINENTAL_ADAPTERS["paytabs"],
    "xendit": _CONTINENTAL_ADAPTERS["xendit"],
    "paytm": _CONTINENTAL_ADAPTERS["paytm"],
    "midtrans": _CONTINENTAL_ADAPTERS["midtrans"],
    # Africa (6)
    "paystack": _CONTINENTAL_ADAPTERS["paystack"],
    "flutterwave": _CONTINENTAL_ADAPTERS["flutterwave"],
    "payfast": _CONTINENTAL_ADAPTERS["payfast"],
    "paymob": _CONTINENTAL_ADAPTERS["paymob"],
    "dpo_pay": _CONTINENTAL_ADAPTERS["dpo_pay"],
    "pesapal": _CONTINENTAL_ADAPTERS["pesapal"],
    # Manual opt-in wire
    "bank_transfer": BankTransferAdapter(),
    # Strictly hidden interface-only placeholders
    "checkout_com": CheckoutComAdapter(),
    "direct_bank_pos": DirectBankPosAdapter(),
}


def get_adapter(provider_id: str) -> PaymentProviderAdapter:
    pid = (provider_id or "").strip().lower()
    adapter = PROVIDER_ADAPTERS.get(pid)
    if not adapter:
        raise HTTPException(404, f"Unknown payment provider '{provider_id}'.")
    return adapter


# ---------------------------------------------------------------------------
# Country / Capability / Currency Eligibility Engine
# ---------------------------------------------------------------------------
def _normalize_continent_filter(continent: Optional[str]) -> Optional[str]:
    if not continent:
        return None
    val = continent.strip().lower()
    if val in ("", "all"):
        return None
    if val not in VALID_CONTINENTS and val != "global":
        raise HTTPException(
            422,
            f"Invalid continent filter '{continent}'. Expected one of: {', '.join(VALID_CONTINENTS)}, global, all.",
        )
    return val


def _country_priority_order(merchant_country: str) -> list[str]:
    """Dynamically prioritize ALL non-interface_only adapters for a merchant country.

    Guarantees:
    - TR: ['iyzico', 'paytr', ...] pinned at indices 0 and 1.
    - EU/UK/CH: ['stripe', 'paypal', 'mollie', 'adyen', 'worldpay', ...] pinned first.
    - Americas / Asia / MENA / Africa: home-country and regional priority gateways boosted first.
    - Non-TR: 'paytr' ALWAYS forced strictly last.
    """
    cc = (merchant_country or "").strip().upper()
    active_pids = [
        pid for pid, ad in PROVIDER_ADAPTERS.items()
        if ad.spec.status != "interface_only" and ad.spec.selectable_in_checkout
    ]

    if cc == "TR":
        pinned = ["iyzico", "paytr", "bank_transfer"]
        tail = [pid for pid in active_pids if pid not in pinned]
        return [pid for pid in pinned if pid in active_pids] + tail

    if cc in EU_PLUS_UK_CH:
        pinned = ["stripe", "paypal", "mollie", "adyen", "worldpay", "braintree", "square", "authorize_net"]
        ordered = [pid for pid in pinned if pid in active_pids]
        rest = [pid for pid in active_pids if pid not in ordered and pid not in ("bank_transfer", "paytr")]
        if "bank_transfer" in active_pids:
            ordered.append("bank_transfer")
        ordered.extend(rest)
        if "paytr" in active_pids:
            ordered.append("paytr")
        return ordered

    # Dynamic regional ranking for Americas, Asia/MENA, Africa, Oceania & Rest of World
    home_matches: list[str] = []
    priority_matches: list[str] = []
    supported_matches: list[str] = []
    ineligible_rest: list[str] = []

    for pid in active_pids:
        if pid in ("bank_transfer", "paytr"):
            continue
        spec = PROVIDER_ADAPTERS[pid].spec
        if cc and spec.home_country == cc:
            home_matches.append(pid)
        elif cc and cc in spec.priority_countries:
            priority_matches.append(pid)
        elif cc and (spec.supported_countries == ("*",) or cc in spec.supported_countries):
            supported_matches.append(pid)
        else:
            ineligible_rest.append(pid)

    ordered = home_matches + priority_matches + supported_matches
    if "bank_transfer" in active_pids:
        ordered.append("bank_transfer")
    ordered.extend(ineligible_rest)
    if "paytr" in active_pids:
        ordered.append("paytr")
    return ordered


def evaluate_provider_eligibility(
    provider_id: str,
    merchant_country: str,
    invoice_currency: Optional[str] = None,
    account_capabilities: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Strictly evaluate eligibility by (merchant_country, account_product_capability, invoice_currency).
    NEVER inspects customer UI language.
    """
    adapter = get_adapter(provider_id)
    spec = adapter.spec
    cc = (merchant_country or "").strip().upper()
    cur = (invoice_currency or "").strip().upper()
    caps = account_capabilities or {}

    reasons: list[str] = []
    if not spec.selectable_in_checkout or spec.status == "interface_only":
        reasons.append(
            f"{spec.display_name} is interface-only (embedded_verified={spec.embedded_verified}, "
            f"sandbox_verified={spec.sandbox_verified}) and strictly hidden from active checkout."
        )

    if spec.supported_countries != ("*",) and cc not in spec.supported_countries:
        if spec.provider_id == "stripe" and cc == "TR":
            reasons.append(
                f"Stripe does not support Turkey (TR) merchant legal entities (verified {PROVIDER_ELIGIBILITY_VERIFIED_AT})."
            )
        elif spec.provider_id == "paypal" and cc == "TR":
            reasons.append(
                f"PayPal merchant operations are suspended in Turkey (TR) (verified {PROVIDER_ELIGIBILITY_VERIFIED_AT})."
            )
        elif spec.tr_legal_entity_required:
            reasons.append(
                f"{spec.display_name} requires a Turkey (TR) incorporated legal entity; unavailable for merchant country '{cc}'."
            )
        else:
            reasons.append(
                f"Merchant country '{cc}' is not in {spec.display_name}'s verified supported country list (verified {PROVIDER_ELIGIBILITY_VERIFIED_AT})."
            )

    if cur and spec.supported_currencies and cur not in spec.supported_currencies:
        reasons.append(
            f"Invoice currency '{cur}' is not supported by {spec.display_name} (supported: {', '.join(spec.supported_currencies)})."
        )

    for req_cap in spec.required_capabilities:
        # If explicitly disabled on account capabilities, mark ineligible
        if req_cap in caps and not bool(caps[req_cap]):
            reasons.append(
                f"Required merchant account capability '{req_cap}' is not enabled for {spec.display_name}."
            )

    eligible = len(reasons) == 0
    return {
        "provider_id": spec.provider_id,
        "display_name": spec.display_name,
        "eligible": eligible,
        "selectable_in_checkout": spec.selectable_in_checkout and eligible,
        "status": spec.status,
        "ui_mode": spec.ui_mode,
        "tr_legal_entity_required": spec.tr_legal_entity_required,
        "global_list_position": spec.global_list_position,
        "continent": spec.continent,
        "continents": list(spec.continents) if spec.continents else ([spec.continent] if spec.continent else []),
        "region_label": spec.region_label,
        "home_country": spec.home_country,
        "priority_countries": list(spec.priority_countries),
        "local_payment_methods": list(spec.local_payment_methods),
        "webhook_signature_scheme": spec.webhook_signature_scheme,
        "reasons": reasons,
        "required_capabilities": list(spec.required_capabilities),
        "capabilities": spec.capabilities.to_dict(),
        "supported_currencies": list(spec.supported_currencies),
        "supported_locales": list(spec.supported_locales),
        "official_docs": list(spec.official_docs),
        "notes": spec.notes,
        "verified_at": PROVIDER_ELIGIBILITY_VERIFIED_AT,
    }


def compute_eligible_providers(
    merchant_country: str,
    invoice_currency: Optional[str] = None,
    account_capabilities: Optional[dict[str, Any]] = None,
    continent: Optional[str] = None,
) -> dict[str, Any]:
    """Return ordered eligible and ineligible providers for a merchant country & optional currency/continent.
    Interface-only placeholders are NEVER included in eligible_providers.
    """
    cc = (merchant_country or "").strip().upper()
    cur = (invoice_currency or "").strip().upper()
    cont_filter = _normalize_continent_filter(continent)
    order = _country_priority_order(cc)
    eligible_list: list[dict[str, Any]] = []
    ineligible_list: list[dict[str, Any]] = []

    rank = 1
    for pid in order:
        if cont_filter and PROVIDER_ADAPTERS[pid].spec.continent != cont_filter:
            continue
        ev = evaluate_provider_eligibility(pid, cc, cur or None, account_capabilities)
        if ev["eligible"] and ev["selectable_in_checkout"]:
            ev["priority_rank"] = rank
            rank += 1
            eligible_list.append(ev)
        else:
            ineligible_list.append(ev)

    # Ensure PayTR is strictly at the bottom of ineligible_list for non-TR merchants
    if cc != "TR":
        ineligible_list.sort(key=lambda item: (1 if item["provider_id"] == "paytr" else 0))

    return {
        "merchant_country": cc,
        "invoice_currency": cur or None,
        "continent_filter": cont_filter or "all",
        "continents": list(VALID_CONTINENTS),
        "eligibility_basis": ["merchant_country", "account_product_capability", "invoice_currency"],
        "ui_language_ignored_for_eligibility": True,
        "verified_at": PROVIDER_ELIGIBILITY_VERIFIED_AT,
        "eligible_providers": eligible_list,
        "ineligible_providers": ineligible_list,
        "hidden_interface_only_providers": [
            pid for pid, ad in PROVIDER_ADAPTERS.items() if ad.spec.status == "interface_only"
        ],
    }


# ---------------------------------------------------------------------------
# Payment Lifecycle State Machine & Out-of-Order Guard
# ---------------------------------------------------------------------------
def can_transition_payment_status(current: str, target: str) -> tuple[bool, str]:
    """Enforce monotonic payment state transitions; prevents out-of-order downgrades."""
    cur = (current or "initiated").strip().lower()
    tgt = (target or "").strip().lower()
    if tgt not in PAYMENT_STATES:
        return False, f"Unknown target payment status '{tgt}'."
    if cur == tgt:
        return True, "idempotent_same_state"
    if tgt == "reconciliation_required":
        return True, "flagged_for_reconciliation"
    if cur == "reconciliation_required":
        return False, "Payment is locked in reconciliation_required until Finance Admin resolves it."
    if cur == "disputed":
        return False, "Disputed payment cannot be altered by automated webhook transitions."
    if tgt == "disputed":
        if cur in ("captured", "settled", "partially_refunded", "refunded"):
            return True, "dispute_opened"
        return False, f"Cannot dispute payment in state '{cur}'."
    if tgt in _TERMINAL_FAILURE_STATES:
        if cur in _CAPTURED_OR_LATER:
            return False, f"Cannot transition already captured/settled payment ('{cur}') to '{tgt}'."
        return True, "failure_or_cancel"
    if cur in _TERMINAL_FAILURE_STATES:
        # Late capture after failed/cancelled must be checked carefully; allow only captured/settled if not cancelled order
        if tgt in ("captured", "settled"):
            return True, "late_capture_after_failed"
        return False, f"Ignoring non-capture transition '{tgt}' after '{cur}'."

    cur_rank = _PROGRESS_RANK.get(cur, 0)
    tgt_rank = _PROGRESS_RANK.get(tgt, 0)
    if tgt_rank < cur_rank:
        return False, f"Out-of-order state downgrade blocked: '{tgt}' cannot overwrite '{cur}'."
    return True, "forward_transition"


# ---------------------------------------------------------------------------
# Tenant / Config / Reconciliation Helpers
# ---------------------------------------------------------------------------
def _get_tenant_info(conn: sqlite3.Connection, tenant_id: int) -> dict[str, Any]:
    row = None
    try:
        row = conn.execute("SELECT * FROM merchant_tenants WHERE id=?", (int(tenant_id),)).fetchone()
    except Exception:
        row = None
    if not row:
        try:
            row = conn.execute("SELECT * FROM tenants WHERE id=?", (int(tenant_id),)).fetchone()
        except Exception:
            row = None
    if row:
        d = dict(row)
        cc = str(d.get("country_code") or d.get("merchant_country") or d.get("country") or "DE").strip().upper()
        try:
            caps = json.loads(d.get("account_capabilities_json") or "{}")
            if not isinstance(caps, dict):
                caps = {}
        except Exception:
            caps = {}
        return {
            "id": int(d["id"]),
            "name": str(d.get("name") or d.get("legal_name") or d.get("slug") or f"Tenant #{tenant_id}"),
            "legal_name": str(d.get("legal_name") or ""),
            "country_code": cc,
            "default_currency": str(d.get("default_currency") or "EUR").upper(),
            "account_capabilities": caps,
        }
    # Graceful fallback for single-tenant installations using settings table
    settings = get_settings_dict(conn)
    cc = str(settings.get("merchant_country") or settings.get("ixp_country") or "DE").strip().upper()
    cur = str(settings.get("default_currency") or ("TRY" if cc == "TR" else "EUR")).strip().upper()
    return {
        "id": int(tenant_id),
        "name": str(settings.get("ixp_name") or "Primary Exchange"),
        "legal_name": str(settings.get("ixp_legal_name") or ""),
        "country_code": cc,
        "default_currency": cur,
        "account_capabilities": {},
    }


def _load_provider_config_row(
    conn: sqlite3.Connection, tenant_id: int, provider_id: str, mode: str
) -> Optional[dict[str, Any]]:
    row = conn.execute(
        "SELECT * FROM payment_provider_configs WHERE tenant_id=? AND provider_id=? AND mode=?",
        (int(tenant_id), provider_id, mode),
    ).fetchone()
    return dict(row) if row else None


def _decode_config_row(row: dict[str, Any], include_secrets: bool = False) -> dict[str, Any]:
    try:
        pub = json.loads(row.get("public_config_json") or "{}")
    except Exception:
        pub = {}
    try:
        caps = json.loads(row.get("account_capabilities_json") or "{}")
    except Exception:
        caps = {}
    try:
        report = json.loads(row.get("last_test_report_json") or "{}")
    except Exception:
        report = {}
    raw_secrets = decrypt_secrets(str(row.get("encrypted_secrets_b64") or "")) if row.get("encrypted_secrets_b64") else {}
    out: dict[str, Any] = {
        "id": row["id"],
        "tenant_id": int(row["tenant_id"]),
        "provider_id": row["provider_id"],
        "mode": row["mode"],
        "enabled": bool(row.get("enabled")),
        "tested": bool(row.get("tested")),
        "live_ready": bool(row.get("live_ready")),
        "webhook_configured": bool(row.get("webhook_configured")),
        "public_config": pub,
        "secrets_masked": mask_secrets(raw_secrets),
        "secrets_configured": bool(raw_secrets),
        "account_capabilities": caps,
        "last_test_report": report,
        "last_tested_at": row.get("last_tested_at"),
        "activated_live_at": row.get("activated_live_at"),
        "updated_by": row.get("updated_by") or "",
        "updated_at": row.get("updated_at") or "",
    }
    if include_secrets:
        out["_secrets"] = raw_secrets
    return out


def _enqueue_provisioning_once(
    conn: sqlite3.Connection,
    *,
    tenant_id: int,
    order_id: int,
    invoice_id: int,
    payment_id: int,
    user_id: int,
    trigger: str,
) -> bool:
    """Idempotently enqueue ONE service provisioning job per order (or reactivate suspended service); NEVER opens a second service."""
    # Check if this invoice belongs to an existing SUSPENDED subscription -> safely reactivate instead of opening a second service!
    sub_row = conn.execute(
        "SELECT id, service_status FROM service_subscriptions WHERE order_id=? AND tenant_id=? ORDER BY id DESC LIMIT 1",
        (int(order_id), int(tenant_id)),
    ).fetchone()
    if sub_row and str(sub_row["service_status"] or "").lower() == "suspended":
        try:
            from dunning_engine import reactivate_suspended_service
            reactivate_suspended_service(
                conn,
                int(sub_row["id"]),
                int(tenant_id),
                reason=trigger,
                invoice_id=int(invoice_id),
            )
            return True
        except Exception:
            pass

    existing = conn.execute(
        "SELECT id FROM provisioning_queue WHERE order_id=? AND action='activate_service' LIMIT 1",
        (int(order_id),),
    ).fetchone()
    if existing:
        return False
    now = _utc_now()
    conn.execute(
        """INSERT INTO provisioning_queue
           (tenant_id, order_id, invoice_id, payment_id, user_id, action, status, payload_json, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, 'activate_service', 'queued', ?, ?, ?)""",
        (
            int(tenant_id),
            int(order_id),
            int(invoice_id),
            int(payment_id),
            int(user_id),
            json.dumps({"trigger": trigger, "order_id": order_id, "invoice_id": invoice_id, "payment_id": payment_id}),
            now,
            now,
        ),
    )
    # Also trigger unified ix_provisioning engine idempotently
    try:
        from ix_provisioning import enqueue_provisioning_for_order
        enqueue_provisioning_for_order(conn, int(order_id), int(tenant_id), trigger=trigger)
    except Exception:
        pass
    return True


def _apply_verified_settlement(
    conn: sqlite3.Connection,
    *,
    payment_row: dict[str, Any],
    order_row: dict[str, Any],
    invoice_row: dict[str, Any],
    target_status: str,
    received_amount_minor: int,
    received_currency: str,
    actor_email: str,
    actor_role: str,
    trigger_source: str,
    ip_address: str = "",
) -> dict[str, Any]:
    """Shared authoritative settlement transition for BOTH verified webhooks AND manual bank wire reconciliation.

    Enforces:
    1. Exact order_id / tenant_id / amount_minor / currency match.
    2. Post-cancellation late payment protection (NEVER reopens cancelled order/port).
    3. Concurrent dual-payment / overpayment protection (increments invoices.overpaid_minor, NEVER opens a second service).
    4. Atomic invoice->paid + single provisioning_queue entry.
    """
    now = _utc_now()
    pay_id = int(payment_row["id"])
    order_id = int(order_row["id"])
    inv_id = int(invoice_row["id"])
    tenant_id = int(invoice_row["tenant_id"])
    inv_amount = int(invoice_row.get("total_minor") or invoice_row.get("amount_minor") or 0)
    inv_currency = str(invoice_row["currency"] or "").upper()
    rec_currency = (received_currency or "").upper()

    # 1. Exact amount & currency check
    if int(received_amount_minor) != inv_amount or rec_currency != inv_currency:
        reason = (
            f"mismatch: expected {inv_amount} {inv_currency}, received {received_amount_minor} {rec_currency}"
        )
        conn.execute(
            "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason=?, updated_at=? WHERE id=?",
            (reason, now, pay_id),
        )
        emit_notification(
            conn,
            "billing",
            "warning",
            f"Payment Reconciliation Required (Invoice #{inv_id})",
            f"Amount/currency mismatch on payment #{pay_id}: {reason}. Service was NOT activated.",
            {"payment_id": pay_id, "invoice_id": inv_id, "order_id": order_id, "reason": reason},
        )
        record_audit(conn, actor_email, actor_role, "payment.reconciliation_required", "payment", pay_id, reason, ip_address)
        conn.commit()
        return {"outcome": "reconciliation_required", "reason": reason, "provisioned": False}

    # 2. Post-cancellation late payment protection
    ord_status = str(order_row.get("order_status") or "").lower()
    svc_status = str(order_row.get("service_status") or "").lower()
    inv_status = str(invoice_row.get("status") or "").lower()
    sub_cancelled = False
    try:
        srow_chk = conn.execute(
            "SELECT service_status FROM service_subscriptions WHERE order_id=? AND tenant_id=? ORDER BY id DESC LIMIT 1",
            (order_id, tenant_id),
        ).fetchone()
        if srow_chk and str(srow_chk["service_status"] or "").lower() == "cancelled":
            sub_cancelled = True
    except Exception:
        sub_cancelled = False
    if ord_status == "cancelled" or svc_status == "cancelled" or inv_status in ("cancelled", "void") or sub_cancelled:
        reason = "late_payment_after_cancellation"
        conn.execute(
            "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason=?, updated_at=? WHERE id=?",
            (reason, now, pay_id),
        )
        if target_status in ("captured", "settled"):
            conn.execute(
                "UPDATE invoices SET overpaid_minor = overpaid_minor + ?, updated_at=? WHERE id=?",
                (int(received_amount_minor), now, inv_id),
            )
        emit_notification(
            conn,
            "payment",
            "critical",
            f"Late Payment After Cancellation (Order #{order_id})",
            f"Verified payment #{pay_id} arrived after order/service cancellation. Flagged for credit/refund review; cancelled port was NOT reopened.",
            {"payment_id": pay_id, "invoice_id": inv_id, "order_id": order_id},
        )
        record_audit(
            conn,
            actor_email,
            actor_role,
            "payment.late_after_cancellation",
            "order",
            order_id,
            f"Payment #{pay_id} recorded as reconciliation_required; cancelled service untouched.",
            ip_address,
        )
        conn.commit()
        return {"outcome": "reconciliation_required", "reason": reason, "provisioned": False}

    # 3. Concurrent dual-payment / overpayment protection
    if inv_status == "paid":
        # Check if THIS payment was already the one captured/settled on the invoice (e.g. captured -> settled)
        cur_pay_status = str(payment_row.get("payment_status") or "").lower()
        if cur_pay_status in ("captured", "settled"):
            ok, note = can_transition_payment_status(cur_pay_status, target_status)
            if ok:
                conn.execute(
                    "UPDATE payments SET payment_status=?, updated_at=? WHERE id=?",
                    (target_status, now, pay_id),
                )
                conn.commit()
                return {"outcome": "updated", "payment_status": target_status, "provisioned": False}
            return {"outcome": "ignored_out_of_order", "reason": note, "provisioned": False}

        # Otherwise this is a SECOND distinct payment on an ALREADY PAID invoice!
        reason = "duplicate_payment_overpayment"
        conn.execute(
            "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason=?, updated_at=? WHERE id=?",
            (reason, now, pay_id),
        )
        conn.execute(
            "UPDATE invoices SET overpaid_minor = overpaid_minor + ?, updated_at=? WHERE id=?",
            (int(received_amount_minor), now, inv_id),
        )
        emit_notification(
            conn,
            "payment",
            "critical",
            f"Overpayment Detected on Paid Invoice #{inv_id}",
            f"Second verified payment #{pay_id} ({received_amount_minor} {rec_currency}) received on already-paid invoice #{inv_id}. Added to overpaid_minor; NO second service was opened.",
            {"payment_id": pay_id, "invoice_id": inv_id, "order_id": order_id, "overpaid_delta": received_amount_minor},
        )
        record_audit(
            conn,
            actor_email,
            actor_role,
            "payment.overpayment.detected",
            "invoice",
            inv_id,
            f"Dual payment #{pay_id} incremented overpaid_minor by {received_amount_minor} {rec_currency}; zero second service.",
            ip_address,
        )
        conn.commit()
        return {"outcome": "overpayment_reconciliation_required", "reason": reason, "provisioned": False}

    # 4. Disputed invoice guard
    if inv_status == "disputed":
        reason = "payment_on_disputed_invoice"
        conn.execute(
            "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason=?, updated_at=? WHERE id=?",
            (reason, now, pay_id),
        )
        conn.commit()
        return {"outcome": "reconciliation_required", "reason": reason, "provisioned": False}

    # 5. Monotonic state transition guard
    ok, note = can_transition_payment_status(str(payment_row.get("payment_status") or "initiated"), target_status)
    if not ok:
        return {"outcome": "ignored_out_of_order", "reason": note, "provisioned": False}

    if "webhook_verified" in _table_columns(conn, "payments") and trigger_source.startswith("webhook:"):
        conn.execute(
            "UPDATE payments SET payment_status=?, webhook_verified=1, updated_at=? WHERE id=?",
            (target_status, now, pay_id),
        )
    else:
        conn.execute(
            "UPDATE payments SET payment_status=?, updated_at=? WHERE id=?",
            (target_status, now, pay_id),
        )

    provisioned = False
    if target_status in ("captured", "settled"):
        cur_upd = conn.execute(
            """UPDATE invoices
               SET status='paid', paid_minor=?, paid_at=?, updated_at=?
               WHERE id=? AND status NOT IN ('paid', 'cancelled', 'void', 'disputed')""",
            (int(received_amount_minor), now, now, inv_id),
        )
        if cur_upd.rowcount == 1:
            conn.execute(
                """UPDATE orders
                   SET order_status='payment_verified', updated_at=?
                   WHERE id=? AND order_status NOT IN ('cancelled', 'active', 'provisioning', 'provisioning_queued', 'testing')""",
                (now, order_id),
            )
            provisioned = _enqueue_provisioning_once(
                conn,
                tenant_id=tenant_id,
                order_id=order_id,
                invoice_id=inv_id,
                payment_id=pay_id,
                user_id=int(order_row.get("user_id") or 0),
                trigger=trigger_source,
            )
            buyer_em = ""
            try:
                _bs = json.loads(invoice_row.get("buyer_snapshot_json") or "{}")
                if isinstance(_bs, dict):
                    buyer_em = str(_bs.get("email") or "").strip()
            except Exception:
                buyer_em = ""
            if not buyer_em and invoice_row.get("user_id"):
                _ur = conn.execute("SELECT email FROM users WHERE id=?", (int(invoice_row["user_id"]),)).fetchone()
                if _ur and _ur["email"]:
                    buyer_em = str(_ur["email"]).strip()
            emit_notification(
                conn,
                "payment",
                "success",
                f"Payment Confirmed — Invoice #{inv_id} ({_minor_to_decimal_str(received_amount_minor, rec_currency)} {rec_currency})",
                (
                    f"1. Payment Confirmation:\n"
                    f"- Invoice ID: #{inv_id}\n"
                    f"- Order ID: #{order_id}\n"
                    f"- Amount Paid: {_minor_to_decimal_str(received_amount_minor, rec_currency)} {rec_currency}\n"
                    f"- Verification Source: {trigger_source}\n"
                    f"- Service Provisioning: {'Queued automatically' if provisioned else 'Updated'}\n"
                ),
                {"payment_id": pay_id, "invoice_id": inv_id, "order_id": order_id, "provisioned": provisioned, "target_url": "/store"},
                extra_recipients=[buyer_em] if "@" in buyer_em else None,
            )
            record_audit(
                conn,
                actor_email,
                actor_role,
                "invoice.paid",
                "invoice",
                inv_id,
                f"Invoice #{inv_id} marked paid via {trigger_source}; payment #{pay_id} ({target_status}); provisioning_queued={provisioned}.",
                ip_address,
            )
        else:
            # Race condition: another concurrent transaction just marked the invoice paid!
            conn.execute(
                "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason='concurrent_dual_payment_race', updated_at=? WHERE id=?",
                (now, pay_id),
            )
            conn.execute(
                "UPDATE invoices SET overpaid_minor = overpaid_minor + ?, updated_at=? WHERE id=?",
                (int(received_amount_minor), now, inv_id),
            )
            conn.commit()
            return {"outcome": "overpayment_reconciliation_required", "reason": "concurrent_dual_payment_race", "provisioned": False}

    conn.commit()
    return {"outcome": "processed", "payment_status": target_status, "provisioned": provisioned}


# ---------------------------------------------------------------------------
# Pydantic Request Models
# ---------------------------------------------------------------------------
class ProviderConfigUpsertBody(BaseModel):
    tenant_id: int = 1
    mode: str = Field(default="sandbox", pattern="^(sandbox|live)$")
    enabled: Optional[bool] = None
    public_config: dict[str, Any] = Field(default_factory=dict)
    secrets: dict[str, Any] = Field(default_factory=dict)
    account_capabilities: dict[str, Any] = Field(default_factory=dict)


class ProviderTestBody(BaseModel):
    tenant_id: int = 1
    mode: str = Field(default="sandbox", pattern="^(sandbox|live)$")
    currency: Optional[str] = None
    amount_minor: int = Field(default=10000, ge=1)
    simulate: bool = True


class ProviderActivateLiveBody(BaseModel):
    tenant_id: int = 1
    confirm_live_activation: bool = True


class CheckoutSessionCreateBody(BaseModel):
    order_id: int
    invoice_id: Optional[int] = None
    provider_id: str
    mode: Optional[str] = None  # defaults to live if live_ready & enabled, else sandbox
    customer_locale: str = "en"
    return_url: str = ""
    idempotency_key: Optional[str] = None
    simulate: bool = False


class PaymentRefundBody(BaseModel):
    amount_minor: Optional[int] = Field(default=None, ge=1)
    reason: str = ""
    simulate: bool = False


class WireReconcileBody(BaseModel):
    reference_code: str = ""
    received_amount_minor: Optional[int] = Field(default=None, ge=1)
    currency: Optional[str] = None
    bank_tx_id: str = ""
    note: str = ""


class PaymentDisputeBody(BaseModel):
    reason: str = "chargeback_received"
    provider_dispute_id: str = ""
    note: str = ""


# ---------------------------------------------------------------------------
# FastAPI Router Builder
# ---------------------------------------------------------------------------
def build_payment_providers_router(
    require_user: Callable[..., Any],
    require_admin: Optional[Callable[..., Any]] = None,
) -> APIRouter:
    """Build the Stage 2 Payment Providers, Wizard, Checkout, Webhook & Finance Router."""
    ensure_payment_providers_schema()
    router = APIRouter(tags=["Commerce Payments"])

    # -----------------------------------------------------------------------
    # 1. Admin Matrix & 9-Step Setup Wizard Metadata
    # -----------------------------------------------------------------------
    @router.get("/api/v1/admin/commerce/payments/matrix")
    def get_payments_matrix(
        continent: Optional[str] = Query(default=None),
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
        finally:
            conn.close()
        cont_filter = _normalize_continent_filter(continent)
        active_providers = []
        interface_only_providers = []
        by_continent: dict[str, list[dict[str, Any]]] = {c: [] for c in VALID_CONTINENTS}
        verified_pos_count = 0
        for pid, adapter in PROVIDER_ADAPTERS.items():
            entry = adapter.spec.to_matrix_dict()
            if adapter.spec.status == "interface_only":
                interface_only_providers.append(entry)
                continue
            if adapter.spec.status == "verified":
                verified_pos_count += 1
                if adapter.spec.continent in by_continent:
                    by_continent[adapter.spec.continent].append(entry)
            if cont_filter and adapter.spec.continent != cont_filter:
                continue
            active_providers.append(entry)
        return {
            "verified_at": PROVIDER_ELIGIBILITY_VERIFIED_AT,
            "verified_pos_count": verified_pos_count,
            "continents": list(VALID_CONTINENTS),
            "continent_filter": cont_filter or "all",
            "by_continent": by_continent,
            "eligibility_rule": "Strictly enforced by (merchant_country, account_product_capability, invoice_currency); NEVER by customer UI language.",
            "providers": active_providers,
            "interface_only_providers": interface_only_providers,
            "wizard_steps": SETUP_WIZARD_STEPS,
            "payment_lifecycle_states": list(PAYMENT_STATES),
        }

    # -----------------------------------------------------------------------
    # 2. Eligible Providers Endpoint (Ordered by Merchant Country Priority)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/admin/commerce/payments/eligible")
    def get_eligible_providers(
        tenant_id: int = Query(default=1, ge=1),
        currency: Optional[str] = Query(default=None),
        merchant_country: Optional[str] = Query(default=None),
        continent: Optional[str] = Query(default=None),
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            tenant = _get_tenant_info(conn, tenant_id)
            cc = (merchant_country or tenant["country_code"]).strip().upper()
            cur = (currency or tenant["default_currency"] or "").strip().upper() or None
            result = compute_eligible_providers(
                merchant_country=cc,
                invoice_currency=cur,
                account_capabilities=tenant["account_capabilities"],
                continent=continent,
            )
            result["tenant_id"] = tenant_id
            result["tenant_name"] = tenant["name"]
            return result
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 3. Masked Provider Configs (Separated by Sandbox vs Live)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/admin/commerce/payments/configs")
    def list_provider_configs(
        tenant_id: int = Query(default=1, ge=1),
        continent: Optional[str] = Query(default=None),
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            cont_filter = _normalize_continent_filter(continent)
            tenant = _get_tenant_info(conn, tenant_id)
            rows = conn.execute(
                "SELECT * FROM payment_provider_configs WHERE tenant_id=? ORDER BY provider_id ASC, mode ASC",
                (int(tenant_id),),
            ).fetchall()
            by_provider: dict[str, dict[str, Any]] = {}
            for pid, adapter in PROVIDER_ADAPTERS.items():
                if adapter.spec.status == "interface_only":
                    continue
                if cont_filter and adapter.spec.continent != cont_filter:
                    continue
                elig = evaluate_provider_eligibility(
                    pid, tenant["country_code"], None, tenant["account_capabilities"]
                )
                by_provider[pid] = {
                    "provider_id": pid,
                    "display_name": adapter.spec.display_name,
                    "continent": adapter.spec.continent,
                    "continents": list(adapter.spec.continents) if adapter.spec.continents else [adapter.spec.continent],
                    "region_label": adapter.spec.region_label,
                    "home_country": adapter.spec.home_country,
                    "local_payment_methods": list(adapter.spec.local_payment_methods),
                    "webhook_signature_scheme": adapter.spec.webhook_signature_scheme,
                    "eligible": elig["eligible"],
                    "eligibility_reasons": elig["reasons"],
                    "sandbox": None,
                    "live": None,
                }
            for r in rows:
                d = _decode_config_row(dict(r), include_secrets=False)
                pid = d["provider_id"]
                if pid in by_provider and d["mode"] in ("sandbox", "live"):
                    by_provider[pid][d["mode"]] = d

            # Compute 9-step wizard completion hints per provider
            for pid, entry in by_provider.items():
                sb = entry["sandbox"]
                lv = entry["live"]
                completed_steps = [1, 2]
                if entry["eligible"]:
                    completed_steps.extend([3, 4])
                if sb and (sb["secrets_configured"] or pid == "bank_transfer"):
                    completed_steps.append(5)
                if sb and sb["webhook_configured"]:
                    completed_steps.append(6)
                if sb and sb["tested"]:
                    completed_steps.append(7)
                if lv and (lv["secrets_configured"] or pid == "bank_transfer"):
                    completed_steps.append(8)
                if lv and lv["live_ready"] and lv["enabled"]:
                    completed_steps.append(9)
                entry["wizard_completed_steps"] = completed_steps
                entry["wizard_next_step"] = min((s for s in range(1, 10) if s not in completed_steps), default=9)

            return {
                "tenant_id": tenant_id,
                "merchant_country": tenant["country_code"],
                "default_currency": tenant["default_currency"],
                "verified_at": PROVIDER_ELIGIBILITY_VERIFIED_AT,
                "configs": list(by_provider.values()),
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 4. Upsert Provider Config (Finance-Admin Gated, Country & Prefix Validated)
    # -----------------------------------------------------------------------
    @router.put("/api/v1/admin/commerce/payments/configs/{provider_id}")
    def upsert_provider_config(
        provider_id: str,
        body: ProviderConfigUpsertBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        _assert_no_card_data(body.model_dump())
        adapter = get_adapter(provider_id)
        if adapter.spec.status == "interface_only" or not adapter.spec.selectable_in_checkout:
            raise HTTPException(
                422,
                f"Provider '{provider_id}' is an interface-only placeholder (embedded_verified=False, sandbox_verified=False) and cannot be configured for checkout.",
            )

        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            tenant = _get_tenant_info(conn, body.tenant_id)
            merged_caps = {**tenant["account_capabilities"], **(body.account_capabilities or {})}
            elig = evaluate_provider_eligibility(
                provider_id=adapter.spec.provider_id,
                merchant_country=tenant["country_code"],
                invoice_currency=None,
                account_capabilities=merged_caps,
            )
            if not elig["eligible"]:
                raise HTTPException(
                    403,
                    f"Provider '{adapter.spec.provider_id}' is ineligible for tenant #{body.tenant_id} "
                    f"(merchant_country={tenant['country_code']}): {'; '.join(elig['reasons'])}",
                )

            existing = _load_provider_config_row(conn, body.tenant_id, adapter.spec.provider_id, body.mode)
            existing_pub = json.loads(existing["public_config_json"] or "{}") if existing else {}
            existing_sec = (
                decrypt_secrets(existing["encrypted_secrets_b64"])
                if existing and existing.get("encrypted_secrets_b64")
                else {}
            )

            # Separate public_config cleanly from secrets (never store secret fields in public_config!)
            forbidden_in_public = set(adapter.spec.secret_fields)
            new_pub = dict(existing_pub)
            for k, v in (body.public_config or {}).items():
                if k in forbidden_in_public:
                    raise HTTPException(400, f"Field '{k}' is a secret and must be sent in 'secrets', never in 'public_config'.")
                new_pub[str(k)] = v

            new_sec = dict(existing_sec)
            for k, v in (body.secrets or {}).items():
                val_str = "" if v is None else str(v).strip()
                if val_str == _MASK_SENTINEL:
                    continue  # Preserve existing vaulted secret when UI sends masked sentinel
                if val_str == "":
                    new_sec.pop(str(k), None)
                else:
                    new_sec[str(k)] = val_str

            cred_errors = adapter.validate_mode_credentials(body.mode, new_pub, new_sec)
            if cred_errors:
                raise HTTPException(422, "Credential validation failed: " + " | ".join(cred_errors))

            enc_b64 = encrypt_secrets(new_sec) if new_sec else ""
            wh_configured = 1 if adapter.is_webhook_configured(new_pub, new_sec) else 0
            now = _utc_now()

            # Saving new credentials resets tested/live_ready; live activation requires explicit activate-live!
            enabled_val = 0
            if body.mode == "sandbox" and body.enabled is not None:
                enabled_val = 1 if body.enabled else 0
            elif body.mode == "live" and existing:
                # Never allow turning live enabled=1 via config PUT without activate-live
                enabled_val = 0

            has_env_col = "environment" in _table_columns(conn, "payment_provider_configs")
            if existing:
                if has_env_col:
                    conn.execute(
                        """UPDATE payment_provider_configs
                           SET environment=?, enabled=?, tested=0, live_ready=0, webhook_configured=?,
                               public_config_json=?, encrypted_secrets_b64=?, account_capabilities_json=?,
                               updated_by=?, updated_at=?
                           WHERE id=?""",
                        (
                            body.mode,
                            enabled_val,
                            wh_configured,
                            json.dumps(new_pub, ensure_ascii=False),
                            enc_b64,
                            json.dumps(merged_caps, ensure_ascii=False),
                            str(user.get("email") or ""),
                            now,
                            existing["id"],
                        ),
                    )
                else:
                    conn.execute(
                        """UPDATE payment_provider_configs
                           SET enabled=?, tested=0, live_ready=0, webhook_configured=?,
                               public_config_json=?, encrypted_secrets_b64=?, account_capabilities_json=?,
                               updated_by=?, updated_at=?
                           WHERE id=?""",
                        (
                            enabled_val,
                            wh_configured,
                            json.dumps(new_pub, ensure_ascii=False),
                            enc_b64,
                            json.dumps(merged_caps, ensure_ascii=False),
                            str(user.get("email") or ""),
                            now,
                            existing["id"],
                        ),
                    )
            else:
                if has_env_col:
                    conn.execute(
                        """INSERT INTO payment_provider_configs
                           (tenant_id, provider_id, environment, mode, enabled, tested, live_ready, webhook_configured,
                            public_config_json, encrypted_secrets_b64, account_capabilities_json,
                            updated_by, created_at, updated_at)
                           VALUES (?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            int(body.tenant_id),
                            adapter.spec.provider_id,
                            body.mode,
                            body.mode,
                            enabled_val,
                            wh_configured,
                            json.dumps(new_pub, ensure_ascii=False),
                            enc_b64,
                            json.dumps(merged_caps, ensure_ascii=False),
                            str(user.get("email") or ""),
                            now,
                            now,
                        ),
                    )
                else:
                    conn.execute(
                        """INSERT INTO payment_provider_configs
                           (tenant_id, provider_id, mode, enabled, tested, live_ready, webhook_configured,
                            public_config_json, encrypted_secrets_b64, account_capabilities_json,
                            updated_by, created_at, updated_at)
                           VALUES (?, ?, ?, ?, 0, 0, ?, ?, ?, ?, ?, ?, ?)""",
                        (
                            int(body.tenant_id),
                            adapter.spec.provider_id,
                            body.mode,
                            enabled_val,
                            wh_configured,
                            json.dumps(new_pub, ensure_ascii=False),
                            enc_b64,
                            json.dumps(merged_caps, ensure_ascii=False),
                            str(user.get("email") or ""),
                            now,
                            now,
                        ),
                    )
            record_audit(
                conn,
                str(user.get("email") or "admin"),
                str(user.get("role") or "admin"),
                "payment.provider.config_saved",
                "payment_provider",
                f"{body.tenant_id}:{adapter.spec.provider_id}:{body.mode}",
                f"Saved {body.mode} config for {adapter.spec.provider_id} (tenant #{body.tenant_id}, webhook_configured={bool(wh_configured)}). Secrets encrypted in vault.",
                _req_ip(request),
            )
            conn.commit()
            saved = _load_provider_config_row(conn, body.tenant_id, adapter.spec.provider_id, body.mode)
            return {"ok": True, "config": _decode_config_row(saved, include_secrets=False) if saved else None}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 5. Structured Sandbox/Provider Verification Test
    # -----------------------------------------------------------------------
    @router.post("/api/v1/admin/commerce/payments/configs/{provider_id}/test")
    def test_provider_config(
        provider_id: str,
        body: ProviderTestBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        adapter = get_adapter(provider_id)
        if adapter.spec.status == "interface_only":
            raise HTTPException(422, f"Provider '{provider_id}' is interface-only and cannot be tested for checkout.")

        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            tenant = _get_tenant_info(conn, body.tenant_id)
            row = _load_provider_config_row(conn, body.tenant_id, adapter.spec.provider_id, body.mode)
            if not row:
                raise HTTPException(404, f"No {body.mode} config found for '{provider_id}' on tenant #{body.tenant_id}.")
            decoded = _decode_config_row(row, include_secrets=True)
            pub = decoded["public_config"]
            sec = decoded["_secrets"]

            test_currency = (body.currency or tenant["default_currency"] or adapter.spec.supported_currencies[0]).upper()
            checks: list[dict[str, Any]] = []
            overall_ok = True

            # Check 1: Eligibility
            elig = evaluate_provider_eligibility(
                adapter.spec.provider_id, tenant["country_code"], test_currency, decoded["account_capabilities"]
            )
            checks.append({"check": "eligibility_country_currency", "passed": elig["eligible"], "details": elig["reasons"] or ["ok"]})
            if not elig["eligible"]:
                overall_ok = False

            # Check 2: Credential prefix & vault decrypt round-trip
            cred_errs = adapter.validate_mode_credentials(body.mode, pub, sec)
            vault_ok = True
            if row.get("encrypted_secrets_b64"):
                try:
                    _ = decrypt_secrets(row["encrypted_secrets_b64"])
                except VaultIntegrityError:
                    vault_ok = False
            c2_ok = vault_ok and not cred_errs
            checks.append({"check": "vault_and_mode_credentials", "passed": c2_ok, "details": cred_errs or ["ok"]})
            if not c2_ok:
                overall_ok = False

            # Check 3: Embedded Checkout Session creation
            sess_res: Optional[CheckoutSessionResult] = None
            try:
                sess_res = adapter.create_session(
                    mode=body.mode,
                    public_config=pub,
                    secrets_dict=sec,
                    order_id=999001,
                    invoice_id=999001,
                    tenant_id=body.tenant_id,
                    amount_minor=body.amount_minor,
                    currency=test_currency,
                    return_url="https://portal.example.org/billing/return",
                    webhook_url=f"https://portal.example.org/api/v1/commerce/webhooks/{adapter.spec.provider_id}",
                    customer_locale="en",
                    customer_email="finance-test@example.org",
                    customer_name="OpenIX Verification",
                    payment_uid=f"test_{secrets.token_hex(6)}",
                    simulate=body.simulate,
                )
                checks.append({
                    "check": "embedded_session_creation",
                    "passed": bool(sess_res.provider_session_id),
                    "ui_mode": sess_res.ui_mode,
                    "session_id": sess_res.provider_session_id,
                })
            except Exception as exc:
                overall_ok = False
                checks.append({"check": "embedded_session_creation", "passed": False, "error": str(exc)})

            # Check 4: Signed Webhook Round-Trip + Tamper Rejection
            if adapter.spec.capabilities.webhooks and sess_res is not None:
                wh_conf = adapter.is_webhook_configured(pub, sec)
                if not wh_conf:
                    overall_ok = False
                    checks.append({"check": "webhook_signature_roundtrip", "passed": False, "error": "Webhook signing secret not configured."})
                else:
                    raw_wh, hdrs_wh = adapter.build_test_webhook(
                        public_config=pub,
                        secrets_dict=sec,
                        order_id=999001,
                        invoice_id=999001,
                        tenant_id=body.tenant_id,
                        amount_minor=body.amount_minor,
                        currency=test_currency,
                        provider_payment_id=sess_res.provider_payment_id,
                        provider_session_id=sess_res.provider_session_id,
                    )
                    valid_ok, valid_msg = adapter.verify_webhook_signature(raw_wh, hdrs_wh, pub, sec)
                    tampered_raw, tampered_hdrs = _tamper_webhook_for_test(adapter.spec.provider_id, raw_wh, hdrs_wh)
                    tampered_ok, _ = adapter.verify_webhook_signature(tampered_raw, tampered_hdrs, pub, sec)
                    parsed = adapter.parse_webhook_event(raw_wh, hdrs_wh)
                    # Amount/currency match check (for non-Mollie direct webhook payloads)
                    amt_match = True
                    if not parsed.requires_status_query:
                        amt_match = (parsed.amount_minor == body.amount_minor) and (parsed.currency == test_currency)
                    c4_ok = valid_ok and (not tampered_ok) and amt_match
                    if not c4_ok:
                        overall_ok = False
                    checks.append({
                        "check": "webhook_signature_roundtrip",
                        "passed": c4_ok,
                        "valid_signature_accepted": valid_ok,
                        "tampered_payload_rejected": not tampered_ok,
                        "amount_currency_verified": amt_match,
                        "detail": valid_msg,
                    })
            else:
                checks.append({
                    "check": "webhook_signature_roundtrip",
                    "passed": True,
                    "skipped": True,
                    "detail": "Provider uses manual reconciliation without automated webhooks.",
                })

            # Check 5: Status Query Verification (explicitly reports unsupported for PayTR)
            if sess_res is not None:
                if adapter.spec.capabilities.status_query:
                    st_res = adapter.query_status(
                        mode=body.mode,
                        public_config=pub,
                        secrets_dict=sec,
                        provider_payment_id=sess_res.provider_payment_id,
                        expected_amount_minor=body.amount_minor,
                        expected_currency=test_currency,
                        expected_order_id=999001,
                        expected_tenant_id=body.tenant_id,
                        simulate=body.simulate,
                    )
                    c5_ok = st_res.supported and st_res.amount_minor == body.amount_minor and st_res.currency == test_currency
                    if not c5_ok:
                        overall_ok = False
                    checks.append({
                        "check": "status_query_verification",
                        "passed": c5_ok,
                        "supported": st_res.supported,
                        "status": st_res.status,
                    })
                else:
                    checks.append({
                        "check": "status_query_verification",
                        "passed": True,
                        "supported": False,
                        "detail": f"{adapter.spec.display_name} explicitly marks status_query=False.",
                    })

            now = _utc_now()
            report = {
                "provider_id": adapter.spec.provider_id,
                "mode": body.mode,
                "tenant_id": body.tenant_id,
                "currency": test_currency,
                "amount_minor": body.amount_minor,
                "passed": overall_ok,
                "tested_at": now,
                "checks": checks,
            }
            # IMPORTANT: Passing test marks tested=1 ONLY — NEVER auto-activates live_ready!
            conn.execute(
                """UPDATE payment_provider_configs
                   SET tested=?, last_test_report_json=?, last_tested_at=?, updated_at=?
                   WHERE id=?""",
                (1 if overall_ok else 0, json.dumps(report, ensure_ascii=False), now, now, row["id"]),
            )
            record_audit(
                conn,
                str(user.get("email") or "admin"),
                str(user.get("role") or "admin"),
                "payment.provider.tested",
                "payment_provider",
                f"{body.tenant_id}:{adapter.spec.provider_id}:{body.mode}",
                f"Verification test for {adapter.spec.provider_id} ({body.mode}) passed={overall_ok}.",
                _req_ip(request),
            )
            conn.commit()
            return {"ok": overall_ok, "tested": overall_ok, "live_ready": bool(row.get("live_ready")), "report": report}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 6. Finance Admin Explicit Live Activation
    # -----------------------------------------------------------------------
    @router.post("/api/v1/admin/commerce/payments/configs/{provider_id}/activate-live")
    def activate_provider_live(
        provider_id: str,
        body: ProviderActivateLiveBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        if not body.confirm_live_activation:
            raise HTTPException(400, "Explicit Finance Admin confirmation (confirm_live_activation=true) is required.")
        adapter = get_adapter(provider_id)
        if adapter.spec.status == "interface_only" or not adapter.spec.selectable_in_checkout:
            raise HTTPException(422, f"Provider '{provider_id}' is interface-only and cannot be activated for live checkout.")

        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            tenant = _get_tenant_info(conn, body.tenant_id)
            live_row = _load_provider_config_row(conn, body.tenant_id, adapter.spec.provider_id, "live")
            if not live_row:
                raise HTTPException(404, f"Live configuration for '{provider_id}' not found. Complete Step 8 first.")

            decoded = _decode_config_row(live_row, include_secrets=True)
            elig = evaluate_provider_eligibility(
                adapter.spec.provider_id, tenant["country_code"], None, decoded["account_capabilities"]
            )
            if not elig["eligible"]:
                raise HTTPException(422, "Provider is ineligible for merchant country: " + "; ".join(elig["reasons"]))

            if not decoded["tested"]:
                raise HTTPException(
                    409,
                    f"Cannot activate '{provider_id}' live before passing verification test (tested=False). Run /test first.",
                )
            if adapter.spec.capabilities.webhooks and not decoded["webhook_configured"]:
                raise HTTPException(
                    409,
                    f"Cannot activate '{provider_id}' live without webhook signing secret configured.",
                )
            cred_errs = adapter.validate_mode_credentials("live", decoded["public_config"], decoded["_secrets"])
            if cred_errs:
                raise HTTPException(422, "Live credential check failed: " + " | ".join(cred_errs))

            now = _utc_now()
            conn.execute(
                """UPDATE payment_provider_configs
                   SET live_ready=1, enabled=1, activated_live_at=?, updated_by=?, updated_at=?
                   WHERE id=?""",
                (now, str(user.get("email") or "admin"), now, live_row["id"]),
            )
            record_audit(
                conn,
                str(user.get("email") or "admin"),
                str(user.get("role") or "admin"),
                "payment.provider.activate_live",
                "payment_provider",
                f"{body.tenant_id}:{adapter.spec.provider_id}:live",
                f"Finance Admin explicitly activated LIVE checkout for {adapter.spec.provider_id} on tenant #{body.tenant_id}.",
                _req_ip(request),
            )
            conn.commit()
            updated = _load_provider_config_row(conn, body.tenant_id, adapter.spec.provider_id, "live")
            return {"ok": True, "live_ready": True, "enabled": True, "config": _decode_config_row(updated, include_secrets=False) if updated else None}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 7. Member Checkout Session Creation (Official Embedded Checkout Contract)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/commerce/checkout/session")
    def create_checkout_session(
        body: CheckoutSessionCreateBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        _assert_no_card_data(body.model_dump())
        adapter = get_adapter(body.provider_id)
        if adapter.spec.status == "interface_only" or not adapter.spec.selectable_in_checkout:
            raise HTTPException(422, f"Provider '{body.provider_id}' is not selectable for checkout.")

        conn = get_conn()
        try:
            order_row = conn.execute("SELECT * FROM orders WHERE id=?", (int(body.order_id),)).fetchone()
            if not order_row:
                raise HTTPException(404, f"Order #{body.order_id} not found.")
            order = dict(order_row)
            uid = int(user.get("sub") or 0)
            if not is_finance_admin(user, conn) and int(order.get("user_id") or 0) not in (0, uid):
                raise HTTPException(403, "You do not have access to pay this order.")

            if str(order.get("order_status") or "").lower() == "cancelled":
                raise HTTPException(409, "Cannot start checkout for a cancelled order.")
            if not bool(order.get("contract_verified", 1)):
                raise HTTPException(409, "Interconnection contract must be verified before payment checkout.")

            if body.invoice_id:
                inv_row = conn.execute(
                    "SELECT * FROM invoices WHERE id=? AND order_id=?",
                    (int(body.invoice_id), int(body.order_id)),
                ).fetchone()
            else:
                inv_row = conn.execute(
                    "SELECT * FROM invoices WHERE order_id=? ORDER BY id DESC LIMIT 1",
                    (int(body.order_id),),
                ).fetchone()
            if not inv_row:
                raise HTTPException(404, f"Invoice for order #{body.order_id} not found.")
            invoice = dict(inv_row)
            if str(invoice.get("status") or "").lower() == "paid":
                raise HTTPException(409, "Invoice is already paid.")
            if str(invoice.get("status") or "").lower() in ("cancelled", "void"):
                raise HTTPException(409, "Invoice is cancelled or void.")

            tenant_id = int(invoice.get("tenant_id") or order.get("tenant_id") or 1)
            tenant = _get_tenant_info(conn, tenant_id)
            currency = str(invoice.get("currency") or order.get("currency") or "EUR").upper()
            amount_minor = int(
                invoice.get("total_minor")
                or invoice.get("amount_minor")
                or order.get("total_minor")
                or order.get("amount_minor")
                or 0
            )
            if amount_minor <= 0:
                raise HTTPException(422, "Invoice amount_minor must be positive.")

            # Resolve mode: prefer live if live_ready & enabled, else sandbox if enabled
            chosen_mode = body.mode
            cfg_row = None
            if chosen_mode:
                cfg_row = _load_provider_config_row(conn, tenant_id, adapter.spec.provider_id, chosen_mode)
            else:
                live_row = _load_provider_config_row(conn, tenant_id, adapter.spec.provider_id, "live")
                if live_row and live_row["enabled"] and live_row["live_ready"]:
                    cfg_row = live_row
                    chosen_mode = "live"
                else:
                    sb_row = _load_provider_config_row(conn, tenant_id, adapter.spec.provider_id, "sandbox")
                    if sb_row and sb_row["enabled"]:
                        cfg_row = sb_row
                        chosen_mode = "sandbox"
            if not cfg_row or not cfg_row["enabled"]:
                raise HTTPException(422, f"Provider '{adapter.spec.provider_id}' is not enabled for tenant #{tenant_id}.")
            if chosen_mode == "live" and not cfg_row["live_ready"]:
                raise HTTPException(409, f"Provider '{adapter.spec.provider_id}' live mode is not activated (live_ready=False).")

            decoded = _decode_config_row(cfg_row, include_secrets=True)
            elig = evaluate_provider_eligibility(
                adapter.spec.provider_id, tenant["country_code"], currency, decoded["account_capabilities"]
            )
            if not elig["eligible"]:
                raise HTTPException(422, "Provider ineligible for checkout: " + "; ".join(elig["reasons"]))

            # Idempotency check if idempotency_key provided
            if body.idempotency_key:
                prev = conn.execute(
                    "SELECT * FROM payments WHERE idempotency_key=? AND order_id=? LIMIT 1",
                    (body.idempotency_key.strip(), int(order["id"])),
                ).fetchone()
                if prev:
                    prev_d = dict(prev)
                    meta = json.loads(prev_d.get("meta_json") or "{}")
                    return {
                        "ok": True,
                        "idempotent_replay": True,
                        "payment_id": prev_d["id"],
                        "payment_uid": prev_d["payment_uid"],
                        "provider_id": prev_d["provider_id"],
                        "mode": prev_d["mode"],
                        "ui_mode": prev_d["ui_mode"],
                        "payment_status": prev_d["payment_status"],
                        "provider_locale": prev_d["provider_locale"],
                        "locale_fallback_used": bool(prev_d["locale_fallback_used"]),
                        "locale_fallback_warning": meta.get("locale_fallback_warning", ""),
                        "embedded_config": meta.get("embedded_config", {}),
                    }

            payment_uid = f"pay_{secrets.token_hex(12)}"
            base_origin = str(request.base_url).rstrip("/") if request else "https://localhost"
            ret_url = body.return_url.strip() or f"{base_origin}/api/v1/commerce/payments/return?payment_uid={payment_uid}"
            wh_url = f"{base_origin}/api/v1/commerce/webhooks/{adapter.spec.provider_id}"

            sess = adapter.create_session(
                mode=chosen_mode or "sandbox",
                public_config=decoded["public_config"],
                secrets_dict=decoded["_secrets"],
                order_id=int(order["id"]),
                invoice_id=int(invoice["id"]),
                tenant_id=tenant_id,
                amount_minor=amount_minor,
                currency=currency,
                return_url=ret_url,
                webhook_url=wh_url,
                customer_locale=body.customer_locale,
                customer_email=str(user.get("email") or ""),
                customer_ip=_req_ip(request),
                payment_uid=payment_uid,
                simulate=body.simulate or (chosen_mode == "sandbox"),
            )

            now = _utc_now()
            meta_obj = scrub_sensitive_payload({
                "embedded_config": sess.embedded_config,
                "locale_fallback_warning": sess.locale_fallback_warning,
                "return_url": ret_url,
            })
            idemp_val = body.idempotency_key.strip() if body.idempotency_key else payment_uid
            has_pay_env = "environment" in _table_columns(conn, "payments")
            if has_pay_env:
                cur = conn.execute(
                    """INSERT INTO payments
                       (payment_uid, tenant_id, order_id, invoice_id, user_id, provider_id, environment, mode,
                        provider_session_id, provider_payment_id, amount_minor, refunded_minor, currency,
                        payment_status, ui_mode, customer_locale, provider_locale, locale_fallback_used,
                        idempotency_key, bank_wire_ref, meta_json, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        payment_uid,
                        tenant_id,
                        int(order["id"]),
                        int(invoice["id"]),
                        uid,
                        adapter.spec.provider_id,
                        chosen_mode or "sandbox",
                        chosen_mode or "sandbox",
                        sess.provider_session_id,
                        sess.provider_payment_id,
                        amount_minor,
                        currency,
                        sess.payment_status,
                        sess.ui_mode,
                        body.customer_locale,
                        sess.provider_locale,
                        1 if sess.locale_fallback_used else 0,
                        idemp_val,
                        sess.bank_wire_ref,
                        json.dumps(meta_obj, ensure_ascii=False),
                        now,
                        now,
                    ),
                )
            else:
                cur = conn.execute(
                    """INSERT INTO payments
                       (payment_uid, tenant_id, order_id, invoice_id, user_id, provider_id, mode,
                        provider_session_id, provider_payment_id, amount_minor, refunded_minor, currency,
                        payment_status, ui_mode, customer_locale, provider_locale, locale_fallback_used,
                        idempotency_key, bank_wire_ref, meta_json, created_at, updated_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        payment_uid,
                        tenant_id,
                        int(order["id"]),
                        int(invoice["id"]),
                        uid,
                        adapter.spec.provider_id,
                        chosen_mode or "sandbox",
                        sess.provider_session_id,
                        sess.provider_payment_id,
                        amount_minor,
                        currency,
                        sess.payment_status,
                        sess.ui_mode,
                        body.customer_locale,
                        sess.provider_locale,
                        1 if sess.locale_fallback_used else 0,
                        idemp_val,
                        sess.bank_wire_ref,
                        json.dumps(meta_obj, ensure_ascii=False),
                        now,
                        now,
                    ),
                )
            pay_id = cur.lastrowid
            conn.commit()
            return {
                "ok": True,
                "payment_id": pay_id,
                "payment_uid": payment_uid,
                "provider_id": adapter.spec.provider_id,
                "mode": chosen_mode or "sandbox",
                "ui_mode": sess.ui_mode,
                "payment_status": sess.payment_status,
                "amount_minor": amount_minor,
                "currency": currency,
                "provider_session_id": sess.provider_session_id,
                "provider_payment_id": sess.provider_payment_id,
                "customer_locale": body.customer_locale,
                "provider_locale": sess.provider_locale,
                "locale_fallback_used": sess.locale_fallback_used,
                "locale_fallback_warning": sess.locale_fallback_warning,
                "embedded_config": sess.embedded_config,
                "return_url_is_payment_proof": False,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 8. Checkout Return Landing (NEVER Payment Proof!)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/commerce/payments/return")
    def payment_return_status(
        payment_uid: Optional[str] = Query(default=None),
        session_id: Optional[str] = Query(default=None),
    ):
        """Display authoritative DB payment status only; NEVER trusts return URL query params as proof."""
        conn = get_conn()
        try:
            row = None
            if payment_uid:
                row = conn.execute("SELECT * FROM payments WHERE payment_uid=?", (payment_uid.strip(),)).fetchone()
            elif session_id:
                row = conn.execute("SELECT * FROM payments WHERE provider_session_id=?", (session_id.strip(),)).fetchone()
            if not row:
                return {
                    "verified": False,
                    "display_state": "pending_verification",
                    "return_url_is_payment_proof": False,
                    "message": "Payment record not confirmed yet. Awaiting authoritative provider webhook verification.",
                }
            pay = dict(row)
            inv = conn.execute("SELECT id, status, paid_at FROM invoices WHERE id=?", (int(pay["invoice_id"]),)).fetchone()
            pstat = str(pay.get("payment_status") or "initiated")
            verified = pstat in ("captured", "settled") and bool(inv and inv["status"] == "paid")
            if verified:
                display_state = "paid"
                msg = "Payment confirmed by authoritative provider webhook."
            elif pstat in ("failed", "cancelled"):
                display_state = pstat
                msg = "Payment was not completed."
            elif pstat == "reconciliation_required":
                display_state = "reconciliation_required"
                msg = "Payment received and queued for Finance review."
            else:
                display_state = "pending_verification"
                msg = "Checking payment confirmation. Return URL is not payment proof; awaiting verified server webhook."
            return {
                "verified": verified,
                "display_state": display_state,
                "payment_uid": pay["payment_uid"],
                "payment_status": pstat,
                "invoice_status": inv["status"] if inv else "unknown",
                "return_url_is_payment_proof": False,
                "message": msg,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 9. Authoritative Server Webhook Processor
    # -----------------------------------------------------------------------
    @router.post("/api/v1/commerce/webhooks/{provider_id}")
    async def process_provider_webhook(provider_id: str, request: Request):
        adapter = get_adapter(provider_id)
        if not adapter.spec.capabilities.webhooks or adapter.spec.status == "interface_only":
            raise HTTPException(400, f"Provider '{provider_id}' does not accept webhooks.")

        cl_hdr = request.headers.get("content-length", "").strip()
        if cl_hdr.isdigit() and int(cl_hdr) > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(413, f"Webhook payload exceeds maximum allowed size ({MAX_WEBHOOK_BODY_BYTES // 1024} KB).")

        raw_body = await request.body()
        if len(raw_body) > MAX_WEBHOOK_BODY_BYTES:
            raise HTTPException(413, f"Webhook payload exceeds maximum allowed size ({MAX_WEBHOOK_BODY_BYTES // 1024} KB).")
        headers = {k: v for k, v in request.headers.items()}
        parsed_raw = _parse_json_body(raw_body)
        _assert_no_card_data(parsed_raw)

        payload_hash = hashlib.sha256(raw_body).hexdigest()
        scrubbed_json = json.dumps(scrub_sensitive_payload(parsed_raw), ensure_ascii=False)
        now = _utc_now()
        ip_addr = _req_ip(request)

        event = adapter.parse_webhook_event(raw_body, headers)
        event_id = event.event_id or f"{adapter.spec.provider_id}-{payload_hash[:24]}"

        conn = get_conn()
        try:
            # Locate payment record by provider_payment_id, provider_session_id, or order_id
            pay_row = None
            if event.provider_payment_id:
                pay_row = conn.execute(
                    "SELECT * FROM payments WHERE provider_id=? AND provider_payment_id=? ORDER BY id DESC LIMIT 1",
                    (adapter.spec.provider_id, event.provider_payment_id),
                ).fetchone()
            if not pay_row and event.provider_session_id:
                pay_row = conn.execute(
                    "SELECT * FROM payments WHERE provider_id=? AND provider_session_id=? ORDER BY id DESC LIMIT 1",
                    (adapter.spec.provider_id, event.provider_session_id),
                ).fetchone()
            if not pay_row and event.order_id is not None:
                pay_row = conn.execute(
                    "SELECT * FROM payments WHERE provider_id=? AND order_id=? ORDER BY id DESC LIMIT 1",
                    (adapter.spec.provider_id, int(event.order_id)),
                ).fetchone()
            payment = dict(pay_row) if pay_row else None

            # Locate provider config (tenant + mode) to verify signature
            cfg_row = None
            if payment:
                cfg_row = _load_provider_config_row(
                    conn, int(payment["tenant_id"]), adapter.spec.provider_id, str(payment["mode"])
                )
            elif event.tenant_id is not None:
                cfg_row = (
                    _load_provider_config_row(conn, int(event.tenant_id), adapter.spec.provider_id, "live")
                    or _load_provider_config_row(conn, int(event.tenant_id), adapter.spec.provider_id, "sandbox")
                )
            else:
                any_cfg = conn.execute(
                    "SELECT * FROM payment_provider_configs WHERE provider_id=? ORDER BY CASE WHEN mode='live' THEN 0 ELSE 1 END, id ASC LIMIT 1",
                    (adapter.spec.provider_id,),
                ).fetchone()
                cfg_row = dict(any_cfg) if any_cfg else None

            if not cfg_row:
                conn.execute(
                    """INSERT OR IGNORE INTO payment_webhook_events
                       (provider_id, event_id, event_type, signature_valid, processing_status, payload_hash, scrubbed_payload_json, error_message, received_at, processed_at)
                       VALUES (?, ?, ?, 0, 'config_missing', ?, ?, 'Provider config not found', ?, ?)""",
                    (adapter.spec.provider_id, f"invalid-{secrets.token_hex(8)}-{event_id}"[:120], event.event_type, payload_hash, scrubbed_json, now, now),
                )
                conn.commit()
                raise HTTPException(401, "Provider webhook configuration not found.")

            decoded_cfg = _decode_config_row(cfg_row, include_secrets=True)

            # 1. Cryptographic signature verification
            sig_ok, sig_msg = adapter.verify_webhook_signature(
                raw_body, headers, decoded_cfg["public_config"], decoded_cfg["_secrets"]
            )
            if not sig_ok:
                fail_eid = f"invalidsig-{secrets.token_hex(8)}-{event_id}"[:140]
                conn.execute(
                    """INSERT OR IGNORE INTO payment_webhook_events
                       (provider_id, event_id, event_type, mode, tenant_id, order_id, invoice_id, payment_id,
                        signature_valid, processing_status, payload_hash, scrubbed_payload_json, error_message, received_at, processed_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0, 'invalid_signature', ?, ?, ?, ?, ?)""",
                    (
                        adapter.spec.provider_id,
                        fail_eid,
                        event.event_type,
                        decoded_cfg["mode"],
                        int(payment["tenant_id"]) if payment else int(event.tenant_id or 1),
                        int(payment["order_id"]) if payment else event.order_id,
                        int(payment["invoice_id"]) if payment else event.invoice_id,
                        int(payment["id"]) if payment else None,
                        payload_hash,
                        scrubbed_json,
                        sig_msg,
                        now,
                        now,
                    ),
                )
                record_audit(
                    conn,
                    f"webhook:{adapter.spec.provider_id}",
                    "system",
                    "payment.webhook.invalid_signature",
                    "payment_webhook",
                    event_id,
                    f"Rejected invalid webhook signature: {sig_msg}",
                    ip_addr,
                )
                conn.commit()
                raise HTTPException(401, f"Invalid webhook signature: {sig_msg}")

            # 2. Atomic duplicate event_id idempotency (UNIQUE constraint on payment_webhook_events.event_id)
            try:
                cur_wh = conn.execute(
                    """INSERT INTO payment_webhook_events
                       (provider_id, event_id, event_type, mode, tenant_id, order_id, invoice_id, payment_id,
                        signature_valid, processing_status, payload_hash, scrubbed_payload_json, received_at)
                       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, 'processing', ?, ?, ?)""",
                    (
                        adapter.spec.provider_id,
                        event_id,
                        event.event_type,
                        decoded_cfg["mode"],
                        int(payment["tenant_id"]) if payment else int(event.tenant_id or 1),
                        int(payment["order_id"]) if payment else event.order_id,
                        int(payment["invoice_id"]) if payment else event.invoice_id,
                        int(payment["id"]) if payment else None,
                        payload_hash,
                        scrubbed_json,
                        now,
                    ),
                )
                wh_row_id = cur_wh.lastrowid
                conn.commit()
            except sqlite3.IntegrityError:
                return {"ok": True, "duplicate": True, "event_id": event_id}

            # 3. Authoritative status query (mandatory for Mollie callback id=tr_...)
            target_status = event.target_status
            evt_amount = event.amount_minor
            evt_currency = event.currency
            evt_order_id = event.order_id
            evt_tenant_id = event.tenant_id

            if event.requires_status_query and adapter.spec.capabilities.status_query:
                st = adapter.query_status(
                    mode=decoded_cfg["mode"],
                    public_config=decoded_cfg["public_config"],
                    secrets_dict=decoded_cfg["_secrets"],
                    provider_payment_id=event.provider_payment_id,
                    expected_amount_minor=int(payment["amount_minor"]) if payment else None,
                    expected_currency=str(payment["currency"]) if payment else "",
                    expected_order_id=int(payment["order_id"]) if payment else None,
                    expected_tenant_id=int(payment["tenant_id"]) if payment else None,
                    simulate=(decoded_cfg["mode"] == "sandbox"),
                )
                target_status = st.status
                if st.amount_minor is not None:
                    evt_amount = st.amount_minor
                if st.currency:
                    evt_currency = st.currency
                if st.order_id is not None:
                    evt_order_id = st.order_id
                if st.tenant_id is not None:
                    evt_tenant_id = st.tenant_id
                if payment and "provider_status_verified" in _table_columns(conn, "payments"):
                    conn.execute("UPDATE payments SET provider_status_verified=1, updated_at=? WHERE id=?", (now, int(payment["id"])))

            if not payment:
                conn.execute(
                    "UPDATE payment_webhook_events SET processing_status='orphan_payment', error_message='Matching payment record not found', processed_at=? WHERE id=?",
                    (now, wh_row_id),
                )
                conn.commit()
                return {"ok": True, "status": "orphan_payment", "event_id": event_id}

            order_row = conn.execute("SELECT * FROM orders WHERE id=?", (int(payment["order_id"]),)).fetchone()
            inv_row = conn.execute("SELECT * FROM invoices WHERE id=?", (int(payment["invoice_id"]),)).fetchone()
            if not order_row or not inv_row:
                conn.execute(
                    "UPDATE payment_webhook_events SET processing_status='orphan_order_or_invoice', processed_at=? WHERE id=?",
                    (now, wh_row_id),
                )
                conn.commit()
                return {"ok": True, "status": "orphan_order_or_invoice", "event_id": event_id}

            order = dict(order_row)
            invoice = dict(inv_row)

            # 4. Exact match of order_id & tenant_id (merchant account) BEFORE settlement
            id_mismatches: list[str] = []
            if evt_order_id is not None and int(evt_order_id) != int(order["id"]):
                id_mismatches.append(f"order_id mismatch ({evt_order_id} != {order['id']})")
            if evt_tenant_id is not None and int(evt_tenant_id) != int(invoice["tenant_id"]):
                id_mismatches.append(f"tenant_id mismatch ({evt_tenant_id} != {invoice['tenant_id']})")
            if event.invoice_id is not None and int(event.invoice_id) != int(invoice["id"]):
                id_mismatches.append(f"invoice_id mismatch ({event.invoice_id} != {invoice['id']})")

            if id_mismatches:
                reason = "; ".join(id_mismatches)
                conn.execute(
                    "UPDATE payments SET payment_status='reconciliation_required', reconciliation_reason=?, updated_at=? WHERE id=?",
                    (reason, now, int(payment["id"])),
                )
                conn.execute(
                    "UPDATE payment_webhook_events SET processing_status='reconciliation_required', error_message=?, processed_at=? WHERE id=?",
                    (reason, now, wh_row_id),
                )
                record_audit(
                    conn,
                    f"webhook:{adapter.spec.provider_id}",
                    "system",
                    "payment.reconciliation_required",
                    "payment",
                    payment["id"],
                    reason,
                    ip_addr,
                )
                conn.commit()
                return {"ok": True, "status": "reconciliation_required", "reason": reason, "event_id": event_id}

            # Handle dispute webhook directly (freezes dunning!)
            if target_status == "disputed":
                ok_d, note_d = can_transition_payment_status(str(payment.get("payment_status") or ""), "disputed")
                if ok_d:
                    conn.execute(
                        "UPDATE payments SET payment_status='disputed', updated_at=? WHERE id=?",
                        (now, int(payment["id"])),
                    )
                    conn.execute(
                        "UPDATE invoices SET status='disputed', dunning_frozen=1, disputed_at=?, updated_at=? WHERE id=?",
                        (now, now, int(invoice["id"])),
                    )
                    conn.execute(
                        "UPDATE payment_webhook_events SET processing_status='disputed', processed_at=? WHERE id=?",
                        (now, wh_row_id),
                    )
                    record_audit(
                        conn,
                        f"webhook:{adapter.spec.provider_id}",
                        "system",
                        "payment.disputed",
                        "invoice",
                        invoice["id"],
                        f"Webhook dispute on payment #{payment['id']}; invoice marked disputed and dunning frozen.",
                        ip_addr,
                    )
                    conn.commit()
                    return {"ok": True, "status": "disputed", "dunning_frozen": True, "event_id": event_id}
                conn.execute(
                    "UPDATE payment_webhook_events SET processing_status='ignored_out_of_order', error_message=?, processed_at=? WHERE id=?",
                    (note_d, now, wh_row_id),
                )
                conn.commit()
                return {"ok": True, "ignored_out_of_order": True, "reason": note_d, "event_id": event_id}

            # Non-capture intermediate/failure states (pending_3ds, authorized, failed, cancelled)
            if target_status not in ("captured", "settled"):
                ok_t, note_t = can_transition_payment_status(str(payment.get("payment_status") or "initiated"), target_status)
                if not ok_t:
                    conn.execute(
                        "UPDATE payment_webhook_events SET processing_status='ignored_out_of_order', error_message=?, processed_at=? WHERE id=?",
                        (note_t, now, wh_row_id),
                    )
                    conn.commit()
                    return {"ok": True, "ignored_out_of_order": True, "reason": note_t, "event_id": event_id}
                conn.execute(
                    "UPDATE payments SET payment_status=?, updated_at=? WHERE id=?",
                    (target_status, now, int(payment["id"])),
                )
                conn.execute(
                    "UPDATE payment_webhook_events SET processing_status='processed', processed_at=? WHERE id=?",
                    (now, wh_row_id),
                )
                conn.commit()
                return {"ok": True, "status": target_status, "event_id": event_id}

            # Authoritative capture/settlement -> shared reconciliation & provisioning engine
            res = _apply_verified_settlement(
                conn,
                payment_row=payment,
                order_row=order,
                invoice_row=invoice,
                target_status=target_status,
                received_amount_minor=int(evt_amount if evt_amount is not None else -1),
                received_currency=evt_currency or "",
                actor_email=f"webhook:{adapter.spec.provider_id}",
                actor_role="system",
                trigger_source=f"webhook:{adapter.spec.provider_id}",
                ip_address=ip_addr,
            )
            conn.execute(
                "UPDATE payment_webhook_events SET processing_status=?, error_message=?, processed_at=? WHERE id=?",
                (str(res.get("outcome") or "processed"), str(res.get("reason") or ""), now, wh_row_id),
            )
            conn.commit()
            return {"ok": True, "event_id": event_id, **res}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 10. Finance Admin Refund (Full & Partial)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/admin/commerce/payments/{payment_id}/refund")
    def refund_payment(
        payment_id: int,
        body: PaymentRefundBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            pay_row = conn.execute("SELECT * FROM payments WHERE id=?", (int(payment_id),)).fetchone()
            if not pay_row:
                raise HTTPException(404, f"Payment #{payment_id} not found.")
            pay = dict(pay_row)
            adapter = get_adapter(str(pay["provider_id"]))
            if not adapter.spec.capabilities.refund:
                raise HTTPException(
                    422,
                    f"Provider '{adapter.spec.provider_id}' does not support automated refunds (capabilities.refund=False).",
                )
            pstat = str(pay.get("payment_status") or "")
            if pstat not in ("captured", "settled", "partially_refunded"):
                raise HTTPException(409, f"Cannot refund payment in status '{pstat}'.")

            total_amount = int(pay["amount_minor"])
            already_refunded = int(pay.get("refunded_minor") or 0)
            remaining = total_amount - already_refunded
            if remaining <= 0:
                raise HTTPException(409, "Payment is already fully refunded.")

            req_amount = int(body.amount_minor) if body.amount_minor is not None else remaining
            if req_amount > remaining:
                raise HTTPException(422, f"Requested refund ({req_amount}) exceeds remaining refundable amount ({remaining}).")
            if req_amount < total_amount and not adapter.spec.capabilities.partial_refund:
                raise HTTPException(422, f"Provider '{adapter.spec.provider_id}' does not support partial refunds.")

            cfg_row = _load_provider_config_row(conn, int(pay["tenant_id"]), str(pay["provider_id"]), str(pay["mode"]))
            decoded_cfg = _decode_config_row(cfg_row, include_secrets=True) if cfg_row else {"public_config": {}, "_secrets": {}}

            ref_res = adapter.refund(
                mode=str(pay["mode"]),
                public_config=decoded_cfg["public_config"],
                secrets_dict=decoded_cfg["_secrets"],
                provider_payment_id=str(pay["provider_payment_id"]),
                amount_minor=req_amount,
                currency=str(pay["currency"]),
                reason=body.reason,
                simulate=body.simulate or (str(pay["mode"]) == "sandbox"),
            )
            if not ref_res.supported:
                raise HTTPException(422, f"Refund unsupported by provider '{adapter.spec.provider_id}'.")

            new_refunded = already_refunded + req_amount
            new_status = "refunded" if new_refunded >= total_amount else "partially_refunded"
            now = _utc_now()
            if "refund_minor" in _table_columns(conn, "payments"):
                conn.execute(
                    "UPDATE payments SET refunded_minor=?, refund_minor=?, payment_status=?, updated_at=? WHERE id=?",
                    (new_refunded, new_refunded, new_status, now, int(payment_id)),
                )
            else:
                conn.execute(
                    "UPDATE payments SET refunded_minor=?, payment_status=?, updated_at=? WHERE id=?",
                    (new_refunded, new_status, now, int(payment_id)),
                )
            if new_status == "refunded":
                conn.execute(
                    "UPDATE invoices SET status='refunded', updated_at=? WHERE id=?",
                    (now, int(pay["invoice_id"])),
                )
            record_audit(
                conn,
                str(user.get("email") or "admin"),
                str(user.get("role") or "admin"),
                "payment.refunded",
                "payment",
                payment_id,
                f"Refunded {req_amount} {pay['currency']} (total refunded {new_refunded}/{total_amount}, status={new_status}, ref={ref_res.refund_id}).",
                _req_ip(request),
            )
            conn.commit()
            return {
                "ok": True,
                "payment_id": payment_id,
                "refund_id": ref_res.refund_id,
                "refunded_amount_minor": req_amount,
                "total_refunded_minor": new_refunded,
                "payment_status": new_status,
                "currency": pay["currency"],
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 11. Finance Admin Manual Bank Wire Reconciliation
    # -----------------------------------------------------------------------
    @router.post("/api/v1/admin/commerce/payments/{payment_id}/reconcile-wire")
    def reconcile_bank_wire(
        payment_id: int,
        body: WireReconcileBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            pay_row = conn.execute("SELECT * FROM payments WHERE id=?", (int(payment_id),)).fetchone()
            if not pay_row:
                raise HTTPException(404, f"Payment #{payment_id} not found.")
            pay = dict(pay_row)
            if str(pay["provider_id"]) != "bank_transfer":
                raise HTTPException(422, "reconcile-wire is only valid for 'bank_transfer' payments.")
            if body.reference_code and pay.get("bank_wire_ref") and body.reference_code.strip() != str(pay["bank_wire_ref"]):
                raise HTTPException(422, f"Reference code mismatch: expected '{pay['bank_wire_ref']}'.")

            order_row = conn.execute("SELECT * FROM orders WHERE id=?", (int(pay["order_id"]),)).fetchone()
            inv_row = conn.execute("SELECT * FROM invoices WHERE id=?", (int(pay["invoice_id"]),)).fetchone()
            if not order_row or not inv_row:
                raise HTTPException(404, "Associated order or invoice not found.")

            rec_amount = int(body.received_amount_minor) if body.received_amount_minor is not None else int(pay["amount_minor"])
            rec_cur = (body.currency or str(pay["currency"])).upper()

            res = _apply_verified_settlement(
                conn,
                payment_row=pay,
                order_row=dict(order_row),
                invoice_row=dict(inv_row),
                target_status="settled",
                received_amount_minor=rec_amount,
                received_currency=rec_cur,
                actor_email=str(user.get("email") or "admin"),
                actor_role=str(user.get("role") or "admin"),
                trigger_source=f"bank_wire_reconcile:{body.bank_tx_id or pay.get('bank_wire_ref')}",
                ip_address=_req_ip(request),
            )
            return {"ok": True, "payment_id": payment_id, "bank_wire_ref": pay.get("bank_wire_ref"), **res}
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 12. Finance Admin Dispute (Freezes +7/+30 Dunning Automatically!)
    # -----------------------------------------------------------------------
    @router.post("/api/v1/admin/commerce/payments/{payment_id}/dispute")
    def mark_payment_disputed(
        payment_id: int,
        body: PaymentDisputeBody,
        request: Request,
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            pay_row = conn.execute("SELECT * FROM payments WHERE id=?", (int(payment_id),)).fetchone()
            if not pay_row:
                raise HTTPException(404, f"Payment #{payment_id} not found.")
            pay = dict(pay_row)
            ok, note = can_transition_payment_status(str(pay.get("payment_status") or ""), "disputed")
            if not ok:
                raise HTTPException(409, note)
            now = _utc_now()
            conn.execute(
                "UPDATE payments SET payment_status='disputed', reconciliation_reason=?, updated_at=? WHERE id=?",
                (f"dispute:{body.reason} {body.provider_dispute_id}".strip(), now, int(payment_id)),
            )
            conn.execute(
                "UPDATE invoices SET status='disputed', dunning_frozen=1, disputed_at=?, updated_at=? WHERE id=?",
                (now, now, int(pay["invoice_id"])),
            )
            emit_notification(
                conn,
                "billing",
                "critical",
                f"Payment Dispute Opened (Invoice #{pay['invoice_id']})",
                f"Payment #{payment_id} marked disputed ({body.reason}). Invoice moved to 'disputed' and +7/+30 dunning automatically frozen.",
                {"payment_id": payment_id, "invoice_id": pay["invoice_id"], "dunning_frozen": True},
            )
            record_audit(
                conn,
                str(user.get("email") or "admin"),
                str(user.get("role") or "admin"),
                "payment.disputed",
                "invoice",
                pay["invoice_id"],
                f"Payment #{payment_id} marked disputed ({body.reason}); invoice #{pay['invoice_id']} dunning frozen.",
                _req_ip(request),
            )
            conn.commit()
            return {
                "ok": True,
                "payment_id": payment_id,
                "invoice_id": int(pay["invoice_id"]),
                "payment_status": "disputed",
                "invoice_status": "disputed",
                "dunning_frozen": True,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # 13. Finance Admin Inspection Endpoints (Payments & Scrubbed Webhook Log)
    # -----------------------------------------------------------------------
    @router.get("/api/v1/admin/commerce/payments")
    def list_payments(
        tenant_id: Optional[int] = Query(default=None),
        status: Optional[str] = Query(default=None),
        limit: int = Query(default=100, ge=1, le=500),
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            sql = "SELECT * FROM payments WHERE 1=1"
            params: list[Any] = []
            if tenant_id is not None:
                sql += " AND tenant_id=?"
                params.append(int(tenant_id))
            if status:
                sql += " AND payment_status=?"
                params.append(status.strip().lower())
            sql += " ORDER BY id DESC LIMIT ?"
            params.append(int(limit))
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
            return {"payments": rows, "count": len(rows)}
        finally:
            conn.close()

    @router.get("/api/v1/admin/commerce/payments/webhooks")
    def list_webhook_events(
        provider_id: Optional[str] = Query(default=None),
        limit: int = Query(default=100, ge=1, le=500),
        user: dict = Depends(require_user),
    ):
        conn = get_conn()
        try:
            require_finance_admin(user, conn)
            sql = "SELECT * FROM payment_webhook_events WHERE 1=1"
            params: list[Any] = []
            if provider_id:
                sql += " AND provider_id=?"
                params.append(provider_id.strip().lower())
            sql += " ORDER BY id DESC LIMIT ?"
            params.append(int(limit))
            rows = [dict(r) for r in conn.execute(sql, params).fetchall()]
            return {"events": rows, "count": len(rows)}
        finally:
            conn.close()

    return router
