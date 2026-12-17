#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Americas First-Class Virtual POS Adapters.

Note: `paypal` remains in `payment_providers.py` for 100% backward compatibility.
This module provides the remaining 5 Americas verified gateways:
- `square`: Square Web Payments SDK (US, CA, UK, IE, FR, ES, AU, JP)
- `braintree`: Braintree Drop-in UI / Hosted Fields (US, CA, EU/UK/CH, APAC)
- `mercadopago`: Mercado Pago Checkout Bricks (LATAM: BR, MX, AR, CL, CO, PE, UY)
- `authorize_net`: Authorize.Net Accept.js (US, CA, UK, EU, AU)
- `dlocal`: dLocal SmartFields (LATAM & Emerging Markets Cross-Border)
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import time
from typing import Any

from payment_providers import (
    EU_PLUS_UK_CH,
    NormalizedWebhookEvent,
    ProviderCapabilities,
    ProviderSpec,
    StandardEmbeddedProviderAdapter,
    _decimal_str_to_minor,
    _header_get,
    _minor_to_decimal_str,
    _parse_json_body,
    _utc_iso,
)


# ---------------------------------------------------------------------------
# 1. Square (Web Payments SDK)
# ---------------------------------------------------------------------------
class SquareAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://sandbox.web.squarecdn.com/v1/square.js"
    outer_iframe = False
    session_prefix = "sq_sess"
    payment_prefix = "sq_pay"
    refund_prefix = "sq_ref"
    webhook_header = "x-square-hmacsha256-signature"
    webhook_secret_field = "webhook_signature_key"
    webhook_algorithm = "hmac_sha256_base64"
    sandbox_required_prefixes = {"application_id": ("sandbox-",)}
    live_required_prefixes = {"application_id": ("sq0idp-", "live_")}
    sandbox_forbidden_prefixes = {"application_id": ("sq0idp-", "live_"), "access_token": ("live_",)}
    live_forbidden_prefixes = {"application_id": ("sandbox-", "test_"), "access_token": ("sandbox_", "test_")}

    spec = ProviderSpec(
        provider_id="square",
        display_name="Square (Web Payments SDK)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="square_web_payments_sdk",
        supported_ui_modes=("square_web_payments_sdk",),
        official_docs=(
            "https://developer.squareup.com/docs/web-payments/overview",
            "https://developer.squareup.com/docs/webhooks/step3validate",
        ),
        supported_countries=("US", "CA", "GB", "IE", "FR", "ES", "AU", "JP"),
        supported_currencies=("USD", "CAD", "GBP", "EUR", "AUD", "JPY"),
        supported_locales=("en-US", "en-CA", "fr-CA", "en-GB", "fr-FR", "es-ES", "en-AU", "ja-JP"),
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
        public_fields=("application_id", "location_id", "notification_url"),
        secret_fields=("access_token", "webhook_signature_key"),
        continent="americas",
        continents=("americas", "europe", "asia"),
        region_label="North America, UK, EU, AU & JP",
        home_country="US",
        priority_countries=("US", "CA", "GB", "IE", "FR", "ES", "AU", "JP"),
        local_payment_methods=("Cards", "Apple Pay", "Google Pay", "ACH Bank Transfer", "Cash App Pay", "Afterpay"),
        webhook_signature_scheme="HMAC-SHA256 base64 x-square-hmacsha256-signature over notification_url + raw body",
        notes="Official Square Web Payments SDK with SCA/3DS2 verification. Strictly rejects production sq0idp- keys in sandbox and sandbox- keys in live.",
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
                "https://sandbox.web.squarecdn.com/v1/square.js"
                if mode == "sandbox"
                else "https://web.squarecdn.com/v1/square.js"
            ),
        }


