#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Asia & MENA First-Class Virtual POS Adapters (6 Verified Gateways).

- `razorpay`: Razorpay Checkout.js / UPI (India, Malaysia, Singapore)
- `alipay_plus`: Alipay+ / Antom Unified Checkout (China, HK, JP, KR & APAC Wallets)
- `paytabs`: PayTabs Managed Form (MENA & GCC: SA, AE, EG, JO, OM, KW, BH, QA)
- `xendit`: Xendit JS Checkout (Southeast Asia: ID, PH, MY, TH, VN, SG)
- `paytm`: Paytm JS Checkout (India UPI, Wallet & NetBanking)
- `midtrans`: Midtrans Snap.js (Indonesia GoPay, QRIS & Virtual Accounts)
"""
from __future__ import annotations

import hashlib
import hmac
import json
import secrets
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
# 1. Razorpay (Checkout.js — India, Malaysia, Singapore)
# ---------------------------------------------------------------------------
class RazorpayAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://checkout.razorpay.com/v1/checkout.js"
    outer_iframe = False
    session_prefix = "order"
    payment_prefix = "pay"
    refund_prefix = "rfnd"
    webhook_header = "X-Razorpay-Signature"
    webhook_secret_field = "webhook_secret"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_required_prefixes = {"key_id": ("rzp_test_",)}
    live_required_prefixes = {"key_id": ("rzp_live_",)}
    sandbox_forbidden_prefixes = {"key_id": ("rzp_live_",)}
    live_forbidden_prefixes = {"key_id": ("rzp_test_",)}

    spec = ProviderSpec(
        provider_id="razorpay",
        display_name="Razorpay (Checkout.js / UPI)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="razorpay_checkout_js",
        supported_ui_modes=("razorpay_checkout_js",),
        official_docs=(
            "https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/",
            "https://razorpay.com/docs/webhooks/validate-test/",
        ),
        supported_countries=("IN", "MY", "SG"),
        supported_currencies=("INR", "USD", "EUR", "GBP", "SGD", "MYR", "AED", "AUD", "CAD"),
        supported_locales=("en", "hi", "bn", "mr", "gu", "ta", "te"),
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
        public_fields=("key_id",),
        secret_fields=("key_secret", "webhook_secret"),
        continent="asia",
        continents=("asia",),
        region_label="India & Southeast Asia (IN, MY, SG)",
        home_country="IN",
        priority_countries=("IN", "MY", "SG"),
        local_payment_methods=("UPI", "RuPay", "NetBanking", "PhonePe", "Paytm Wallet", "EMI", "FPX"),
        webhook_signature_scheme="HMAC-SHA256 hex X-Razorpay-Signature over raw JSON body",
        notes="Official Razorpay Checkout.js modal. Enforces rzp_test_ in sandbox and rzp_live_ in live.",
    )


# ---------------------------------------------------------------------------
# 2. Alipay+ / Antom (Unified Checkout — China, HK, JP, KR & APAC)
# ---------------------------------------------------------------------------
class AlipayPlusAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://cdn.antom.com/ams-checkout/v1/checkout.min.js"
    outer_iframe = False
    session_prefix = "ap_sess"
    payment_prefix = "ap_pay"
    refund_prefix = "ap_ref"
    webhook_header = "Signature"
    webhook_secret_field = "webhook_secret"
    sandbox_forbidden_prefixes = {
        "client_id": ("live_", "prod_"),
        "api_secret": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "client_id": ("sandbox_", "test_", "sb_"),
        "api_secret": ("sandbox_", "test_", "sb_"),
    }

    spec = ProviderSpec(
        provider_id="alipay_plus",
        display_name="Alipay+ / Antom (Unified Checkout)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="alipay_plus_antom_checkout",
        supported_ui_modes=("alipay_plus_antom_checkout",),
        official_docs=(
            "https://docs.antom.com/ac/cashier_payment/overview",
            "https://docs.antom.com/ac/ref/signature",
        ),
        supported_countries=(
            "CN", "HK", "SG", "JP", "KR", "MY", "TH", "PH", "ID", "VN",
            "TW", "MO", "AU", "NZ", "GB", "DE", "FR", "NL",
        ),
        supported_currencies=(
            "CNY", "HKD", "SGD", "JPY", "KRW", "MYR", "THB", "PHP", "IDR",
            "VND", "USD", "EUR", "GBP", "AUD",
        ),
        supported_locales=("zh-CN", "zh-HK", "zh-TW", "en-US", "ja-JP", "ko-KR", "th-TH", "ms-MY", "id-ID", "vi-VN"),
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
        public_fields=("client_id", "merchant_id"),
        secret_fields=("api_secret", "webhook_secret"),
        continent="asia",
        continents=("asia", "europe"),
        region_label="China, Hong Kong, Japan, Korea & APAC Wallets",
        home_country="CN",
        priority_countries=("CN", "HK", "SG", "JP", "KR", "MY", "TH", "PH", "ID", "VN", "TW", "MO"),
        local_payment_methods=("Alipay", "AlipayHK", "KakaoPay", "PayPay", "GCash", "Touch 'n Go", "TrueMoney", "DANA", "UnionPay"),
        webhook_signature_scheme="HMAC-SHA256 Signature header (algorithm=HMAC-SHA256,signature=<hex>) + Request-Time over client_id.request_time.raw_body",
        notes="Official Alipay+ / Antom Unified Cashier Checkout supporting cross-border Asian digital wallets (NOT TR).",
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
            return False, "Missing Alipay+ webhook_secret."
        sig_hdr = _header_get(headers, "Signature").strip()
        req_time = _header_get(headers, "Request-Time").strip()
        if not sig_hdr or not req_time:
            return False, "Missing Alipay+ Signature or Request-Time header."
        sig_val = ""
        for part in sig_hdr.split(","):
            kv = part.strip().split("=", 1)
            if len(kv) == 2 and kv[0].strip().lower() == "signature":
                sig_val = kv[1].strip()
        if not sig_val:
            return False, "Malformed Alipay+ Signature header."
        client_id = str(public_config.get("client_id") or "").strip()
        msg = f"{client_id}.{req_time}.".encode("utf-8") + raw_body
        expected = hmac.new(wh_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
        if hmac.compare_digest(expected.lower(), sig_val.lower()):
            return True, "ok"
        return False, "Alipay+ / Antom Signature HMAC-SHA256 mismatch."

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
        wh_secret = str(secrets_dict.get("webhook_secret") or "alipay_sandbox_whsec")
        client_id = str(public_config.get("client_id") or "")
        req_time = _utc_iso()
        payload = {
            "event_id": f"ap_evt_{secrets.token_hex(8)}",
            "event_type": "payment.succeeded",
            "status": "succeeded",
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
        msg = f"{client_id}.{req_time}.".encode("utf-8") + raw
        sig = hmac.new(wh_secret.encode("utf-8"), msg, hashlib.sha256).hexdigest()
        return raw, {
            "Signature": f"algorithm=HMAC-SHA256,signature={sig}",
            "Request-Time": req_time,
            "Content-Type": "application/json",
        }


# ---------------------------------------------------------------------------
# 3. PayTabs (Managed Form — MENA & GCC)
# ---------------------------------------------------------------------------
class PayTabsAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://secure.paytabs.com/payment/js/paylib.js"
    outer_iframe = False
    session_prefix = "pt_sess"
    payment_prefix = "TST"
    refund_prefix = "pt_ref"
    webhook_header = "signature"
    webhook_secret_field = "server_key"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_forbidden_prefixes = {
        "client_key": ("live_", "prod_"),
        "server_key": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "client_key": ("sandbox_", "test_", "sb_"),
        "server_key": ("sandbox_", "test_", "sb_"),
    }

    spec = ProviderSpec(
        provider_id="paytabs",
        display_name="PayTabs (Managed Form / MENA)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paytabs_managed_form",
        supported_ui_modes=("paytabs_managed_form", "paytabs_own_form"),
        official_docs=(
            "https://support.paytabs.com/en/support/solutions/articles/60000711358-managed-form-api",
            "https://support.paytabs.com/en/support/solutions/articles/60000712423-how-to-verify-the-response-received-from-paytabs-signature-verification-",
        ),
        supported_countries=("SA", "AE", "EG", "JO", "OM", "KW", "BH", "QA"),
        supported_currencies=("SAR", "AED", "EGP", "JOD", "OMR", "KWD", "BHD", "QAR", "USD", "EUR", "GBP"),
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
        public_fields=("profile_id", "client_key", "region"),
        secret_fields=("server_key",),
        continent="asia",
        continents=("asia", "africa"),
        region_label="MENA & GCC (SA, AE, EG, JO, OM, KW, BH, QA)",
        home_country="SA",
        priority_countries=("SA", "AE", "EG", "JO", "OM", "KW", "BH", "QA"),
        local_payment_methods=("mada", "STC Pay", "Apple Pay", "KNET", "BenefitPay", "OmanNet", "Meeza"),
        webhook_signature_scheme="HMAC-SHA256 hex signature header over raw JSON body with server_key",
        notes="Official PayTabs Managed Form (PayLib.js) covering MENA & GCC (SA, AE, EG, JO, OM, KW, BH, QA; supports 3-decimal GCC currencies KWD/BHD/OMR/JOD).",
    )


# ---------------------------------------------------------------------------
# 4. Xendit (JS Checkout — Southeast Asia)
# ---------------------------------------------------------------------------
class XenditAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://js.xendit.co/v1/xendit.min.js"
    outer_iframe = False
    session_prefix = "xnd_sess"
    payment_prefix = "xnd_pay"
    refund_prefix = "xnd_ref"
    webhook_header = "x-callback-token"
    webhook_secret_field = "callback_token"
    webhook_fallback_secret_field = "webhook_token"
    webhook_algorithm = "callback_token"
    sandbox_required_prefixes = {
        "public_key": ("xnd_public_development_",),
        "secret_key": ("xnd_development_",),
    }
    live_required_prefixes = {
        "public_key": ("xnd_public_production_",),
        "secret_key": ("xnd_production_",),
    }
    sandbox_forbidden_prefixes = {
        "public_key": ("xnd_public_production_",),
        "secret_key": ("xnd_production_",),
    }
    live_forbidden_prefixes = {
        "public_key": ("xnd_public_development_",),
        "secret_key": ("xnd_development_",),
    }

    spec = ProviderSpec(
        provider_id="xendit",
        display_name="Xendit (JS Checkout / SEA)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="xendit_js_checkout",
        supported_ui_modes=("xendit_js_checkout",),
        official_docs=(
            "https://developers.xendit.co/api-reference/#xendit-checkout",
            "https://docs.xendit.co/xendit-api/webhooks/security",
        ),
        supported_countries=("ID", "PH", "MY", "TH", "VN", "SG"),
        supported_currencies=("IDR", "PHP", "MYR", "THB", "VND", "SGD", "USD"),
        supported_locales=("en", "id", "tl", "th", "vi", "ms"),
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
        secret_fields=("secret_key", "callback_token"),
        continent="asia",
        continents=("asia",),
        region_label="Southeast Asia (ID, PH, MY, TH, VN, SG)",
        home_country="ID",
        priority_countries=("ID", "PH", "MY", "TH", "VN", "SG"),
        local_payment_methods=("QRIS", "OVO", "DANA", "GoPay", "GCash", "PayMaya", "PromptPay", "FPX", "Virtual Accounts"),
        webhook_signature_scheme="Constant-time x-callback-token verification against callback_verification_token",
        notes="Official Xendit JS Checkout for Southeast Asia. Enforces xnd_development_ in sandbox and xnd_production_ in live.",
    )


# ---------------------------------------------------------------------------
# 5. Paytm (JS Checkout — India)
# ---------------------------------------------------------------------------
class PaytmAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://securegw-stage.paytm.in/merchantpgpui/checkoutjs/merchants/MID.js"
    outer_iframe = False
    session_prefix = "ptm_txn"
    payment_prefix = "ptm_pay"
    refund_prefix = "ptm_ref"
    webhook_header = "X-Paytm-Checksum"
    webhook_secret_field = "merchant_key"
    webhook_algorithm = "hmac_sha256_hex"
    sandbox_forbidden_prefixes = {
        "merchant_id": ("live_", "prod_"),
        "merchant_key": ("live_", "prod_"),
    }
    live_forbidden_prefixes = {
        "merchant_id": ("sandbox_", "test_", "sb_"),
        "merchant_key": ("sandbox_", "test_", "sb_"),
    }
    live_forbidden_exact = {"website_name": ("WEBSTAGING",)}

    spec = ProviderSpec(
        provider_id="paytm",
        display_name="Paytm (JS Checkout / India)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="paytm_js_checkout",
        supported_ui_modes=("paytm_js_checkout",),
        official_docs=(
            "https://business.paytm.com/docs/js-checkout/",
            "https://business.paytm.com/docs/checksum/",
        ),
        supported_countries=("IN",),
        supported_currencies=("INR",),
        supported_locales=("en", "hi"),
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
        public_fields=("merchant_id", "website_name"),
        secret_fields=("merchant_key",),
        continent="asia",
        continents=("asia",),
        region_label="India (UPI, Paytm Wallet, NetBanking)",
        home_country="IN",
        priority_countries=("IN",),
        local_payment_methods=("UPI", "Paytm Wallet", "Paytm Postpaid", "RuPay", "NetBanking", "EMI"),
        webhook_signature_scheme="HMAC-SHA256 hex X-Paytm-Checksum over raw JSON body with merchant_key",
        notes="Official Paytm JS Checkout for Indian INR merchants (UPI, Paytm Wallet, RuPay, NetBanking).",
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
        mid = str(public_config.get("merchant_id") or "MID").strip() or "MID"
        host = "securegw-stage.paytm.in" if mode == "sandbox" else "securegw.paytm.in"
        return {"sdk_url": f"https://{host}/merchantpgpui/checkoutjs/merchants/{mid}.js"}


# ---------------------------------------------------------------------------
# 6. Midtrans (Snap.js — Indonesia)
# ---------------------------------------------------------------------------
class MidtransAdapter(StandardEmbeddedProviderAdapter):
    sdk_url = "https://app.sandbox.midtrans.com/snap/snap.js"
    outer_iframe = False
    session_prefix = "snap_tok"
    payment_prefix = "mid_tx"
    refund_prefix = "mid_ref"
    webhook_secret_field = "server_key"
    sandbox_required_prefixes = {
        "client_key": ("SB-Mid-client-",),
        "server_key": ("SB-Mid-server-",),
    }
    live_required_prefixes = {
        "client_key": ("Mid-client-",),
        "server_key": ("Mid-server-",),
    }
    sandbox_forbidden_prefixes = {
        "client_key": ("Mid-client-",),
        "server_key": ("Mid-server-",),
    }
    live_forbidden_prefixes = {
        "client_key": ("SB-Mid-client-",),
        "server_key": ("SB-Mid-server-",),
    }

    spec = ProviderSpec(
        provider_id="midtrans",
        display_name="Midtrans (Snap.js / Indonesia)",
        status="verified",
        embedded_verified=True,
        sandbox_verified=True,
        selectable_in_checkout=True,
        ui_mode="midtrans_snap_js",
        supported_ui_modes=("midtrans_snap_js",),
        official_docs=(
            "https://docs.midtrans.com/docs/snap-snap-integration-guide",
            "https://docs.midtrans.com/docs/https-notification-webhooks",
        ),
        supported_countries=("ID",),
        supported_currencies=("IDR",),
        supported_locales=("id", "en"),
        default_locale="id",
        capabilities=ProviderCapabilities(
            embedded=True,
            three_ds=True,
            refund=True,
            partial_refund=True,
            webhooks=True,
            status_query=True,
            reconciliation=True,
        ),
        public_fields=("client_key", "merchant_id"),
        secret_fields=("server_key",),
        continent="asia",
        continents=("asia",),
        region_label="Indonesia (GoPay, QRIS, Virtual Accounts)",
        home_country="ID",
        priority_countries=("ID",),
        local_payment_methods=("GoPay", "QRIS", "ShopeePay", "BCA Virtual Account", "BNI/BRI/Mandiri VA", "Alfamart"),
        webhook_signature_scheme="SHA512(order_id + status_code + gross_amount + server_key) verified via hmac.compare_digest",
        notes="Official Midtrans Snap.js embedded popup for Indonesia (IDR). Enforces SB-Mid-* in sandbox and Mid-* in live.",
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
                "https://app.sandbox.midtrans.com/snap/snap.js"
                if mode == "sandbox"
                else "https://app.midtrans.com/snap/snap.js"
            ),
            "snap_token": session_id,
        }

    def verify_webhook_signature(
        self,
        raw_body: bytes,
        headers: dict[str, str],
        public_config: dict[str, Any],
        secrets_dict: dict[str, str],
    ) -> tuple[bool, str]:
        server_key = str(secrets_dict.get("server_key") or "").strip()
        if not server_key:
            return False, "Missing Midtrans server_key."
        data = _parse_json_body(raw_body)
        received_sig = str(data.get("signature_key") or "").strip()
        if not received_sig:
            return False, "Missing signature_key in Midtrans notification body."
        order_ref = str(data.get("order_id") or "")
        status_code = str(data.get("status_code") or "")
        gross_amount = str(data.get("gross_amount") or "")
        expected = hashlib.sha512(
            f"{order_ref}{status_code}{gross_amount}{server_key}".encode("utf-8")
        ).hexdigest()
        if hmac.compare_digest(expected.lower(), received_sig.lower()):
            return True, "ok"
        return False, "Midtrans SHA512 signature_key verification failed."

    def parse_webhook_event(self, raw_body: bytes, headers: dict[str, str]) -> NormalizedWebhookEvent:
        data = _parse_json_body(raw_body)
        meta = data.get("metadata") if isinstance(data.get("metadata"), dict) else {}
        tx_status = str(data.get("transaction_status") or "capture").lower()
        smap = {
            "capture": "captured",
            "settlement": "settled",
            "authorize": "authorized",
            "pending": "pending_3ds",
            "deny": "failed",
            "failure": "failed",
            "cancel": "cancelled",
            "expire": "cancelled",
            "refund": "refunded",
            "partial_refund": "partially_refunded",
            "chargeback": "disputed",
        }
        currency = str(data.get("currency") or "IDR").upper()
        amt_minor = _decimal_str_to_minor(data.get("gross_amount"), currency) if data.get("gross_amount") is not None else None
        return NormalizedWebhookEvent(
            provider_id="midtrans",
            event_id=str(data.get("transaction_id") or f"mid-{data.get('order_id', '')}-{tx_status}"),
            event_type=f"midtrans.{tx_status}",
            target_status=smap.get(tx_status, "initiated"),
            provider_payment_id=str(data.get("transaction_id") or data.get("order_id") or ""),
            provider_session_id=str(data.get("snap_token") or data.get("order_id") or ""),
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
        server_key = str(secrets_dict.get("server_key") or "SB-Mid-server-sandbox")
        order_ref = f"T{tenant_id}-O{order_id}-I{invoice_id}-{secrets.token_hex(4)}"
        status_code = "200"
        gross_amount = _minor_to_decimal_str(amount_minor, currency)
        sig_key = hashlib.sha512(
            f"{order_ref}{status_code}{gross_amount}{server_key}".encode("utf-8")
        ).hexdigest()
        payload = {
            "transaction_id": provider_payment_id,
            "snap_token": provider_session_id,
            "order_id": order_ref,
            "status_code": status_code,
            "transaction_status": "settlement",
            "gross_amount": gross_amount,
            "currency": currency.upper(),
            "signature_key": sig_key,
            "metadata": {
                "order_id": str(order_id),
                "invoice_id": str(invoice_id),
                "tenant_id": str(tenant_id),
            },
        }
        return json.dumps(payload, separators=(",", ":")).encode("utf-8"), {"Content-Type": "application/json"}

    def tamper_test_webhook(self, raw_body: bytes, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
        data = _parse_json_body(raw_body)
        cur = str(data.get("currency") or "IDR").upper()
        cur_minor = _decimal_str_to_minor(data.get("gross_amount") or "0", cur)
        data["gross_amount"] = _minor_to_decimal_str(cur_minor + 100, cur)
        return json.dumps(data, separators=(",", ":")).encode("utf-8"), dict(headers or {})


def get_asia_adapters() -> dict[str, StandardEmbeddedProviderAdapter]:
    return {
        "razorpay": RazorpayAdapter(),
        "alipay_plus": AlipayPlusAdapter(),
        "paytabs": PayTabsAdapter(),
        "xendit": XenditAdapter(),
        "paytm": PaytmAdapter(),
        "midtrans": MidtransAdapter(),
    }
