#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Europe First-Class Virtual POS Adapters.

Note: `stripe`, `adyen`, `mollie`, `iyzico`, and `paytr` remain in `payment_providers.py`
for 100% backward compatibility. This module adds the 6th European verified gateway:
- `worldpay`: Worldpay Embedded Checkout / Access (UK, EU & Global Enterprise Acquiring)
"""
from __future__ import annotations

import hashlib
import hmac
from typing import Any

from payment_providers import (
    EU_PLUS_UK_CH,
    ProviderCapabilities,
    ProviderSpec,
    StandardEmbeddedProviderAdapter,
    _header_get,
)

WORLDPAY_SUPPORTED_COUNTRIES: tuple[str, ...] = EU_PLUS_UK_CH + (
    "US", "CA", "AU", "NZ", "SG", "HK", "JP",
)
WORLDPAY_SUPPORTED_CURRENCIES: tuple[str, ...] = (
    "GBP", "EUR", "USD", "CHF", "SEK", "DKK", "NOK", "PLN", "CZK",
    "HUF", "RON", "BGN", "CAD", "AUD", "NZD", "JPY", "SGD", "HKD",
)
WORLDPAY_SUPPORTED_LOCALES: tuple[str, ...] = (
    "en", "de", "fr", "es", "it", "nl", "pt", "sv", "da", "no", "pl",
)


class WorldpayAdapter(StandardEmbeddedProviderAdapter):
    """Worldpay Access / Embedded Checkout Adapter (Europe #6)."""

    sdk_url = "https://try.access.worldpay.com/access-checkout/v2/checkout.js"
    outer_iframe = False
    session_prefix = "wp_sess"
    payment_prefix = "wp_pay"
    refund_prefix = "wp_ref"
    webhook_header = "Event-Signature"
    webhook_secret_field = "webhook_secret"
    webhook_algorithm = "hmac_sha256_hex"
    webhook_sig_prefix = "sig="
    sandbox_forbidden_prefixes = {
        "entity_id": ("live_", "prod_"),
        "checkout_id": ("live_", "prod_"),
        "api_password": ("wp_live_", "live_"),
    }
    live_forbidden_prefixes = {
        "entity_id": ("try_", "test_", "sb_", "sandbox_"),
        "checkout_id": ("try_", "test_", "sb_", "sandbox_"),
        "api_password": ("wp_test_", "test_", "sandbox_"),
    }

    spec = ProviderSpec(
        provider_id="worldpay",
        display_name="Worldpay (Embedded Checkout / Access)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="worldpay_embedded_checkout",
        supported_ui_modes=("worldpay_embedded_checkout", "worldpay_access_sdk"),
        official_docs=(
            "https://developer.worldpay.com/products/access/checkout",
            "https://developer.worldpay.com/products/access/webhooks",
        ),
        supported_countries=WORLDPAY_SUPPORTED_COUNTRIES,
        supported_currencies=WORLDPAY_SUPPORTED_CURRENCIES,
        supported_locales=WORLDPAY_SUPPORTED_LOCALES,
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
        public_fields=("entity_id", "checkout_id"),
        secret_fields=("api_username", "api_password", "webhook_secret"),
        continent="europe",
        continents=("europe", "americas", "asia"),
        region_label="UK, Europe & Global Enterprise Acquiring",
        home_country="GB",
        priority_countries=("GB", "IE", "DE", "FR", "NL", "ES", "IT", "BE", "CH", "SE", "US", "CA", "AU"),
        local_payment_methods=("Visa", "Mastercard", "Amex", "Apple Pay", "Google Pay", "SEPA", "iDEAL"),
        webhook_signature_scheme="HMAC-SHA256 Event-Signature header (sig=<hex>) over raw JSON body",
        notes="Official Worldpay Access Embedded Checkout SDK with native 3DS2 challenge flow. Verified for UK, EEA, CH, US, CA, AU, SG, HK, JP (NOT TR).",
    )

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
        return {
            "sdk_url": (
                "https://try.access.worldpay.com/access-checkout/v2/checkout.js"
                if mode == "sandbox"
                else "https://access.worldpay.com/access-checkout/v2/checkout.js"
            ),
            "three_ds2_native": True,
        }

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        secret = self._get_webhook_secret(secrets_dict)
        if not secret:
            return False, "Missing Worldpay webhook_secret."
        received = _header_get(headers, "Event-Signature").strip()
        if not received:
            return False, "Missing Event-Signature header."
        if received.lower().startswith("sig="):
            received_hex = received.split("=", 1)[1].strip()
        else:
            received_hex = received
        expected_hex = hmac.new(secret.encode("utf-8"), raw_body, hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected_hex.lower(), received_hex.lower()):
            return True, "ok"
        return False, "Worldpay Event-Signature HMAC-SHA256 mismatch."


def get_europe_adapters() -> dict[str, StandardEmbeddedProviderAdapter]:
    return {
        "worldpay": WorldpayAdapter(),
    }