# ---------------------------------------------------------------------------
# 2. Braintree (Drop-in UI / Hosted Fields)
# ---------------------------------------------------------------------------
class BraintreeAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://js.braintreegateway.com/web/dropin/1.43.0/js/dropin.min.js"
    outer_iframe = False
    session_prefix = "bt_sess"
    payment_prefix = "bt_tx"
    refund_prefix = "bt_ref"
    webhook_header = "X-Braintree-Signature"
    webhook_secret_field = "webhook_secret"
    webhook_fallback_secret_field = "private_key"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_forbidden_prefixes = {
        "merchant_id": ("live_", "prod_"),
        "public_key": ("live_", "prod_"),
        "private_key": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "merchant_id": ("sandbox_", "sb_", "test_"),
        "public_key": ("sandbox_", "sb_", "test_"),
        "private_key": ("sandbox_", "sb_", "test_"),
    }

    spec = ProviderSpec(
        provider_id="braintree",
        display_name="Braintree (Drop-in UI / PayPal)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="braintree_dropin_ui",
        supported_ui_modes=("braintree_dropin_ui", "braintree_hosted_fields"),
        official_docs=(
            "https://developer.paypal.com/braintree/docs/guides/drop-in/overview",
            "https://developer.paypal.com/braintree/docs/guides/webhooks/overview",
        ),
        supported_countries=("US", "CA") + EU_PLUS_UK_CH + ("AU", "NZ", "SG", "HK", "MY"),
        supported_currencies=(
            "USD", "CAD", "EUR", "GBP", "CHF", "AUD", "NZD", "SGD", "HKD", "MYR",
            "SEK", "DKK", "NOK", "PLN", "CZK", "HUF",
        ),
        supported_locales=("en_US", "en_GB", "de_DE", "fr_FR", "es_ES", "it_IT", "nl_NL", "pt_BR", "pl_PL", "sv_SE"),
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
        public_fields=("merchant_id", "public_key"),
        secret_fields=("private_key", "webhook_secret"),
        continent="americas",
        continents=("americas", "europe", "asia"),
        region_label="North America, Europe & APAC",
        home_country="US",
        priority_countries=("US", "CA", "GB", "DE", "FR", "NL", "AU", "SG", "HK"),
        local_payment_methods=("Cards", "PayPal", "Venmo", "Apple Pay", "Google Pay", "SEPA", "iDEAL"),
        webhook_signature_scheme="HMAC-SHA256 hex X-Braintree-Signature over raw JSON body",
        notes="Official Braintree Drop-in UI with PayPal/Venmo & 3DS2 support across US, CA, EEA, UK, CH, AU, NZ, SG, HK, MY (NOT TR).",
    )


