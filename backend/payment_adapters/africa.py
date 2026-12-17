#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Africa First-Class Virtual POS Adapters (6 Verified Gateways).

- `paystack`: Paystack InlineJS (Nigeria, Ghana, South Africa, Kenya, Cote d'Ivoire)
- `flutterwave`: Flutterwave Inline v3 (Pan-Africa 30+ countries & diaspora)
- `payfast`: PayFast Onsite Modal (South Africa ZAR Instant EFT & Cards)
- `paymob`: Paymob Unified Checkout iFrame (Egypt, North Africa & GCC)
- `dpo_pay`: DPO Pay PayGate iFrame (East & Southern Africa)
- `pesapal`: Pesapal API 3.0 Embedded iFrame (East Africa M-Pesa & Cards)
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
import urllib.parse
from typing import Any

from payment_providers import (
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
# 1. Paystack (InlineJS — Nigeria, Ghana, South Africa, Kenya, CI)
# ---------------------------------------------------------------------------
class PaystackAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://js.paystack.co/v2/inline.js"
    outer_iframe = False
    session_prefix = "ps_acc"
    payment_prefix = "ps_ref"
    refund_prefix = "ps_rfnd"
    webhook_header = "x-paystack-signature"
    webhook_secret_field = "secret_key"
    webhook_algorithm = "hmac_sha512_hex"
    sandbox_required_prefixes = {
        "public_key": ("pk_test_",),
        "secret_key": ("sk_test_",),
    }
    live_required_prefixes = {
        "public_key": ("pk_live_",),
        "secret_key": ("sk_live_",),
    }
    sandbox_forbidden_prefixes = {
        "public_key": ("pk_live_",),
        "secret_key": ("sk_live_",),
    }
    live_forbidden_prefixes = {
        "public_key": ("pk_test_",),
        "secret_key": ("sk_test_",),
    }

    spec = ProviderSpec(
        provider_id="paystack",
        display_name="Paystack (InlineJS / Sub-Saharan Africa)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paystack_inline_js",
        supported_ui_modes=("paystack_inline_js",),
        official_docs=(
            "https://paystack.com/docs/payments/accept-payments/#popup",
            "https://paystack.com/docs/payments/webhooks/",
        ),
        supported_countries=("NG", "GH", "ZA", "KE", "CI"),
        supported_currencies=("NGN", "GHS", "ZAR", "KES", "XOF", "USD"),
        supported_locales=("en", "fr"),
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
        public_fields=("public_key",),
        secret_fields=("secret_key",),
        continent="africa",
        continents=("africa",),
        region_label="Nigeria, Ghana, South Africa, Kenya & Cote d'Ivoire",
        home_country="NG",
        priority_countries=("NG", "GH", "ZA", "KE", "CI"),
        local_payment_methods=("Verve", "M-Pesa", "Mobile Money", "Bank Transfer", "USSD", "EFT", "Visa/Mastercard"),
        webhook_signature_scheme="HMAC-SHA512 hex x-paystack-signature over raw JSON body with secret_key",
        notes="Official Paystack InlineJS v2 popup. Strictly enforces pk_test_/sk_test_ in sandbox and pk_live_/sk_live_ in live.",
    )


# ---------------------------------------------------------------------------
# 2. Flutterwave (Inline v3 — Pan-Africa)
# ---------------------------------------------------------------------------
class FlutterwaveAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://checkout.flutterwave.com/v3.js"
    outer_iframe = False
    session_prefix = "flw_sess"
    payment_prefix = "flw_tx"
    refund_prefix = "flw_ref"
    webhook_header = "verif-hash"
    webhook_secret_field = "webhook_secret_hash"
    webhook_algorithm = "callback_token"
    sandbox_required_prefixes = {
        "public_key": ("FLWPUBK_TEST-",),
        "secret_key": ("FLWSECK_TEST-",),
    }
    live_required_prefixes = {
        "public_key": ("FLWPUBK-",),
        "secret_key": ("FLWSECK-",),
    }
    sandbox_forbidden_prefixes = {
        "public_key": ("FLWPUBK-",),
        "secret_key": ("FLWSECK-",),
    }
    live_forbidden_prefixes = {
        "public_key": ("FLWPUBK_TEST-",),
        "secret_key": ("FLWSECK_TEST-",),
    }

    spec = ProviderSpec(
        provider_id="flutterwave",
        display_name="Flutterwave (Inline v3 / Pan-Africa)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="flutterwave_inline_v3",
        supported_ui_modes=("flutterwave_inline_v3",),
        official_docs=(
            "https://developer.flutterwave.com/docs/collecting-payments/inline",
            "https://developer.flutterwave.com/docs/integration-guides/webhooks/",
        ),
        supported_countries=(
            "NG", "GH", "KE", "ZA", "UG", "TZ", "RW", "ZM", "CM", "SN", "CI",
            "EG", "MA", "MW", "ET", "BF", "ML", "SL", "GB", "US",
        ),
        supported_currencies=(
            "NGN", "GHS", "KES", "ZAR", "UGX", "TZS", "RWF", "ZMW", "XAF",
            "XOF", "EGP", "MAD", "USD", "EUR", "GBP",
        ),
        supported_locales=("en", "fr", "sw", "ar"),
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
        public_fields=("public_key",),
        secret_fields=("secret_key", "webhook_secret_hash"),
        continent="africa",
        continents=("africa", "europe", "americas"),
        region_label="Pan-Africa (30+ Countries & Diaspora)",
        home_country="NG",
        priority_countries=("NG", "GH", "KE", "ZA", "UG", "TZ", "RW", "ZM", "CM", "SN", "CI", "EG", "MA"),
        local_payment_methods=("M-Pesa", "MTN MoMo", "Airtel Money", "Verve", "USSD", "Bank Transfer", "Apple Pay"),
        webhook_signature_scheme="Constant-time verif-hash header verification against webhook_secret_hash",
        notes="Official Flutterwave Inline v3 checkout modal across Pan-Africa. Enforces FLWPUBK_TEST-/FLWSECK_TEST- in sandbox and FLWPUBK-/FLWSECK- in live.",
    )


# ---------------------------------------------------------------------------
# 3. PayFast (Onsite Modal — South Africa)
# ---------------------------------------------------------------------------
class PayFastAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://sandbox.payfast.co.za/onsite/engine.js"
    outer_iframe = False
    session_prefix = "pf_uuid"
    payment_prefix = "pf_pay"
    refund_prefix = "pf_ref"
    webhook_header = "X-PayFast-Signature"
    webhook_secret_field = "passphrase"
    webhook_fallback_secret_field = "merchant_key"
    sandbox_forbidden_exact = {"sandbox_mode": ("0", "false", "False")}
    live_forbidden_exact = {"sandbox_mode": ("1", "true", "True")}

    spec = ProviderSpec(
        provider_id="payfast",
        display_name="PayFast (Onsite Modal / South Africa)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="payfast_onsite_modal",
        supported_ui_modes=("payfast_onsite_modal",),
        official_docs=(
            "https://developers.payfast.co.za/docs#onsite_payments",
            "https://developers.payfast.co.za/docs#step_4_confirm_payment",
        ),
        supported_countries=("ZA",),
        supported_currencies=("ZAR",),
        supported_locales=("en", "af"),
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
        public_fields=("merchant_id", "sandbox_mode"),
        secret_fields=("merchant_key", "passphrase"),
        continent="africa",
        continents=("africa",),
        region_label="South Africa (ZAR Instant EFT & Cards)",
        home_country="ZA",
        priority_countries=("ZA",),
        local_payment_methods=("Instant EFT", "SnapScan", "Zapper", "Mobicred", "SCode", "Visa/Mastercard", "Apple Pay"),
        webhook_signature_scheme="HMAC-SHA256 canonical sorted ITN field signature bound with passphrase",
        notes="Official PayFast Onsite Modal for South African ZAR merchants (Instant EFT, SnapScan, Zapper, Cards).",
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
                "https://sandbox.payfast.co.za/onsite/engine.js"
                if mode == "sandbox"
                else "https://www.payfast.co.za/onsite/engine.js"
            ),
            "uuid": session_id,
        }

    @staticmethod
    def _canonical_itn_string(data: dict[str, Any]) -> str:
        pairs = [
            (k, str(v))
            for k, v in sorted(data.items())
            if k != "signature" and v is not None and str(v) != ""
        ]
        return urllib.parse.urlencode(pairs)

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        secret = self._get_webhook_secret(secrets_dict)
        if not secret:
            return False, "Missing PayFast passphrase or merchant_key."
        data = _parse_json_body(raw_body)
        received = (_header_get(headers, "X-PayFast-Signature") or str(data.get("signature") or "")).strip()
        if not received:
            return False, "Missing PayFast ITN signature."
        canonical = self._canonical_itn_string(data)
        expected = hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected.lower(), received.lower()):
            return True, "ok"
        return False, "PayFast ITN HMAC-SHA256 signature mismatch."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        st_raw = str(data.get("payment_status") or "COMPLETE").upper()
        smap = {
            "COMPLETE": "captured",
            "FAILED": "failed",
            "CANCELLED": "cancelled",
            "PENDING": "pending_3ds",
        }
        currency = str(data.get("currency") or "ZAR").upper()
        amt_minor = _decimal_str_to_minor(data.get("amount_gross"), currency) if data.get("amount_gross") is not None else None
        return NormalizedWebhookEvent(
            provider_id="payfast",
            event_id=str(data.get("pf_payment_id") or data.get("m_payment_id") or ""),
            event_type=f"payfast.itn.{st_raw.lower()}",
            target_status=smap.get(st_raw, "initiated"),
            provider_payment_id=str(data.get("pf_payment_id") or ""),
            provider_session_id=str(data.get("m_payment_id") or ""),
            order_id=int(data["custom_int2"]) if str(data.get("custom_int2") or "").isdigit() else None,
            invoice_id=int(data["custom_int3"]) if str(data.get("custom_int3") or "").isdigit() else None,
            tenant_id=int(data["custom_int1"]) if str(data.get("custom_int1") or "").isdigit() else None,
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
        secret = self._get_webhook_secret(secrets_dict) or "payfast_sandbox_passphrase"
        payload: dict[str, Any] = {
            "m_payment_id": provider_session_id,
            "pf_payment_id": provider_payment_id,
            "payment_status": "COMPLETE",
            "amount_gross": _minor_to_decimal_str(amount_minor, currency),
            "currency": currency.upper(),
            "custom_int1": str(tenant_id),
            "custom_int2": str(order_id),
            "custom_int3": str(invoice_id),
        }
        canonical = self._canonical_itn_string(payload)
        sig = hmac.new(secret.encode("utf-8"), canonical.encode("utf-8"), hashlib.sha256).hexdigest()
        payload["signature"] = sig
        raw = urllib.parse.urlencode(payload).encode("utf-8")
        return raw, {
            "X-PayFast-Signature": sig,
            "Content-Type": "application/x-www-form-urlencoded",
        }

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        cur = str(data.get("currency") or "ZAR").upper()
        cur_minor = _decimal_str_to_minor(data.get("amount_gross") or "0", cur)
        data["amount_gross"] = _minor_to_decimal_str(cur_minor + 100, cur)
        return urllib.parse.urlencode(data).encode("utf-8"), dict(headers or {})


# ---------------------------------------------------------------------------
# 4. Paymob (Unified Checkout iFrame — Egypt, North Africa & GCC)
# ---------------------------------------------------------------------------
class PaymobAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://accept.paymob.com/unifiedcheckout/"
    outer_iframe = True
    session_prefix = "pm_int"
    payment_prefix = "pm_tx"
    refund_prefix = "pm_ref"
    webhook_header = "X-Paymob-Hmac"
    webhook_secret_field = "hmac_secret"
    sandbox_forbidden_prefixes = {
        "public_key": ("egy_pk_live_", "are_pk_live_", "sau_pk_live_", "live_"),
        "secret_key": ("egy_sk_live_", "are_sk_live_", "sau_sk_live_", "live_"),
    }
    live_forbidden_prefixes = {
        "public_key": ("egy_pk_test_", "are_pk_test_", "sau_pk_test_", "test_", "sandbox_"),
        "secret_key": ("egy_sk_test_", "are_sk_test_", "sau_sk_test_", "test_", "sandbox_"),
    }

    spec = ProviderSpec(
        provider_id="paymob",
        display_name="Paymob (Unified Checkout iFrame / North Africa & MENA)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paymob_unified_iframe",
        supported_ui_modes=("paymob_unified_iframe",),
        official_docs=(
            "https://developers.paymob.com/egypt/checkout-api/intention-api",
            "https://developers.paymob.com/egypt/manage-callback/hmac-calculation",
        ),
        supported_countries=("EG", "AE", "SA", "OM", "PK"),
        supported_currencies=("EGP", "AED", "SAR", "OMR", "PKR", "USD", "EUR"),
        supported_locales=("ar", "en"),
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
        public_fields=("public_key", "integration_id"),
        secret_fields=("secret_key", "hmac_secret"),
        continent="africa",
        continents=("africa", "asia"),
        region_label="Egypt, North Africa & GCC (EG, AE, SA, OM, PK)",
        home_country="EG",
        priority_countries=("EG", "AE", "SA", "OM", "PK"),
        local_payment_methods=("Meeza", "Vodafone Cash", "Orange Cash", "ValU", "Fawry", "mada", "Apple Pay"),
        webhook_signature_scheme="HMAC-SHA512 hex X-Paymob-Hmac over concatenated canonical transaction fields",
        notes="Official Paymob Unified Checkout iFrame covering Egypt, UAE, Saudi Arabia, Oman, and Pakistan with canonical HMAC-SHA512 callback verification.",
    )

    @staticmethod
    def _paymob_concat(obj: dict[str, Any]) -> str:
        order_obj = obj.get("order") if isinstance(obj.get("order"), dict) else {}
        return (
            f"{obj.get('amount_cents', '')}"
            f"{obj.get('created_at', '')}"
            f"{obj.get('currency', '')}"
            f"{str(obj.get('error_occured', 'false')).lower()}"
            f"{obj.get('id', '')}"
            f"{order_obj.get('id', obj.get('order_id', ''))}"
            f"{str(obj.get('pending', 'false')).lower()}"
            f"{str(obj.get('success', 'false')).lower()}"
        )

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        hmac_secret = str(secrets_dict.get("hmac_secret") or "").strip()
        if not hmac_secret:
            return False, "Missing Paymob hmac_secret."
        data = _parse_json_body(raw_body)
        received = (_header_get(headers, "X-Paymob-Hmac") or str(data.get("hmac") or "")).strip()
        if not received:
            return False, "Missing Paymob HMAC signature (X-Paymob-Hmac)."
        obj = data.get("obj") if isinstance(data.get("obj"), dict) else data
        concat_str = self._paymob_concat(obj)
        expected = hmac.new(hmac_secret.encode("utf-8"), concat_str.encode("utf-8"), hashlib.sha512).hexdigest()
        if hmac.compare_digest(expected.lower(), received.lower()):
            return True, "ok"
        return False, "Paymob canonical HMAC-SHA512 verification failed."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        obj = data.get("obj") if isinstance(data.get("obj"), dict) else data
        meta = obj.get("extras") if isinstance(obj.get("extras"), dict) else {}
        success = str(obj.get("success") or "").lower() == "true" or obj.get("success") is True
        pending = str(obj.get("pending") or "").lower() == "true" or obj.get("pending") is True
        if success:
            target = "captured"
        elif pending:
            target = "pending_3ds"
        else:
            target = "failed"
        currency = str(obj.get("currency") or "EGP").upper()
        amt_minor = int(obj["amount_cents"]) if obj.get("amount_cents") is not None else None
        order_obj = obj.get("order") if isinstance(obj.get("order"), dict) else {}
        return NormalizedWebhookEvent(
            provider_id="paymob",
            event_id=str(data.get("event_id") or f"paymob-{obj.get('id', '')}-{target}"),
            event_type=str(data.get("type") or "TRANSACTION"),
            target_status=target,
            provider_payment_id=str(obj.get("id") or ""),
            provider_session_id=str(order_obj.get("id") or obj.get("session_id") or ""),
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
        hmac_secret = str(secrets_dict.get("hmac_secret") or "paymob_sandbox_hmac")
        obj: dict[str, Any] = {
            "id": provider_payment_id,
            "order": {"id": provider_session_id},
            "amount_cents": int(amount_minor),
            "currency": currency.upper(),
            "created_at": _utc_iso(),
            "error_occured": False,
            "pending": False,
            "success": True,
            "extras": {
                "order_id": str(order_id),
                "invoice_id": str(invoice_id),
                "tenant_id": str(tenant_id),
            },
        }
        sig = hmac.new(hmac_secret.encode("utf-8"), self._paymob_concat(obj).encode("utf-8"), hashlib.sha512).hexdigest()
        payload = {
            "event_id": f"pm_evt_{secrets.token_hex(8)}",
            "type": "TRANSACTION",
            "obj": obj,
            "hmac": sig,
        }
        raw = json.dumps(payload, separators=(",", ":")).encode("utf-8")
        return raw, {"X-Paymob-Hmac": sig, "Content-Type": "application/json"}

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        if isinstance(data.get("obj"), dict):
            data["obj"]["amount_cents"] = int(data["obj"].get("amount_cents") or 0) + 1
        return json.dumps(data, separators=(",", ":")).encode("utf-8"), dict(headers or {})


# ---------------------------------------------------------------------------
# 5. DPO Pay (PayGate iFrame — East & Southern Africa)
# ---------------------------------------------------------------------------
class DPOPayAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://secure.3gdirectpay.com/payv2.php"
    outer_iframe = True
    session_prefix = "dpo_tok"
    payment_prefix = "dpo_tx"
    refund_prefix = "dpo_ref"
    webhook_header = "X-DPO-Signature"
    webhook_secret_field = "webhook_secret"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_forbidden_prefixes = {"company_token": ("live_", "prod_")}
    live_forbidden_prefixes = {"company_token": ("sandbox_", "test_", "sb_")}

    spec = ProviderSpec(
        provider_id="dpo_pay",
        display_name="DPO Pay (PayGate iFrame / East & Southern Africa)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="dpo_paygate_iframe",
        supported_ui_modes=("dpo_paygate_iframe",),
        official_docs=("https://directpayonline.atlassian.net/wiki/spaces/API/overview",),
        supported_countries=(
            "KE", "TZ", "UG", "RW", "ZM", "BW", "NA", "ZW", "ZA", "MU",
            "GH", "NG", "MZ", "MW", "ET", "SZ",
        ),
        supported_currencies=(
            "KES", "TZS", "UGX", "RWF", "ZMW", "BWP", "NAD", "ZAR", "MUR",
            "GHS", "NGN", "USD", "EUR", "GBP",
        ),
        supported_locales=("en", "fr", "sw", "pt"),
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
        public_fields=("company_token", "service_type"),
        secret_fields=("webhook_secret",),
        continent="africa",
        continents=("africa",),
        region_label="East & Southern Africa (16 Countries)",
        home_country="KE",
        priority_countries=("KE", "TZ", "UG", "RW", "ZM", "BW", "NA", "ZW", "ZA", "MU", "GH", "NG", "MZ", "MW"),
        local_payment_methods=("M-Pesa", "Airtel Money", "Tigo Pesa", "MTN MoMo", "Visa/Mastercard", "Amex"),
        webhook_signature_scheme="HMAC-SHA256 hex X-DPO-Signature over raw JSON body",
        notes="Official DPO Pay / PayGate iFrame gateway across East & Southern Africa (Kenya, Tanzania, Uganda, Rwanda, Zambia, Botswana, Namibia, South Africa, Mauritius).",
    )


# ---------------------------------------------------------------------------
# 6. Pesapal (API 3.0 Embedded iFrame — East Africa)
# ---------------------------------------------------------------------------
class PesapalAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://cybqa.pesapal.com/pesapaliframe/PesapalIframe3"
    outer_iframe = True
    session_prefix = "psp_trk"
    payment_prefix = "psp_pay"
    refund_prefix = "psp_ref"
    webhook_header = "X-Pesapal-Signature"
    webhook_secret_field = "webhook_secret"
    webhook_fallback_secret_field = "consumer_secret"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_forbidden_prefixes = {
        "consumer_key": ("live_", "prod_"),
        "consumer_secret": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "consumer_key": ("sandbox_", "test_", "sb_"),
        "consumer_secret": ("sandbox_", "test_", "sb_"),
    }

    spec = ProviderSpec(
        provider_id="pesapal",
        display_name="Pesapal (API 3.0 iFrame / East Africa)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="pesapal_api3_iframe",
        supported_ui_modes=("pesapal_api3_iframe",),
        official_docs=("https://developer.pesapal.com/how-to-integrate/e-commerce/api-30-json/api-reference",),
        supported_countries=("KE", "UG", "TZ", "RW", "MW", "ZM", "ZW"),
        supported_currencies=("KES", "UGX", "TZS", "RWF", "MWK", "ZMW", "USD", "EUR", "GBP"),
        supported_locales=("en", "sw", "fr"),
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
        public_fields=("consumer_key", "ipn_id"),
        secret_fields=("consumer_secret", "webhook_secret"),
        continent="africa",
        continents=("africa",),
        region_label="East Africa (KE, UG, TZ, RW, MW, ZM, ZW)",
        home_country="KE",
        priority_countries=("KE", "UG", "TZ", "RW", "MW", "ZM", "ZW"),
        local_payment_methods=("M-Pesa", "Airtel Money", "MTN Mobile Money", "Equitel", "Visa/Mastercard"),
        webhook_signature_scheme="HMAC-SHA256 hex X-Pesapal-Signature over raw JSON IPN body",
        notes="Official Pesapal API 3.0 Embedded iFrame for East Africa (Kenya, Uganda, Tanzania, Rwanda, Malawi, Zambia, Zimbabwe).",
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
        base = "https://cybqa.pesapal.com" if mode == "sandbox" else "https://pay.pesapal.com"
        return {
            "sdk_url": f"{base}/pesapaliframe/PesapalIframe3?OrderTrackingId={session_id}",
            "order_tracking_id": session_id,
        }


def get_africa_adapters() -> dict[str, StandardEmbeddedProviderAdapter]:
    return {
        "paystack": PaystackAdapter(),
        "flutterwave": FlutterwaveAdapter(),
        "payfast": PayFastAdapter(),
        "paymob": PaymobAdapter(),
        "dpo_pay": DPOPayAdapter(),
        "pesapal": PesapalAdapter(),
    }