# ---------------------------------------------------------------------------
# 3. Mercado Pago (Checkout Bricks — LATAM)
# ---------------------------------------------------------------------------
class MercadoPagoAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://sdk.mercadopago.com/js/v2"
    outer_iframe = False
    session_prefix = "mp_pref"
    payment_prefix = "mp_pay"
    refund_prefix = "mp_ref"
    webhook_header = "x-signature"
    webhook_secret_field = "webhook_secret"
    sandbox_required_prefixes = {
        "public_key": ("TEST-",),
        "access_token": ("TEST-",),
    }
    live_required_prefixes = {
        "public_key": ("APP_USR-",),
        "access_token": ("APP_USR-",),
    }
    sandbox_forbidden_prefixes = {
        "public_key": ("APP_USR-",),
        "access_token": ("APP_USR-",),
    }
    live_forbidden_prefixes = {
        "public_key": ("TEST-",),
        "access_token": ("TEST-",),
    }

    spec = ProviderSpec(
        provider_id="mercadopago",
        display_name="Mercado Pago (Checkout Bricks)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="mercadopago_checkout_bricks",
        supported_ui_modes=("mercadopago_checkout_bricks",),
        official_docs=(
            "https://www.mercadopago.com/developers/en/docs/checkout-bricks/landing",
            "https://www.mercadopago.com/developers/en/docs/your-integrations/notifications/webhooks",
        ),
        supported_countries=("BR", "MX", "AR", "CL", "CO", "PE", "UY"),
        supported_currencies=("BRL", "MXN", "ARS", "CLP", "COP", "PEN", "UYU", "USD"),
        supported_locales=("es-AR", "es-MX", "es-CL", "es-CO", "es-PE", "es-UY", "pt-BR", "en-US"),
        default_locale="es-MX",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("public_key",),
        secret_fields=("access_token", "webhook_secret"),
        continent="americas",
        continents=("americas",),
        region_label="Latin America (BR, MX, AR, CL, CO, PE, UY)",
        home_country="AR",
        priority_countries=("BR", "MX", "AR", "CL", "CO", "PE", "UY"),
        local_payment_methods=("Pix", "Boleto Bancario", "OXXO", "SPEI", "PSE", "PagoEfectivo", "Mercado Pago Wallet"),
        webhook_signature_scheme="HMAC-SHA256 x-signature (ts=...,v1=...) over manifest id:<data.id>;request-id:<x-request-id>;ts:<ts>;",
        notes="Official Mercado Pago Checkout Bricks for LATAM. Enforces TEST- prefix in sandbox and APP_USR- prefix in live.",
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
            return False, "Missing Mercado Pago webhook_secret."
        sig_hdr = _header_get(headers, "x-signature").strip()
        req_id = _header_get(headers, "x-request-id").strip()
        if not sig_hdr or not req_id:
            return False, "Missing x-signature or x-request-id header."
        ts_val = ""
        v1_val = ""
        for part in sig_hdr.split(","):
            kv = part.strip().split("=", 1)
            if len(kv) == 2:
                k, v = kv[0].strip().lower(), kv[1].strip()
                if k == "ts":
                    ts_val = v
                elif k == "v1":
                    v1_val = v
        if not ts_val.isdigit() or not v1_val:
            return False, "Malformed Mercado Pago x-signature header."
        if abs(int(time.time()) - int(ts_val)) > 300:
            return False, "Mercado Pago webhook timestamp outside 300s replay tolerance."
        data = _parse_json_body(raw_body)
        data_obj = data.get("data") if isinstance(data.get("data"), dict) else {}
        data_id = str(data_obj.get("id") or data.get("payment_id") or "").strip()
        if not data_id:
            return False, "Missing data.id in Mercado Pago webhook payload."
        manifest = f"id:{data_id};request-id:{req_id};ts:{ts_val};"
        expected = hmac.new(wh_secret.encode("utf-8"), manifest.encode("utf-8"), hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected.lower(), v1_val.lower()):
            return True, "ok"
        return False, "Mercado Pago manifest HMAC-SHA256 signature mismatch."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        data_obj = data.get("data") if isinstance(data.get("data"), dict) else {}
        meta = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
        action = str(data.get("action") or data.get("type") or "payment.updated").lower()
        status_raw = str(data.get("status") or ("approved" if "created" in action or "updated" in action else "pending")).lower()
        smap = {
            "approved": "captured",
            "captured": "captured",
            "settled": "settled",
            "authorized": "authorized",
            "in_process": "pending_3ds",
            "pending": "pending_3ds",
            "rejected": "failed",
            "cancelled": "cancelled",
            "refunded": "refunded",
            "charged_back": "disputed",
        }
        currency = str(data.get("currency_id") or data.get("currency") or "").upper()
        amt_minor = int(data["amount_minor"]) if data.get("amount_minor") is not None else (
            _decimal_str_to_minor(data.get("transaction_amount"), currency)
            if data.get("transaction_amount") is not None and currency
            else None
        )
        return NormalizedWebhookEvent(
            provider_id="mercadopago",
            event_id=str(data.get("id") or _header_get(headers, "x-request-id") or ""),
            event_type=action,
            target_status=smap.get(status_raw, "initiated"),
            provider_payment_id=str(data_obj.get("id") or data.get("payment_id") or ""),
            provider_session_id=str(data.get("preference_id") or data.get("session_id") or ""),
            order_id=int(meta["order_id"]) if str(meta.get("order_id") or "").isdigit() else None,
            invoice_id=int(meta["invoice_id"]) if str(meta.get("invoice_id") or "").isdigit() else None,
            tenant_id=int(meta["tenant_id"]) if str(meta.get("tenant_id") or "").isdigit() else None,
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
        wh_secret = str(secrets_dict.get("webhook_secret") or "mp_sandbox_whsec")
        req_id = f"mp-req-{secrets.token_hex(8)}"
        ts = str(int(time.time()))
        payload = {
            "id": f"mp_evt_{secrets.token_hex(8)}",
            "action": "payment.updated",
            "type": "payment",
            "status": "approved",
            "data": {"id": provider_payment_id},
            "preference_id": provider_session_id,
            "amount_minor": int(amount_minor),
            "transaction_amount": _minor_to_decimal_str(amount_minor, currency),
            "currency_id": currency.upper(),
            "metadata": {
                "order_id": str(order_id),
                "invoice_id": str(invoice_id),
                "tenant_id": str(tenant_id),
            },
        }
        manifest = f"id:{provider_payment_id};request-id:{req_id};ts:{ts};"
        v1 = hmac.new(wh_secret.encode("utf-8"), manifest.encode("utf-8"), hashlib.sha256).hexdigest()
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return raw, {
            "x-signature": f"ts={ts},v1={v1}",
            "x-request-id": req_id,
            "Content-Type": "application/json",
        }

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        d_obj = data.get("data") if isinstance(data.get("data"), dict) else {}
        d_obj["id"] = str(d_obj.get("id") or "mp_pay") + "_tampered"
        data["data"] = d_obj
        return json.dumps(data, separators=(",", ":")).encode("utf-8"), dict(headers or {})


# ---------------------------------------------------------------------------
# 4. Authorize.Net (Accept.js)
# ---------------------------------------------------------------------------
class AuthorizeNetAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://jstest.authorize.net/v1/Accept.js"
    outer_iframe = False
    session_prefix = "anet_sess"
    payment_prefix = "anet_tx"
    refund_prefix = "anet_ref"
    webhook_header = "X-ANET-Signature"
    webhook_secret_field = "signature_key"
    webhook_algorithm = "hmac_sha512_prefixed_upper"
    webhook_sig_prefix = "sha512="
    sandbox_forbidden_prefixes = {
        "api_login_id": ("live_", "prod_"),
        "public_client_key": ("live_", "prod_"),
        "transaction_key": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "api_login_id": ("sandbox_", "test_", "sb_"),
        "public_client_key": ("sandbox_", "test_", "sb_"),
        "transaction_key": ("sandbox_", "test_", "sb_"),
    }

    spec = ProviderSpec(
        provider_id="authorize_net",
        display_name="Authorize.Net (Accept.js)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="authorize_net_accept_js",
        supported_ui_modes=("authorize_net_accept_js", "authorize_net_accept_hosted"),
        official_docs=(
            "https://developer.authorize.net/api/reference/features/acceptjs.html",
            "https://developer.authorize.net/api/reference/features/webhooks.html",
        ),
        supported_countries=("US", "CA", "GB", "AU", "DE", "FR", "NL", "IE", "ES", "IT"),
        supported_currencies=("USD", "CAD", "GBP", "EUR", "AUD"),
        supported_locales=("en", "fr", "es", "de"),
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
        public_fields=("api_login_id", "public_client_key"),
        secret_fields=("transaction_key", "signature_key"),
        continent="americas",
        continents=("americas", "europe", "asia"),
        region_label="United States, Canada, UK, Europe & Australia",
        home_country="US",
        priority_countries=("US", "CA", "GB", "AU"),
        local_payment_methods=("Visa", "Mastercard", "Amex", "Discover", "eCheck / ACH", "Apple Pay"),
        webhook_signature_scheme="HMAC-SHA512 X-ANET-Signature (sha512=<UPPER_HEX>) over raw JSON body",
        notes="Official Authorize.Net Accept.js tokenization (Visa Solutions) with HMAC-SHA512 webhook verification.",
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
                "https://jstest.authorize.net/v1/Accept.js"
                if mode == "sandbox"
                else "https://js.authorize.net/v1/Accept.js"
            ),
        }


# ---------------------------------------------------------------------------
# 5. dLocal (SmartFields — LATAM & Emerging Markets)
# ---------------------------------------------------------------------------
class DLocalAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://js-sandbox.dlocal.com/"
    outer_iframe = False
    session_prefix = "dl_sess"
    payment_prefix = "dl_pay"
    refund_prefix = "dl_ref"
    webhook_header = "Authorization"
    webhook_secret_field = "secret_key"
    sandbox_forbidden_prefixes = {
        "x_login": ("live_", "prod_"),
        "smartfields_key": ("live_", "prod_"),
        "x_trans_key": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "x_login": ("sandbox_", "test_", "sb_"),
        "smartfields_key": ("sandbox_", "test_", "sb_"),
        "x_trans_key": ("sandbox_", "test_", "sb_"),
    }

    spec = ProviderSpec(
        provider_id="dlocal",
        display_name="dLocal (SmartFields)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="dlocal_smartfields",
        supported_ui_modes=("dlocal_smartfields",),
        official_docs=(
            "https://docs.dlocal.com/docs/smartfields",
            "https://docs.dlocal.com/docs/notifications",
        ),
        supported_countries=(
            "BR", "MX", "CO", "CL", "AR", "PE", "UY", "EC", "CR", "PA", "DO", "GT",
            "PY", "BO", "NG", "ZA", "KE", "EG", "IN", "ID", "MY", "PH", "TH", "VN",
        ),
        supported_currencies=(
            "USD", "BRL", "MXN", "COP", "CLP", "ARS", "PEN", "UYU", "PYG",
            "INR", "IDR", "NGN", "ZAR", "KES", "EGP",
        ),
        supported_locales=("es", "pt", "en"),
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
        public_fields=("x_login", "smartfields_key"),
        secret_fields=("x_trans_key", "secret_key"),
        continent="americas",
        continents=("americas", "africa", "asia"),
        region_label="LATAM & Emerging Markets Cross-Border",
        home_country="UY",
        priority_countries=("BR", "MX", "CO", "CL", "AR", "PE", "UY", "EC", "CR", "PA", "DO", "GT"),
        local_payment_methods=("Pix", "SPEI", "PSE", "Webpay", "PagoEfectivo", "OXXO", "Local Cards & Installments"),
        webhook_signature_scheme="V2-HMAC-SHA256 Authorization header over x_login + X-Date + raw body",
        notes="Official dLocal SmartFields embedded SDK for LATAM & emerging market cross-border acquiring (NOT TR).",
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
                "https://js-sandbox.dlocal.com/"
                if mode == "sandbox"
                else "https://js.dlocal.com/"
            ),
        }

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        secret_key = str(secrets_dict.get("secret_key") or "").strip()
        x_login = str(public_config.get("x_login") or "").strip()
        if not secret_key:
            return False, "Missing dLocal secret_key."
        auth_hdr = _header_get(headers, "Authorization").strip()
        x_date = _header_get(headers, "X-Date").strip()
        if not auth_hdr or not x_date:
            return False, "Missing dLocal Authorization or X-Date header."
        if "Signature:" not in auth_hdr:
            return False, "Malformed dLocal Authorization header (expected V2-HMAC-SHA256, Signature: <hex>)."
        received = auth_hdr.split("Signature:", 1)[1].strip()
        msg = x_login.encode("utf-8") + x_date.encode("utf-8") + raw_body
        expected = hmac.new(secret_key.encode("utf-8"), msg, hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected.lower(), received.lower()):
            return True, "ok"
        return False, "dLocal V2-HMAC-SHA256 signature mismatch."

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
        secret_key = str(secrets_dict.get("secret_key") or "dlocal_sandbox_secret")
        x_login = str(public_config.get("x_login") or "")
        x_date = _utc_iso()
        payload = {
            "event_id": f"dlocal_evt_{secrets.token_hex(8)}",
            "event_type": "payment.paid",
            "status": "paid",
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
        sig = hmac.new(
            secret_key.encode("utf-8"),
            x_login.encode("utf-8") + x_date.encode("utf-8") + raw,
            hashlib.sha256,
        ).hexdigest()
        return raw, {
            "Authorization": f"V2-HMAC-SHA256, Signature: {sig}",
            "X-Date": x_date,
            "Content-Type": "application/json",
        }


def get_americas_adapters() -> dict[str, StandardEmbeddedProviderAdapter]:
    return {
        "square": SquareAdapter(),
        "braintree": BraintreeAdapter(),
        "mercadopago": MercadoPagoAdapter(),
        "authorize_net": AuthorizeNetAdapter(),
        "dlocal": DLocalAdapter(),
    }
