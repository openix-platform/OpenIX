#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Multi-Tenant Commerce, Catalog, Quotes, Trials, Reservations & Billing Core.

Strict architectural invariants:
- Commerce module defaults to OFF (`commerce_enabled = false`) on both fresh and upgraded installs.
- OpenIX is NEVER a shared treasury or payment intermediary; every operator tenant collects strictly
  into its own merchant account. Every commerce table enforces `tenant_id` isolation.
- All monetary calculations use integer minor units (`*_minor`) and basis-point tax rates
  (`tax_rate_bps`) via `decimal.Decimal` with `ROUND_HALF_UP` — ZERO floating-point money math.
- Accepted quotes and orders carry immutable `snapshot_json`; later catalog edits NEVER mutate them.
- Trials enforce strictly 1 trial per ASN per tenant (`asn_trial_claims`), require NO card by default,
  and NEVER start the trial clock until actual service delivery (`trial_delivered_at`).
- Free packages skip ONLY the payment step while still enforcing contract, eligibility, and inventory.
- Inventory reservations use `BEGIN IMMEDIATE` + a UNIQUE partial index for atomic concurrency safety.
- Internal Invoice / Proforma PDFs are strictly distinct from Payment Receipt PDFs and NEVER masquerade
  as official statutory e-Fatura / e-Arsiv documents.
"""
from __future__ import annotations

import datetime
import html as _html
import io
import json
import re
import secrets
import sqlite3
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional

from fastapi import APIRouter, Depends, Header, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from database import get_conn, get_settings_dict, record_audit, set_setting

# ---------------------------------------------------------------------------
# Constants & Canonical Enums
# ---------------------------------------------------------------------------

COMMERCE_DISABLED_PAYLOAD: dict[str, Any] = {
    "detail": "Commerce & Billing module is disabled by exchange administrator.",
    "commerce_enabled": False,
}

PRODUCT_TYPES = ("ix_port", "ix_vlan", "capacity_upgrade", "ip_transit")
ACCESS_TYPES = ("physical_port", "existing_access_vlan", "lag_upgrade", "transit_hand_off")
PRICING_MODELS = ("fixed", "quote", "free", "lifetime_free", "trial")
BILLING_CYCLES = ("monthly", "quarterly", "annual", "one_time", "lifetime_free")
TRIAL_POST_POLICIES = ("suspend", "notify_only", "cancel")
QUOTE_STATUSES = ("draft", "sent", "accepted", "rejected", "expired", "converted")
ORDER_STATUSES = (
    "draft",
    "pending_contract",
    "awaiting_payment",
    "payment_verified",
    "provisioning_queued",
    "testing",
    "active",
    "suspended",
    "cancelled",
    "failed",
)
RESERVATION_RESOURCE_TYPES = ("vlan", "ipv4", "ipv6", "port", "product_stock")
INVOICE_STATUSES = ("draft", "open", "partially_paid", "paid", "overdue", "disputed", "refunded", "void")
E_DOC_STATUSES = ("not_required", "pending_authorized_integration", "issued", "failed")
STANDARD_TRANSCEIVER_SPEEDS_MBPS = frozenset({1000, 10000, 25000, 40000, 100000, 400000})

DEMO_TENANT_SLUG = "demo-ix-eu"
DEMO_SAMPLE_ASN = 64550


# ---------------------------------------------------------------------------
# Time, Money & Formatting Helpers (ZERO Floating-Point Money Math!)
# ---------------------------------------------------------------------------

def utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def utc_now_iso() -> str:
    return utc_now().strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_tax_minor(amount_minor: int, tax_rate_bps: int) -> int:
    """Compute tax in integer minor units using Decimal ROUND_HALF_UP (basis points: 2000 = 20.00%)."""
    amt = int(amount_minor)
    bps = int(tax_rate_bps)
    if amt == 0 or bps == 0:
        return 0
    raw = (Decimal(amt) * Decimal(bps)) / Decimal(10000)
    return int(raw.quantize(Decimal("1"), rounding=ROUND_HALF_UP))


ZERO_DECIMAL_CURRENCIES = {"JPY", "ISK", "KRW", "VND", "CLP", "PYG", "RWF", "UGX", "XOF", "XAF"}
THREE_DECIMAL_CURRENCIES = {"KWD", "BHD", "OMR", "JOD", "TND"}


def format_minor_currency(amount_minor: int, currency: str = "EUR") -> str:
    """Format integer minor units (e.g. 149050, 'EUR') -> '1,490.50 EUR' using Decimal only."""
    cur = (currency or "EUR").strip().upper()
    if cur in ZERO_DECIMAL_CURRENCIES:
        return f"{int(amount_minor):,} {cur}"
    if cur in THREE_DECIMAL_CURRENCIES:
        val = (Decimal(int(amount_minor)) / Decimal(1000)).quantize(Decimal("0.001"), rounding=ROUND_HALF_UP)
        return f"{val:,.3f} {cur}"
    val = (Decimal(int(amount_minor)) / Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return f"{val:,.2f} {cur}"


def format_tax_rate_bps(tax_rate_bps: int) -> str:
    """Format basis points (e.g. 2000 -> '20.00%') using Decimal only."""
    pct = (Decimal(int(tax_rate_bps)) / Decimal(100)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
    return f"{pct}%"


def _format_speed_label(mbps: int) -> str:
    m = int(mbps or 0)
    if m <= 0:
        return "N/A"
    if m >= 1000 and m % 1000 == 0:
        return f"{m // 1000} Gbit/s"
    return f"{m} Mbit/s"


def auto_speed_display_note(
    physical_port_speed_mbps: int,
    service_rate_limit_mbps: int,
    provided_note: str = "",
) -> str:
    """Clarify service rate limit vs physical Ethernet transceiver speed (e.g. 60G is rate-limit/LAG, not a 60G SFP)."""
    note = (provided_note or "").strip()
    if note:
        return note
    phy = int(physical_port_speed_mbps or 0)
    svc = int(service_rate_limit_mbps or 0)
    if svc <= 0:
        return ""
    if svc >= 1000 and svc % 1000 == 0 and svc not in STANDARD_TRANSCEIVER_SPEEDS_MBPS:
        gbps = svc // 1000
        return f"{gbps} Gbit/s Service Rate Limit / Aggregate Capacity — not a physical {gbps}G Ethernet transceiver"
    if phy == 0:
        return f"{_format_speed_label(svc)} Service Rate Limit over existing physical access"
    if phy > 0 and svc != phy:
        phy_short = f"{phy // 1000}G" if phy >= 1000 and phy % 1000 == 0 else f"{phy}M"
        return f"{_format_speed_label(svc)} Service Rate Limit on {phy_short} physical port"
    return ""


def next_doc_number(prefix: str, tenant_id: int) -> str:
    day = utc_now().strftime("%Y%m%d")
    token = secrets.token_hex(3).upper()
    return f"{prefix}-T{int(tenant_id)}-{day}-{token}"


def _json_loads_safe(raw: Any, default: Any) -> Any:
    if isinstance(raw, (dict, list)):
        return raw
    if not raw:
        return default
    try:
        return json.loads(raw)
    except Exception:
        return default


def _cycle_period_end(start: datetime.datetime, billing_cycle: str) -> datetime.datetime:
    if billing_cycle == "quarterly":
        return start + datetime.timedelta(days=90)
    if billing_cycle == "annual":
        return start + datetime.timedelta(days=365)
    if billing_cycle == "one_time":
        return start
    return start + datetime.timedelta(days=30)


# ---------------------------------------------------------------------------
# Unified SQLite Schema Initialization (Shared Across All Commerce Modules)
# ---------------------------------------------------------------------------

def ensure_commerce_schema(conn: Optional[sqlite3.Connection] = None) -> None:
    """Idempotently create all multi-tenant commerce, billing, payment, provisioning & dunning tables."""
    own_conn = conn is None
    if own_conn:
        conn = get_conn()
    try:
        # Fast-path when called on an existing transaction connection after schema is already initialized
        if not own_conn:
            has_core = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='commerce_demo_state'"
            ).fetchone()
            if has_core:
                return
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS merchant_tenants (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                slug TEXT UNIQUE NOT NULL,
                legal_name TEXT NOT NULL,
                tax_id TEXT NOT NULL DEFAULT '',
                country_code TEXT NOT NULL DEFAULT 'EU',
                default_currency TEXT NOT NULL DEFAULT 'EUR',
                timezone TEXT NOT NULL DEFAULT 'UTC',
                billing_email TEXT NOT NULL DEFAULT '',
                address TEXT NOT NULL DEFAULT '',
                is_default INTEGER NOT NULL DEFAULT 0,
                e_invoice_enabled INTEGER NOT NULL DEFAULT 0,
                e_invoice_provider TEXT NOT NULL DEFAULT '',
                trial_post_policy TEXT NOT NULL DEFAULT 'suspend',
                suspend_days_after_due INTEGER NOT NULL DEFAULT 7,
                cancel_days_after_due INTEGER NOT NULL DEFAULT 30,
                pre_notice_days_json TEXT NOT NULL DEFAULT '[7,3,1]',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS catalog_products (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                sku TEXT NOT NULL,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                product_type TEXT NOT NULL DEFAULT 'ix_port',
                pop_id INTEGER DEFAULT NULL,
                pop_name TEXT NOT NULL DEFAULT '',
                access_type TEXT NOT NULL DEFAULT 'physical_port',
                physical_port_speed_mbps INTEGER NOT NULL DEFAULT 0,
                service_rate_limit_mbps INTEGER NOT NULL DEFAULT 0,
                speed_display_note TEXT NOT NULL DEFAULT '',
                commitment_months INTEGER NOT NULL DEFAULT 0,
                pricing_model TEXT NOT NULL DEFAULT 'fixed',
                setup_fee_minor INTEGER NOT NULL DEFAULT 0,
                recurring_fee_minor INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                tax_rate_bps INTEGER NOT NULL DEFAULT 0,
                billing_cycle TEXT NOT NULL DEFAULT 'monthly',
                due_days INTEGER NOT NULL DEFAULT 14,
                trial_days INTEGER NOT NULL DEFAULT 30,
                trial_requires_card INTEGER NOT NULL DEFAULT 0,
                trial_post_policy TEXT NOT NULL DEFAULT 'suspend',
                requires_contract INTEGER NOT NULL DEFAULT 1,
                requires_existing_access INTEGER NOT NULL DEFAULT 0,
                stock_total INTEGER NOT NULL DEFAULT -1,
                stock_reserved INTEGER NOT NULL DEFAULT 0,
                supported_technically INTEGER NOT NULL DEFAULT 1,
                is_active INTEGER NOT NULL DEFAULT 1,
                price_version INTEGER NOT NULL DEFAULT 1,
                meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, sku)
            );
            CREATE INDEX IF NOT EXISTS idx_catalog_products_tenant
                ON catalog_products(tenant_id, is_active, product_type);

            CREATE TABLE IF NOT EXISTS quotes (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                quote_number TEXT UNIQUE NOT NULL,
                user_id INTEGER NOT NULL,
                member_id INTEGER DEFAULT NULL,
                asn INTEGER NOT NULL DEFAULT 0,
                product_id INTEGER NOT NULL,
                price_version INTEGER NOT NULL DEFAULT 1,
                snapshot_json TEXT NOT NULL DEFAULT '{}',
                setup_fee_minor INTEGER NOT NULL DEFAULT 0,
                recurring_fee_minor INTEGER NOT NULL DEFAULT 0,
                tax_rate_bps INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                billing_cycle TEXT NOT NULL DEFAULT 'monthly',
                commitment_months INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'draft',
                valid_until TEXT NOT NULL DEFAULT '',
                notes TEXT NOT NULL DEFAULT '',
                accepted_at TEXT NOT NULL DEFAULT '',
                converted_order_id INTEGER DEFAULT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_quotes_tenant_user
                ON quotes(tenant_id, user_id, status);

            CREATE TABLE IF NOT EXISTS orders (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_number TEXT UNIQUE NOT NULL,
                user_id INTEGER NOT NULL,
                member_id INTEGER DEFAULT NULL,
                asn INTEGER NOT NULL DEFAULT 0,
                product_id INTEGER NOT NULL,
                quote_id INTEGER DEFAULT NULL,
                pricing_model TEXT NOT NULL DEFAULT 'fixed',
                snapshot_json TEXT NOT NULL DEFAULT '{}',
                pop_name TEXT NOT NULL DEFAULT '',
                vlan_id INTEGER DEFAULT NULL,
                ipv4_address TEXT NOT NULL DEFAULT '',
                ipv6_address TEXT NOT NULL DEFAULT '',
                switch_port TEXT NOT NULL DEFAULT '',
                setup_fee_minor INTEGER NOT NULL DEFAULT 0,
                recurring_fee_minor INTEGER NOT NULL DEFAULT 0,
                subtotal_minor INTEGER NOT NULL DEFAULT 0,
                tax_minor INTEGER NOT NULL DEFAULT 0,
                total_minor INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                billing_cycle TEXT NOT NULL DEFAULT 'monthly',
                order_status TEXT NOT NULL DEFAULT 'draft',
                contract_verified INTEGER NOT NULL DEFAULT 0,
                eligibility_verified INTEGER NOT NULL DEFAULT 0,
                trial_ends_at TEXT NOT NULL DEFAULT '',
                trial_delivered_at TEXT NOT NULL DEFAULT '',
                trial_auto_upgrade_consent INTEGER NOT NULL DEFAULT 0,
                reservation_id INTEGER DEFAULT NULL,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_orders_tenant_user
                ON orders(tenant_id, user_id, order_status);

            CREATE TABLE IF NOT EXISTS inventory_reservations (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_id INTEGER DEFAULT NULL,
                resource_type TEXT NOT NULL,
                resource_key TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'active',
                expires_at TEXT NOT NULL,
                rollback_plan_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS idx_inv_res_active_unique
                ON inventory_reservations(tenant_id, resource_type, resource_key)
                WHERE status IN ('active', 'committed');
            CREATE INDEX IF NOT EXISTS idx_inv_res_order
                ON inventory_reservations(tenant_id, order_id, status);

            CREATE TABLE IF NOT EXISTS invoices (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                invoice_number TEXT UNIQUE NOT NULL,
                order_id INTEGER DEFAULT NULL,
                subscription_id INTEGER DEFAULT NULL,
                user_id INTEGER NOT NULL,
                member_id INTEGER DEFAULT NULL,
                asn INTEGER NOT NULL DEFAULT 0,
                seller_snapshot_json TEXT NOT NULL DEFAULT '{}',
                buyer_snapshot_json TEXT NOT NULL DEFAULT '{}',
                currency TEXT NOT NULL DEFAULT 'EUR',
                subtotal_minor INTEGER NOT NULL DEFAULT 0,
                tax_rate_bps INTEGER NOT NULL DEFAULT 0,
                tax_minor INTEGER NOT NULL DEFAULT 0,
                total_minor INTEGER NOT NULL DEFAULT 0,
                paid_minor INTEGER NOT NULL DEFAULT 0,
                overpaid_minor INTEGER NOT NULL DEFAULT 0,
                service_period_start TEXT NOT NULL DEFAULT '',
                service_period_end TEXT NOT NULL DEFAULT '',
                issued_at TEXT NOT NULL,
                due_at TEXT NOT NULL,
                status TEXT NOT NULL DEFAULT 'open',
                doc_classification TEXT NOT NULL DEFAULT 'internal_proforma',
                e_document_status TEXT NOT NULL DEFAULT 'not_required',
                e_document_ref TEXT NOT NULL DEFAULT '',
                deferred_until TEXT NOT NULL DEFAULT '',
                deferred_by TEXT NOT NULL DEFAULT '',
                deferral_reason TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_invoices_tenant_status
                ON invoices(tenant_id, status, due_at);

            CREATE TABLE IF NOT EXISTS invoice_lines (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                invoice_id INTEGER NOT NULL,
                description TEXT NOT NULL,
                quantity INTEGER NOT NULL DEFAULT 1,
                unit_minor INTEGER NOT NULL DEFAULT 0,
                line_total_minor INTEGER NOT NULL DEFAULT 0,
                tax_rate_bps INTEGER NOT NULL DEFAULT 0,
                tax_minor INTEGER NOT NULL DEFAULT 0,
                line_type TEXT NOT NULL DEFAULT 'recurring',
                FOREIGN KEY (invoice_id) REFERENCES invoices(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_invoice_lines_inv
                ON invoice_lines(invoice_id);

            CREATE TABLE IF NOT EXISTS payments (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                invoice_id INTEGER DEFAULT NULL,
                order_id INTEGER DEFAULT NULL,
                provider_id TEXT NOT NULL DEFAULT 'manual',
                environment TEXT NOT NULL DEFAULT 'sandbox',
                provider_session_id TEXT NOT NULL DEFAULT '',
                provider_payment_id TEXT NOT NULL DEFAULT '',
                idempotency_key TEXT UNIQUE NOT NULL,
                amount_minor INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                payment_status TEXT NOT NULL DEFAULT 'initiated',
                refund_minor INTEGER NOT NULL DEFAULT 0,
                webhook_verified INTEGER NOT NULL DEFAULT 0,
                provider_status_verified INTEGER NOT NULL DEFAULT 0,
                reconciliation_note TEXT NOT NULL DEFAULT '',
                raw_safe_meta_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_payments_tenant_inv
                ON payments(tenant_id, invoice_id, payment_status);

            CREATE TABLE IF NOT EXISTS service_subscriptions (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_id INTEGER DEFAULT NULL,
                user_id INTEGER NOT NULL,
                member_id INTEGER DEFAULT NULL,
                asn INTEGER NOT NULL DEFAULT 0,
                product_id INTEGER DEFAULT NULL,
                product_type TEXT NOT NULL DEFAULT 'ix_port',
                pop_name TEXT NOT NULL DEFAULT '',
                access_type TEXT NOT NULL DEFAULT 'physical_port',
                physical_port_speed_mbps INTEGER NOT NULL DEFAULT 0,
                service_rate_limit_mbps INTEGER NOT NULL DEFAULT 0,
                vlan_id INTEGER DEFAULT NULL,
                ipv4_address TEXT NOT NULL DEFAULT '',
                ipv6_address TEXT NOT NULL DEFAULT '',
                switch_id INTEGER DEFAULT NULL,
                switch_port TEXT NOT NULL DEFAULT '',
                is_trial INTEGER NOT NULL DEFAULT 0,
                trial_ends_at TEXT NOT NULL DEFAULT '',
                is_shared_resource INTEGER NOT NULL DEFAULT 0,
                manually_managed INTEGER NOT NULL DEFAULT 0,
                service_status TEXT NOT NULL DEFAULT 'pending_delivery',
                delivered_at TEXT NOT NULL DEFAULT '',
                suspended_at TEXT NOT NULL DEFAULT '',
                cancelled_at TEXT NOT NULL DEFAULT '',
                last_healthy_at TEXT NOT NULL DEFAULT '',
                next_bill_at TEXT NOT NULL DEFAULT '',
                billing_cycle TEXT NOT NULL DEFAULT 'monthly',
                recurring_fee_minor INTEGER NOT NULL DEFAULT 0,
                currency TEXT NOT NULL DEFAULT 'EUR',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_subscriptions_tenant_status
                ON service_subscriptions(tenant_id, service_status);

            CREATE TABLE IF NOT EXISTS payment_provider_configs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                provider_id TEXT NOT NULL,
                environment TEXT NOT NULL DEFAULT 'sandbox',
                enabled INTEGER NOT NULL DEFAULT 0,
                tested INTEGER NOT NULL DEFAULT 0,
                live_ready INTEGER NOT NULL DEFAULT 0,
                live_activated_by TEXT NOT NULL DEFAULT '',
                live_activated_at TEXT NOT NULL DEFAULT '',
                public_config_json TEXT NOT NULL DEFAULT '{}',
                encrypted_secrets_b64 TEXT NOT NULL DEFAULT '',
                webhook_url TEXT NOT NULL DEFAULT '',
                last_test_at TEXT NOT NULL DEFAULT '',
                last_test_report_json TEXT NOT NULL DEFAULT '{}',
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, provider_id, environment)
            );

            CREATE TABLE IF NOT EXISTS payment_webhook_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                provider_id TEXT NOT NULL,
                event_id TEXT UNIQUE NOT NULL,
                event_type TEXT NOT NULL DEFAULT '',
                payment_id INTEGER DEFAULT NULL,
                invoice_id INTEGER DEFAULT NULL,
                signature_valid INTEGER NOT NULL DEFAULT 0,
                processed INTEGER NOT NULL DEFAULT 0,
                outcome TEXT NOT NULL DEFAULT '',
                received_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS provisioning_jobs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                order_id INTEGER DEFAULT NULL,
                subscription_id INTEGER DEFAULT NULL,
                job_type TEXT NOT NULL DEFAULT 'auto_ix_vlan',
                status TEXT NOT NULL DEFAULT 'queued',
                attempt_count INTEGER NOT NULL DEFAULT 0,
                idempotency_key TEXT UNIQUE NOT NULL,
                preflight_json TEXT NOT NULL DEFAULT '{}',
                config_diff TEXT NOT NULL DEFAULT '',
                rollback_plan_json TEXT NOT NULL DEFAULT '{}',
                execution_log_json TEXT NOT NULL DEFAULT '[]',
                adapter_mode TEXT NOT NULL DEFAULT 'simulated',
                error_detail TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_prov_jobs_tenant_status
                ON provisioning_jobs(tenant_id, status);

            CREATE TABLE IF NOT EXISTS quality_test_runs (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                subscription_id INTEGER DEFAULT NULL,
                order_id INTEGER DEFAULT NULL,
                pop_name TEXT NOT NULL DEFAULT '',
                trigger_source TEXT NOT NULL DEFAULT 'provisioning',
                ipv4_passed INTEGER NOT NULL DEFAULT 0,
                ipv6_passed INTEGER NOT NULL DEFAULT 0,
                overall_passed INTEGER NOT NULL DEFAULT 0,
                checks_json TEXT NOT NULL DEFAULT '[]',
                thresholds_json TEXT NOT NULL DEFAULT '{}',
                blame_assessment TEXT NOT NULL DEFAULT 'indeterminate',
                ticket_id INTEGER DEFAULT NULL,
                tested_at TEXT NOT NULL
            );
            CREATE INDEX IF NOT EXISTS idx_qtr_tenant_sub
                ON quality_test_runs(tenant_id, subscription_id);

            CREATE TABLE IF NOT EXISTS dunning_events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                invoice_id INTEGER NOT NULL,
                subscription_id INTEGER DEFAULT NULL,
                stage TEXT NOT NULL,
                dry_run INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL DEFAULT 'recorded',
                detail_json TEXT NOT NULL DEFAULT '{}',
                created_at TEXT NOT NULL,
                UNIQUE(tenant_id, invoice_id, stage, dry_run)
            );
            CREATE INDEX IF NOT EXISTS idx_dunning_tenant_inv
                ON dunning_events(tenant_id, invoice_id);

            CREATE TABLE IF NOT EXISTS asn_trial_claims (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                asn INTEGER NOT NULL,
                order_id INTEGER DEFAULT NULL,
                subscription_id INTEGER DEFAULT NULL,
                claimed_at TEXT NOT NULL,
                UNIQUE(tenant_id, asn)
            );

            CREATE TABLE IF NOT EXISTS commerce_demo_state (
                id INTEGER PRIMARY KEY CHECK (id = 1),
                is_demo_seeded INTEGER NOT NULL DEFAULT 0,
                demo_tenant_id INTEGER DEFAULT NULL,
                seeded_at TEXT NOT NULL DEFAULT '',
                meta_json TEXT NOT NULL DEFAULT '{}'
            );
            """
        )

        # Strict Default-OFF settings (INSERT OR IGNORE guarantees existing operator configs are never clobbered)
        default_settings = {
            "commerce_enabled": False,
            "dunning_auto_enabled": False,
        }
        for skey, sval in default_settings.items():
            conn.execute(
                "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
                (skey, json.dumps(sval)),
            )

        # Ensure demo state row exists
        conn.execute(
            "INSERT OR IGNORE INTO commerce_demo_state (id, is_demo_seeded, demo_tenant_id, seeded_at, meta_json) VALUES (1, 0, NULL, '', '{}')"
        )

        # Ensure a default primary merchant tenant (id=1) exists so tenant_id=1 is always valid
        tenant_count = conn.execute("SELECT COUNT(*) AS cnt FROM merchant_tenants").fetchone()["cnt"]
        if tenant_count == 0:
            s = get_settings_dict(conn)
            now = utc_now_iso()
            legal_name = (s.get("ixp_legal_name") or s.get("ixp_name") or "OpenIX Exchange Operator").strip()
            tax_id = (s.get("ixp_tax_id") or "").strip()
            billing_email = (s.get("noc_email") or "billing@openix.local").strip()
            address = (s.get("ixp_registered_address") or ", ".join(x for x in [s.get("city"), s.get("country")] if x) or "").strip()
            conn.execute(
                """INSERT OR IGNORE INTO merchant_tenants (
                    id, slug, legal_name, tax_id, country_code, default_currency, timezone,
                    billing_email, address, is_default, e_invoice_enabled, e_invoice_provider,
                    trial_post_policy, suspend_days_after_due, cancel_days_after_due,
                    pre_notice_days_json, created_at, updated_at
                ) VALUES (1, 'default', ?, ?, 'EU', 'EUR', 'UTC', ?, ?, 1, 0, '', 'suspend', 7, 30, '[7,3,1]', ?, ?)""",
                (legal_name, tax_id, billing_email, address, now, now),
            )

        if own_conn:
            conn.commit()
    finally:
        if own_conn:
            conn.close()


# ---------------------------------------------------------------------------
# Feature Gate & Tenant Resolution Helpers
# ---------------------------------------------------------------------------

def is_commerce_enabled(conn: sqlite3.Connection) -> bool:
    s = get_settings_dict(conn)
    return bool(s.get("commerce_enabled", False))


def check_commerce_disabled_response(conn: sqlite3.Connection) -> Optional[JSONResponse]:
    """Return exact HTTP 403 JSONResponse when commerce_enabled is False, else None."""
    if not is_commerce_enabled(conn):
        return JSONResponse(status_code=403, content=COMMERCE_DISABLED_PAYLOAD)
    return None


def require_commerce_enabled(conn: sqlite3.Connection) -> None:
    """Raise HTTPException(403) when commerce_enabled is False (for internal/sibling module calls)."""
    if not is_commerce_enabled(conn):
        raise HTTPException(status_code=403, detail=COMMERCE_DISABLED_PAYLOAD["detail"])


def resolve_tenant(
    conn: sqlite3.Connection,
    tenant_id: Optional[int] = None,
    tenant_slug: Optional[str] = None,
) -> dict[str, Any]:
    """Resolve merchant tenant strictly by explicit ID/slug or fall back to default tenant."""
    if tenant_id is not None:
        row = conn.execute("SELECT * FROM merchant_tenants WHERE id = ?", (int(tenant_id),)).fetchone()
        if not row:
            raise HTTPException(404, f"Merchant tenant {tenant_id} not found.")
        return dict(row)
    if tenant_slug:
        row = conn.execute("SELECT * FROM merchant_tenants WHERE slug = ?", (tenant_slug.strip().lower(),)).fetchone()
        if not row:
            raise HTTPException(404, f"Merchant tenant '{tenant_slug}' not found.")
        return dict(row)
    row = conn.execute(
        "SELECT * FROM merchant_tenants ORDER BY is_default DESC, id ASC LIMIT 1"
    ).fetchone()
    if not row:
        raise HTTPException(500, "No merchant tenant configured.")
    return dict(row)


def _is_admin(user: dict[str, Any]) -> bool:
    return (user.get("role") or "").lower() in ("admin", "superadmin")


def _resolve_user_asns(conn: sqlite3.Connection, uid: int) -> tuple[dict[str, Any], list[int]]:
    urow = conn.execute("SELECT * FROM users WHERE id = ?", (uid,)).fetchone()
    if not urow:
        raise HTTPException(404, "User account not found.")
    u = dict(urow)
    asns: list[int] = []
    if u.get("active_asn"):
        try:
            ai = int(u["active_asn"])
            if ai > 0:
                asns.append(ai)
        except (TypeError, ValueError):
            pass
    for raw in _json_loads_safe(u.get("peeringdb_asns"), []):
        try:
            ai = int(raw)
            if ai > 0 and ai not in asns:
                asns.append(ai)
        except (TypeError, ValueError):
            pass
    return u, asns


def _lookup_member_for_asn(conn: sqlite3.Connection, asn: int) -> Optional[dict[str, Any]]:
    if not asn or int(asn) <= 0:
        return None
    row = conn.execute("SELECT * FROM members WHERE asn = ? LIMIT 1", (int(asn),)).fetchone()
    return dict(row) if row else None


def check_member_contract_approved(conn: sqlite3.Connection, user_id: int, asn: int) -> bool:
    """Return True if the member/ASN has an approved Interconnection Agreement in contract_submissions."""
    try:
        tbl = conn.execute(
            "SELECT name FROM sqlite_master WHERE type='table' AND name='contract_submissions'"
        ).fetchone()
        if not tbl:
            return False
        row = conn.execute(
            """SELECT id FROM contract_submissions
               WHERE status = 'approved' AND (user_id = ? OR (asn > 0 AND asn = ?))
               LIMIT 1""",
            (int(user_id), int(asn or 0)),
        ).fetchone()
        return row is not None
    except Exception:
        return False


def _has_existing_physical_access(conn: sqlite3.Connection, tenant_id: int, user_id: int, asn: int) -> bool:
    """Check if the member already has an active physical port on the exchange or an active physical subscription."""
    member = _lookup_member_for_asn(conn, asn)
    if member and (member.get("status") or "").lower() == "active" and (member.get("port_name") or "").strip():
        return True
    sub = conn.execute(
        """SELECT id FROM service_subscriptions
           WHERE tenant_id = ? AND (user_id = ? OR (asn > 0 AND asn = ?))
             AND access_type = 'physical_port' AND service_status = 'active'
           LIMIT 1""",
        (int(tenant_id), int(user_id), int(asn or 0)),
    ).fetchone()
    return sub is not None


def _build_seller_snapshot(tenant: dict[str, Any]) -> dict[str, Any]:
    return {
        "tenant_id": int(tenant.get("id") or 1),
        "slug": tenant.get("slug", ""),
        "legal_name": tenant.get("legal_name", ""),
        "tax_id": tenant.get("tax_id", ""),
        "country_code": tenant.get("country_code", "EU"),
        "billing_email": tenant.get("billing_email", ""),
        "address": tenant.get("address", ""),
        "e_invoice_enabled": bool(tenant.get("e_invoice_enabled")),
        "e_invoice_provider": tenant.get("e_invoice_provider", ""),
    }


def _build_buyer_snapshot(user_row: dict[str, Any], member_row: Optional[dict[str, Any]], asn: int) -> dict[str, Any]:
    return {
        "user_id": int(user_row["id"]),
        "email": user_row.get("email", ""),
        "legal_name": (
            user_row.get("company_name")
            or (member_row or {}).get("name")
            or user_row.get("full_name")
            or f"AS{asn}"
        ).strip(),
        "tax_id": (user_row.get("legal_tax_id") or "").strip(),
        "address": (user_row.get("legal_address") or "").strip(),
        "asn": int(asn or 0),
        "member_id": int(member_row["id"]) if member_row else None,
    }


def _build_product_snapshot(product: dict[str, Any]) -> dict[str, Any]:
    return {
        "product_id": int(product["id"]),
        "tenant_id": int(product["tenant_id"]),
        "sku": product["sku"],
        "name": product["name"],
        "description": product.get("description", ""),
        "product_type": product["product_type"],
        "pop_id": product.get("pop_id"),
        "pop_name": product.get("pop_name", ""),
        "access_type": product["access_type"],
        "physical_port_speed_mbps": int(product.get("physical_port_speed_mbps") or 0),
        "service_rate_limit_mbps": int(product.get("service_rate_limit_mbps") or 0),
        "speed_display_note": product.get("speed_display_note", ""),
        "commitment_months": int(product.get("commitment_months") or 0),
        "pricing_model": product["pricing_model"],
        "setup_fee_minor": int(product.get("setup_fee_minor") or 0),
        "recurring_fee_minor": int(product.get("recurring_fee_minor") or 0),
        "currency": product.get("currency", "EUR"),
        "tax_rate_bps": int(product.get("tax_rate_bps") or 0),
        "billing_cycle": product.get("billing_cycle", "monthly"),
        "due_days": int(product.get("due_days") or 14),
        "trial_days": int(product.get("trial_days") or 30),
        "trial_requires_card": bool(product.get("trial_requires_card")),
        "trial_post_policy": product.get("trial_post_policy", "suspend"),
        "requires_contract": bool(product.get("requires_contract")),
        "requires_existing_access": bool(product.get("requires_existing_access")),
        "price_version": int(product.get("price_version") or 1),
        "meta": _json_loads_safe(product.get("meta_json"), {}),
        "captured_at": utc_now_iso(),
    }


# ---------------------------------------------------------------------------
# Atomic Inventory Reservation Engine (BEGIN IMMEDIATE + Partial Unique Index)
# ---------------------------------------------------------------------------

def expire_stale_reservations(conn: sqlite3.Connection, tenant_id: Optional[int] = None) -> int:
    """Mark expired active reservations as 'expired' and release their product stock holds."""
    now = utc_now_iso()
    if tenant_id is not None:
        rows = conn.execute(
            """SELECT id, tenant_id, resource_type, rollback_plan_json
               FROM inventory_reservations
               WHERE tenant_id = ? AND status = 'active' AND expires_at < ?""",
            (int(tenant_id), now),
        ).fetchall()
    else:
        rows = conn.execute(
            """SELECT id, tenant_id, resource_type, rollback_plan_json
               FROM inventory_reservations
               WHERE status = 'active' AND expires_at < ?""",
            (now,),
        ).fetchall()

    if not rows:
        return 0

    for row in rows:
        conn.execute(
            "UPDATE inventory_reservations SET status = 'expired', updated_at = ? WHERE id = ?",
            (now, int(row["id"])),
        )
        if row["resource_type"] == "product_stock":
            plan = _json_loads_safe(row["rollback_plan_json"], {})
            pid = plan.get("product_id")
            if pid:
                conn.execute(
                    """UPDATE catalog_products
                       SET stock_reserved = MAX(0, stock_reserved - 1), updated_at = ?
                       WHERE id = ? AND tenant_id = ?""",
                    (now, int(pid), int(row["tenant_id"])),
                )
    return len(rows)


def reserve_resource_atomic(
    conn: sqlite3.Connection,
    tenant_id: int,
    order_id: Optional[int],
    resource_type: str,
    resource_key: str,
    ttl_seconds: int = 1800,
    rollback_plan: Optional[dict[str, Any]] = None,
    manage_transaction: bool = True,
) -> dict[str, Any]:
    """Atomically reserve a single resource using BEGIN IMMEDIATE + UNIQUE partial index."""
    if resource_type not in RESERVATION_RESOURCE_TYPES:
        raise HTTPException(400, f"Invalid reservation resource_type: {resource_type}")
    clean_key = (resource_key or "").strip()
    if not clean_key:
        raise HTTPException(400, "Reservation resource_key must not be empty.")

    now_dt = utc_now()
    now = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    expires_at = (now_dt + datetime.timedelta(seconds=max(60, int(ttl_seconds)))).strftime("%Y-%m-%dT%H:%M:%SZ")
    rb_json = json.dumps(rollback_plan or {}, ensure_ascii=False)

    started_tx = False
    if manage_transaction and not conn.in_transaction:
        conn.execute("BEGIN IMMEDIATE")
        started_tx = True

    try:
        expire_stale_reservations(conn, tenant_id=tenant_id)
        cur = conn.execute(
            """INSERT INTO inventory_reservations (
                tenant_id, order_id, resource_type, resource_key, status,
                expires_at, rollback_plan_json, created_at, updated_at
            ) VALUES (?, ?, ?, ?, 'active', ?, ?, ?, ?)""",
            (int(tenant_id), order_id, resource_type, clean_key, expires_at, rb_json, now, now),
        )
        res_id = int(cur.lastrowid)
        if started_tx:
            conn.commit()
        return {
            "id": res_id,
            "tenant_id": int(tenant_id),
            "order_id": order_id,
            "resource_type": resource_type,
            "resource_key": clean_key,
            "status": "active",
            "expires_at": expires_at,
        }
    except sqlite3.IntegrityError:
        if started_tx:
            conn.rollback()
        raise HTTPException(
            status_code=409,
            detail=f"Resource already reserved by another active order ({resource_type}: {clean_key}).",
        )
    except Exception:
        if started_tx:
            conn.rollback()
        raise


def reserve_order_resources_atomic(
    conn: sqlite3.Connection,
    tenant_id: int,
    order_id: int,
    product: dict[str, Any],
    pop_name: str = "",
    vlan_id: Optional[int] = None,
    ipv4_address: str = "",
    ipv6_address: str = "",
    switch_port: str = "",
    ttl_seconds: int = 1800,
    manage_transaction: bool = True,
) -> list[dict[str, Any]]:
    """Atomically reserve product stock + VLAN/IPv4/IPv6/port resources in one BEGIN IMMEDIATE transaction."""
    now_dt = utc_now()
    now = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    pop_key = (pop_name or product.get("pop_name") or "default").strip().lower()

    started_tx = False
    if manage_transaction and not conn.in_transaction:
        conn.execute("BEGIN IMMEDIATE")
        started_tx = True

    created: list[dict[str, Any]] = []
    try:
        expire_stale_reservations(conn, tenant_id=tenant_id)

        # Re-read live product inside BEGIN IMMEDIATE write lock
        prow = conn.execute(
            "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
            (int(product["id"]), int(tenant_id)),
        ).fetchone()
        if not prow or not int(prow["is_active"]):
            raise HTTPException(404, "Catalog product is no longer active.")
        if not int(prow["supported_technically"]):
            raise HTTPException(400, "Catalog product is marked as not technically supported.")

        stock_total = int(prow["stock_total"])
        if stock_total == 0:
            raise HTTPException(409, "Product is currently out of stock.")
        if stock_total > 0:
            upd = conn.execute(
                """UPDATE catalog_products
                   SET stock_reserved = stock_reserved + 1, updated_at = ?
                   WHERE id = ? AND tenant_id = ? AND stock_reserved < stock_total""",
                (now, int(prow["id"]), int(tenant_id)),
            )
            if upd.rowcount != 1:
                raise HTTPException(409, "Product stock exhausted by concurrent order.")
            stock_res = reserve_resource_atomic(
                conn,
                tenant_id=tenant_id,
                order_id=order_id,
                resource_type="product_stock",
                resource_key=f"product:{prow['id']}:order:{order_id}",
                ttl_seconds=ttl_seconds,
                rollback_plan={"action": "decrement_stock_reserved", "product_id": int(prow["id"])},
                manage_transaction=False,
            )
            created.append(stock_res)

        if vlan_id is not None and int(vlan_id) > 0:
            created.append(
                reserve_resource_atomic(
                    conn,
                    tenant_id=tenant_id,
                    order_id=order_id,
                    resource_type="vlan",
                    resource_key=f"{pop_key}:vlan:{int(vlan_id)}",
                    ttl_seconds=ttl_seconds,
                    rollback_plan={"action": "release_vlan", "pop_name": pop_key, "vlan_id": int(vlan_id)},
                    manage_transaction=False,
                )
            )
        if (ipv4_address or "").strip():
            created.append(
                reserve_resource_atomic(
                    conn,
                    tenant_id=tenant_id,
                    order_id=order_id,
                    resource_type="ipv4",
                    resource_key=ipv4_address.strip(),
                    ttl_seconds=ttl_seconds,
                    rollback_plan={"action": "release_ipv4", "ipv4": ipv4_address.strip()},
                    manage_transaction=False,
                )
            )
        if (ipv6_address or "").strip():
            created.append(
                reserve_resource_atomic(
                    conn,
                    tenant_id=tenant_id,
                    order_id=order_id,
                    resource_type="ipv6",
                    resource_key=ipv6_address.strip().lower(),
                    ttl_seconds=ttl_seconds,
                    rollback_plan={"action": "release_ipv6", "ipv6": ipv6_address.strip().lower()},
                    manage_transaction=False,
                )
            )
        if (switch_port or "").strip():
            created.append(
                reserve_resource_atomic(
                    conn,
                    tenant_id=tenant_id,
                    order_id=order_id,
                    resource_type="port",
                    resource_key=f"{pop_key}:{switch_port.strip()}",
                    ttl_seconds=ttl_seconds,
                    rollback_plan={"action": "release_port", "pop_name": pop_key, "switch_port": switch_port.strip()},
                    manage_transaction=False,
                )
            )

        if started_tx:
            conn.commit()
        return created
    except Exception:
        if started_tx:
            conn.rollback()
        raise


def commit_reservation(
    conn: sqlite3.Connection,
    tenant_id: int,
    reservation_id: Optional[int] = None,
    order_id: Optional[int] = None,
) -> int:
    """Commit active inventory reservations once payment/provisioning is confirmed."""
    now = utc_now_iso()
    if reservation_id is not None:
        cur = conn.execute(
            """UPDATE inventory_reservations
               SET status = 'committed', updated_at = ?
               WHERE id = ? AND tenant_id = ? AND status = 'active'""",
            (now, int(reservation_id), int(tenant_id)),
        )
        return cur.rowcount
    if order_id is not None:
        cur = conn.execute(
            """UPDATE inventory_reservations
               SET status = 'committed', updated_at = ?
               WHERE order_id = ? AND tenant_id = ? AND status = 'active'""",
            (now, int(order_id), int(tenant_id)),
        )
        return cur.rowcount
    return 0


def release_reservation(
    conn: sqlite3.Connection,
    tenant_id: int,
    reservation_id: Optional[int] = None,
    order_id: Optional[int] = None,
) -> int:
    """Release active/committed reservations and atomically restore product stock_reserved."""
    now = utc_now_iso()
    if reservation_id is not None:
        rows = conn.execute(
            """SELECT id, resource_type, rollback_plan_json
               FROM inventory_reservations
               WHERE id = ? AND tenant_id = ? AND status IN ('active', 'committed')""",
            (int(reservation_id), int(tenant_id)),
        ).fetchall()
    elif order_id is not None:
        rows = conn.execute(
            """SELECT id, resource_type, rollback_plan_json
               FROM inventory_reservations
               WHERE order_id = ? AND tenant_id = ? AND status IN ('active', 'committed')""",
            (int(order_id), int(tenant_id)),
        ).fetchall()
    else:
        return 0

    for row in rows:
        conn.execute(
            "UPDATE inventory_reservations SET status = 'released', updated_at = ? WHERE id = ?",
            (now, int(row["id"])),
        )
        if row["resource_type"] == "product_stock":
            plan = _json_loads_safe(row["rollback_plan_json"], {})
            pid = plan.get("product_id")
            if pid:
                conn.execute(
                    """UPDATE catalog_products
                       SET stock_reserved = MAX(0, stock_reserved - 1), updated_at = ?
                       WHERE id = ? AND tenant_id = ?""",
                    (now, int(pid), int(tenant_id)),
                )
    return len(rows)


# ---------------------------------------------------------------------------
# Invoice Creation Helper (Exact Integer Minor Units)
# ---------------------------------------------------------------------------

def create_invoice_for_order(
    conn: sqlite3.Connection,
    tenant: dict[str, Any],
    order: dict[str, Any],
    product_snapshot: dict[str, Any],
    buyer_snapshot: dict[str, Any],
    subscription_id: Optional[int] = None,
) -> dict[str, Any]:
    """Create an internal billing invoice + exact line items for a commerce order."""
    now_dt = utc_now()
    now = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    due_days = max(1, int(product_snapshot.get("due_days") or 14))
    due_at = (now_dt + datetime.timedelta(days=due_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
    billing_cycle = order.get("billing_cycle") or product_snapshot.get("billing_cycle") or "monthly"
    period_start = now_dt.strftime("%Y-%m-%d")
    period_end = _cycle_period_end(now_dt, billing_cycle).strftime("%Y-%m-%d")

    tax_rate_bps = int(product_snapshot.get("tax_rate_bps") or 0)
    setup_minor = int(order.get("setup_fee_minor") or 0)
    rec_minor = int(order.get("recurring_fee_minor") or 0)
    currency = (order.get("currency") or tenant.get("default_currency") or "EUR").upper()

    lines_spec: list[dict[str, Any]] = []
    prod_name = product_snapshot.get("name") or f"Product #{order['product_id']}"
    pop_label = f" ({order['pop_name']})" if order.get("pop_name") else ""

    if setup_minor > 0:
        setup_tax = compute_tax_minor(setup_minor, tax_rate_bps)
        lines_spec.append(
            {
                "description": f"One-Time Setup Fee — {prod_name}{pop_label}",
                "quantity": 1,
                "unit_minor": setup_minor,
                "line_total_minor": setup_minor,
                "tax_rate_bps": tax_rate_bps,
                "tax_minor": setup_tax,
                "line_type": "setup",
            }
        )

    if rec_minor > 0 or not lines_spec:
        rec_tax = compute_tax_minor(rec_minor, tax_rate_bps)
        cycle_label = billing_cycle.replace("_", " ").title()
        lines_spec.append(
            {
                "description": f"{prod_name}{pop_label} — {cycle_label} Service ({period_start} to {period_end})",
                "quantity": 1,
                "unit_minor": rec_minor,
                "line_total_minor": rec_minor,
                "tax_rate_bps": tax_rate_bps,
                "tax_minor": rec_tax,
                "line_type": "recurring",
            }
        )

    subtotal_minor = sum(int(ln["line_total_minor"]) for ln in lines_spec)
    tax_minor = sum(int(ln["tax_minor"]) for ln in lines_spec)
    total_minor = subtotal_minor + tax_minor

    inv_number = next_doc_number("INV", int(tenant["id"]))
    e_doc_status = "pending_authorized_integration" if int(tenant.get("e_invoice_enabled") or 0) else "not_required"
    inv_status = "paid" if total_minor == 0 else "open"

    cur = conn.execute(
        """INSERT INTO invoices (
            tenant_id, invoice_number, order_id, subscription_id, user_id, member_id, asn,
            seller_snapshot_json, buyer_snapshot_json, currency,
            subtotal_minor, tax_rate_bps, tax_minor, total_minor, paid_minor, overpaid_minor,
            service_period_start, service_period_end, issued_at, due_at, status,
            doc_classification, e_document_status, e_document_ref,
            deferred_until, deferred_by, deferral_reason, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, ?, 'internal_proforma', ?, '', '', '', '', ?, ?)""",
        (
            int(tenant["id"]),
            inv_number,
            int(order["id"]),
            subscription_id,
            int(order["user_id"]),
            order.get("member_id"),
            int(order.get("asn") or 0),
            json.dumps(_build_seller_snapshot(tenant), ensure_ascii=False),
            json.dumps(buyer_snapshot, ensure_ascii=False),
            currency,
            subtotal_minor,
            tax_rate_bps,
            tax_minor,
            total_minor,
            0,
            period_start,
            period_end,
            now,
            due_at,
            inv_status,
            e_doc_status,
            now,
            now,
        ),
    )
    invoice_id = int(cur.lastrowid)

    for ln in lines_spec:
        conn.execute(
            """INSERT INTO invoice_lines (
                invoice_id, description, quantity, unit_minor, line_total_minor,
                tax_rate_bps, tax_minor, line_type
            ) VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                invoice_id,
                ln["description"],
                int(ln["quantity"]),
                int(ln["unit_minor"]),
                int(ln["line_total_minor"]),
                int(ln["tax_rate_bps"]),
                int(ln["tax_minor"]),
                ln["line_type"],
            ),
        )

    inv_row = dict(conn.execute("SELECT * FROM invoices WHERE id = ?", (invoice_id,)).fetchone())
    inv_row["lines"] = [dict(r) for r in conn.execute("SELECT * FROM invoice_lines WHERE invoice_id = ?", (invoice_id,)).fetchall()]
    return inv_row


# ---------------------------------------------------------------------------
# PDF Generators: Distinct Internal Invoice PDF vs Payment Receipt PDF
# ---------------------------------------------------------------------------

def _get_pdf_fonts() -> tuple[str, str, str]:
    """Register Unicode DejaVu fonts via contracts_engine._register_oix_fonts() with safe fallback."""
    try:
        from contracts_engine import _register_oix_fonts

        has_dejavu, _ = _register_oix_fonts()
        if has_dejavu:
            return "OixSans", "OixSans-Bold", "OixSans-Oblique"
    except Exception:
        pass
    return "Helvetica", "Helvetica-Bold", "Helvetica-Oblique"


def _load_pdf_logo_flowable(s: dict[str, Any], max_w_mm: float = 44.0, max_h_mm: float = 12.0):
    """Load raster exchange logo from DATA_DIR/logos for ReportLab PDF headers with strict aspect ratio."""
    from pathlib import Path
    from reportlab.lib.units import mm
    from reportlab.platypus import Image as RLImage
    from database import DATA_DIR

    for key in ("logo_dark_url", "logo_light_url"):
        raw = str(s.get(key) or "").strip()
        if not raw:
            continue
        clean = raw.split("?", 1)[0]
        if not clean.lower().endswith((".png", ".jpg", ".jpeg")):
            continue
        fname = Path(clean).name
        for cand in (DATA_DIR / "logos" / fname, Path("/app/frontend/dist/brand") / fname):
            if cand.exists() and cand.is_file():
                try:
                    from PIL import Image as PILImage
                    with PILImage.open(cand) as im:
                        iw, ih = im.size
                    if iw > 0 and ih > 0:
                        scale = min((max_w_mm * mm) / iw, (max_h_mm * mm) / ih)
                        return RLImage(str(cand), width=iw * scale, height=ih * scale)
                except Exception:
                    continue
    return None


def generate_internal_invoice_pdf(
    invoice: dict[str, Any],
    lines: list[dict[str, Any]],
    tenant: dict[str, Any],
    s: dict[str, Any],
) -> bytes:
    """Generate executive, zero-overflow Internal Billing Invoice / Proforma PDF (NEVER falsely labeled official e-Fatura)."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font_reg, font_bold, font_ital = _get_pdf_fonts()
    buf = io.BytesIO()

    seller = _json_loads_safe(invoice.get("seller_snapshot_json"), {}) or _build_seller_snapshot(tenant)
    buyer = _json_loads_safe(invoice.get("buyer_snapshot_json"), {})
    currency = (invoice.get("currency") or tenant.get("default_currency") or "EUR").upper()
    inv_num = str(invoice.get("invoice_number") or f"INV-{invoice.get('id', 0)}")
    inv_status = str(invoice.get("status") or "open").upper()
    e_doc_status = str(invoice.get("e_document_status") or "not_required")
    e_doc_ref = str(invoice.get("e_document_ref") or "").strip()
    ixp_short = str(s.get("ixp_shortname") or "OpenIX").strip()
    ixp_name = str(s.get("ixp_name") or ixp_short).strip()
    asn_num = int(invoice.get("asn") or buyer.get("asn") or 0)

    navy = colors.HexColor("#0b1322")
    dark = colors.HexColor("#0f172a")
    slate_700 = colors.HexColor("#334155")
    muted = colors.HexColor("#64748b")
    accent = colors.HexColor("#047857")
    accent_soft = colors.HexColor("#ecfdf5")
    warn_bg = colors.HexColor("#fffbeb")
    warn_border = colors.HexColor("#f59e0b")
    warn_text = colors.HexColor("#92400e")
    border_col = colors.HexColor("#cbd5e1")
    grid_light = colors.HexColor("#e2e8f0")
    bg_tint = colors.HexColor("#f8fafc")

    status_palette = {
        "PAID": ("#059669", "#ffffff"),
        "OPEN": ("#d97706", "#ffffff"),
        "UNPAID": ("#d97706", "#ffffff"),
        "OVERDUE": ("#dc2626", "#ffffff"),
        "VOID": ("#64748b", "#ffffff"),
        "CANCELLED": ("#64748b", "#ffffff"),
        "REFUNDED": ("#2563eb", "#ffffff"),
    }
    st_bg_hex, st_fg_hex = status_palette.get(inv_status, ("#047857", "#ffffff"))

    def _on_page(canvas, doc):
        canvas.saveState()
        w, _ = A4
        canvas.setStrokeColor(grid_light)
        canvas.setLineWidth(0.6)
        canvas.line(16 * mm, 14 * mm, w - 16 * mm, 14 * mm)
        canvas.setFont(font_reg, 7.5)
        canvas.setFillColor(muted)
        footer_left = f"{seller.get('legal_name') or ixp_name}  ·  Internal Billing Document"
        canvas.drawString(16 * mm, 9.5 * mm, footer_left[:95])
        canvas.drawRightString(w - 16 * mm, 9.5 * mm, f"{inv_num}  |  Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=19 * mm,
        title=f"Internal Billing Invoice {inv_num}",
    )

    st_brand = ParagraphStyle("InvBrand", fontName=font_bold, fontSize=15, leading=18, textColor=colors.white)
    st_brand_sub = ParagraphStyle("InvBrandSub", fontName=font_reg, fontSize=8, leading=10.5, textColor=colors.HexColor("#cbd5e1"))
    st_hdr_r = ParagraphStyle("InvHdrR", fontName=font_bold, fontSize=11.5, leading=14.5, textColor=colors.white, alignment=2)
    st_hdr_r_sub = ParagraphStyle("InvHdrRSub", fontName=font_reg, fontSize=8, leading=11, textColor=colors.HexColor("#cbd5e1"), alignment=2)
    st_banner = ParagraphStyle("InvBanner", fontName=font_bold, fontSize=7.8, leading=10.5, textColor=warn_text)
    st_sec = ParagraphStyle("InvSec", fontName=font_bold, fontSize=7.5, leading=10, textColor=accent)
    st_company = ParagraphStyle("InvCompany", fontName=font_bold, fontSize=9.2, leading=12, textColor=dark)
    st_body = ParagraphStyle("InvBody", fontName=font_reg, fontSize=8.2, leading=11.2, textColor=slate_700)
    st_th = ParagraphStyle("InvTH", fontName=font_bold, fontSize=8, leading=10.5, textColor=colors.white)
    st_th_r = ParagraphStyle("InvTHR", fontName=font_bold, fontSize=8, leading=10.5, textColor=colors.white, alignment=2)
    st_cell = ParagraphStyle("InvCell", fontName=font_reg, fontSize=8.2, leading=11, textColor=dark)
    st_right = ParagraphStyle("InvRight", fontName=font_reg, fontSize=8.2, leading=11, textColor=dark, alignment=2)
    st_right_b = ParagraphStyle("InvRightB", fontName=font_bold, fontSize=8.8, leading=11.5, textColor=dark, alignment=2)
    st_total_b = ParagraphStyle("InvTotalB", fontName=font_bold, fontSize=10, leading=13, textColor=accent, alignment=2)
    st_small = ParagraphStyle("InvSmall", fontName=font_ital, fontSize=7.4, leading=10, textColor=muted)

    story: list[Any] = []

    logo_img = _load_pdf_logo_flowable(s, max_w_mm=44.0, max_h_mm=11.5)
    left_cell: list[Any] = []
    if logo_img is not None:
        left_cell.append(logo_img)
        left_cell.append(Spacer(1, 1.5 * mm))
        left_cell.append(Paragraph(_html.escape(ixp_name), st_brand_sub))
    else:
        left_cell.append(Paragraph(_html.escape(ixp_short), st_brand))
        if ixp_name.lower() != ixp_short.lower():
            left_cell.append(Paragraph(_html.escape(ixp_name), st_brand_sub))

    right_cell: list[Any] = [
        Paragraph("INTERNAL BILLING INVOICE", st_hdr_r),
        Paragraph(
            f"{_html.escape(inv_num)} &nbsp;|&nbsp; "
            f"<font backColor='{st_bg_hex}' color='{st_fg_hex}'><b>&nbsp;{inv_status}&nbsp;</b></font>",
            st_hdr_r_sub,
        ),
    ]
    hero_tbl = Table([[left_cell, right_cell]], colWidths=[98 * mm, 80 * mm])
    hero_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("LINEBELOW", (0, 0), (-1, -1), 2.5, accent),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ]
        )
    )
    story.append(hero_tbl)
    story.append(Spacer(1, 3.5 * mm))

    if e_doc_status != "issued":
        banner_text = (
            "INTERNAL BILLING INVOICE / PROFORMA — NOT AN OFFICIAL STATUTORY e-FATURA / e-AR\u015e\u0130V DOCUMENT. "
            "Issued directly by the exchange merchant tenant for settlement tracking only."
        )
    else:
        banner_text = (
            f"INTERNAL BILLING SUMMARY — Linked Authorized Statutory e-Document Ref: {_html.escape(e_doc_ref or 'Recorded')}. "
            "Official tax invoice is stored in the operator's authorized statutory e-Document system."
        )
    banner_tbl = Table([[Paragraph(banner_text, st_banner)]], colWidths=[178 * mm])
    banner_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), warn_bg),
                ("BOX", (0, 0), (-1, -1), 0.6, warn_border),
                ("TOPPADDING", (0, 0), (-1, -1), 5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(banner_tbl)
    story.append(Spacer(1, 4.5 * mm))

    issued_str = str(invoice.get("issued_at") or "")[:10] or "—"
    due_str = str(invoice.get("due_at") or "")[:10] or "—"
    p_start = str(invoice.get("service_period_start") or "")[:10]
    p_end = str(invoice.get("service_period_end") or "")[:10]
    period_str = f"{p_start} → {p_end}" if (p_start and p_end) else (p_start or p_end or "One-time")
    meta_tbl = Table(
        [
            [
                Paragraph("INVOICE NUMBER", st_sec),
                Paragraph("ISSUED DATE", st_sec),
                Paragraph("DUE DATE", st_sec),
                Paragraph("SERVICE PERIOD", st_sec),
            ],
            [
                Paragraph(f"<b>{_html.escape(inv_num)}</b>", st_cell),
                Paragraph(_html.escape(issued_str), st_cell),
                Paragraph(_html.escape(due_str), st_cell),
                Paragraph(_html.escape(period_str), st_cell),
            ],
        ],
        colWidths=[54 * mm, 32 * mm, 32 * mm, 60 * mm],
    )
    meta_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), bg_tint),
                ("BOX", (0, 0), (-1, -1), 0.5, grid_light),
                ("LINEBELOW", (0, 0), (-1, 0), 0.4, grid_light),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, 0), 5),
                ("BOTTOMPADDING", (0, 0), (-1, 0), 2),
                ("TOPPADDING", (0, 1), (-1, 1), 3),
                ("BOTTOMPADDING", (0, 1), (-1, 1), 6),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(meta_tbl)
    story.append(Spacer(1, 4.5 * mm))

    seller_name = str(seller.get("legal_name") or ixp_name).strip()
    seller_tax = str(seller.get("tax_id") or "").strip()
    seller_addr = str(seller.get("address") or "").strip()
    seller_mail = str(seller.get("billing_email") or s.get("noc_email") or "").strip()
    seller_lines = [Paragraph("MERCHANT / SELLER (DIRECT COLLECTOR)", st_sec), Paragraph(_html.escape(seller_name), st_company)]
    if seller_tax:
        seller_lines.append(Paragraph(f"<b>Tax / Reg ID:</b> {_html.escape(seller_tax)}", st_body))
    if seller_addr:
        seller_lines.append(Paragraph(f"<b>Address:</b> {_html.escape(seller_addr)}", st_body))
    if seller_mail:
        seller_lines.append(Paragraph(f"<b>Billing Email:</b> {_html.escape(seller_mail)}", st_body))

    buyer_name = str(buyer.get("legal_name") or (f"AS{asn_num} Participant" if asn_num else "Participant")).strip()
    buyer_tax = str(buyer.get("tax_id") or "").strip()
    buyer_addr = str(buyer.get("address") or "").strip()
    buyer_mail = str(buyer.get("email") or "").strip()
    buyer_lines = [Paragraph("PARTICIPANT / BUYER", st_sec), Paragraph(_html.escape(buyer_name), st_company)]
    if asn_num:
        buyer_lines.append(Paragraph(f"<b>ASN:</b> AS{asn_num}", st_body))
    if buyer_tax:
        buyer_lines.append(Paragraph(f"<b>Tax / Reg ID:</b> {_html.escape(buyer_tax)}", st_body))
    if buyer_addr and buyer_addr.lower() != "on file":
        buyer_lines.append(Paragraph(f"<b>Address:</b> {_html.escape(buyer_addr)}", st_body))
    if buyer_mail:
        buyer_lines.append(Paragraph(f"<b>Email:</b> {_html.escape(buyer_mail)}", st_body))

    party_tbl = Table([[seller_lines, buyer_lines]], colWidths=[89 * mm, 89 * mm])
    party_tbl.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("BACKGROUND", (0, 0), (-1, -1), colors.white),
                ("BOX", (0, 0), (-1, -1), 0.6, border_col),
                ("LINEBEFORE", (1, 0), (1, 0), 0.5, grid_light),
                ("TOPPADDING", (0, 0), (-1, -1), 7),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(party_tbl)
    story.append(Spacer(1, 5.5 * mm))

    subtotal_minor = int(invoice.get("subtotal_minor") or 0)
    tax_minor = int(invoice.get("tax_minor") or 0)
    total_minor = int(invoice.get("total_minor") or 0)
    paid_minor = int(invoice.get("paid_minor") or 0)
    balance_minor = max(0, total_minor - paid_minor)

    effective_lines = list(lines) if lines else []
    if not effective_lines:
        fallback_desc = f"{ixp_short} Interconnection Service"
        if asn_num:
            fallback_desc += f" — AS{asn_num}"
        if p_start and p_end:
            fallback_desc += f" ({p_start} to {p_end})"
        if e_doc_ref:
            fallback_desc += f" · Ref: {e_doc_ref}"
        effective_lines = [
            {
                "description": fallback_desc,
                "quantity": 1,
                "unit_minor": subtotal_minor,
                "line_total_minor": subtotal_minor,
                "tax_minor": tax_minor,
                "tax_rate_bps": int(invoice.get("tax_rate_bps") or 0),
            }
        ]

    tbl_data: list[list[Any]] = [
        [
            Paragraph("Description", st_th),
            Paragraph("Qty", st_th_r),
            Paragraph("Unit Price", st_th_r),
            Paragraph("Tax", st_th_r),
            Paragraph("Line Total", st_th_r),
        ]
    ]
    for ln in effective_lines:
        line_net = int(ln.get("line_total_minor") or 0)
        line_tax = int(ln.get("tax_minor") or 0)
        tax_pct = format_tax_rate_bps(int(ln.get("tax_rate_bps") or 0))
        tbl_data.append(
            [
                Paragraph(_html.escape(str(ln.get("description") or "Interconnection Service")), st_cell),
                Paragraph(str(int(ln.get("quantity") or 1)), st_right),
                Paragraph(format_minor_currency(int(ln.get("unit_minor") or 0), currency), st_right),
                Paragraph(f"{format_minor_currency(line_tax, currency)}<br/><font size='6.8' color='#64748b'>({tax_pct})</font>", st_right),
                Paragraph(f"<b>{format_minor_currency(line_net + line_tax, currency)}</b>", st_right),
            ]
        )

    items_tbl = Table(tbl_data, colWidths=[78 * mm, 14 * mm, 28 * mm, 28 * mm, 30 * mm], repeatRows=1)
    row_styles = [
        ("BACKGROUND", (0, 0), (-1, 0), dark),
        ("BOX", (0, 0), (-1, -1), 0.6, border_col),
        ("LINEBELOW", (0, 0), (-1, -1), 0.4, grid_light),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, 0), 6.5),
        ("BOTTOMPADDING", (0, 0), (-1, 0), 6.5),
        ("TOPPADDING", (0, 1), (-1, -1), 6),
        ("BOTTOMPADDING", (0, 1), (-1, -1), 6),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]
    for idx in range(1, len(tbl_data)):
        if idx % 2 == 0:
            row_styles.append(("BACKGROUND", (0, idx), (-1, idx), bg_tint))
    items_tbl.setStyle(TableStyle(row_styles))
    story.append(items_tbl)
    story.append(Spacer(1, 5.5 * mm))

    left_note_box: list[Any] = [
        Paragraph("SETTLEMENT &amp; BILLING NOTES", st_sec),
        Paragraph(
            f"<b>Status:</b> {inv_status}<br/>"
            f"<b>Currency:</b> {_html.escape(currency)}"
            + (f"<br/><b>e-Document Ref:</b> {_html.escape(e_doc_ref)}" if e_doc_ref else ""),
            st_body,
        ),
    ]
    totals_inner = Table(
        [
            [Paragraph("Subtotal (Net)", st_body), Paragraph(format_minor_currency(subtotal_minor, currency), st_right)],
            [
                Paragraph(f"Tax ({format_tax_rate_bps(int(invoice.get('tax_rate_bps') or 0))})", st_body),
                Paragraph(format_minor_currency(tax_minor, currency), st_right),
            ],
            [Paragraph("<b>Invoice Total</b>", st_cell), Paragraph(f"<b>{format_minor_currency(total_minor, currency)}</b>", st_total_b)],
            [Paragraph("Amount Paid", st_body), Paragraph(format_minor_currency(paid_minor, currency), st_right)],
            [Paragraph("<b>Balance Due</b>", st_cell), Paragraph(f"<b>{format_minor_currency(balance_minor, currency)}</b>", st_right_b)],
        ],
        colWidths=[42 * mm, 38 * mm],
    )
    totals_inner.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), bg_tint),
                ("BACKGROUND", (0, 2), (-1, 2), accent_soft),
                ("BOX", (0, 0), (-1, -1), 0.6, border_col),
                ("LINEABOVE", (0, 2), (-1, 2), 0.8, accent),
                ("LINEABOVE", (0, 4), (-1, 4), 0.8, dark),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 4.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    summary_outer = Table([[left_note_box, totals_inner]], colWidths=[98 * mm, 80 * mm])
    summary_outer.setStyle(
        TableStyle(
            [
                ("VALIGN", (0, 0), (-1, -1), "TOP"),
                ("LEFTPADDING", (0, 0), (-1, -1), 0),
                ("RIGHTPADDING", (0, 0), (-1, -1), 0),
                ("TOPPADDING", (0, 0), (-1, -1), 0),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 0),
            ]
        )
    )
    story.append(summary_outer)
    story.append(Spacer(1, 7 * mm))

    story.append(
        Paragraph(
            "Payment &amp; Treasury Notice: Funds are collected directly by the Merchant Tenant listed above. "
            "OpenIX is self-hosted exchange operations software and does not act as a payment intermediary or escrow holder. "
            "All amounts are computed in exact integer minor units.",
            st_small,
        )
    )

    doc.build(story, onFirstPage=_on_page, onLaterPages=_on_page)
    return buf.getvalue()


def generate_payment_receipt_pdf(
    payment: dict[str, Any],
    invoice: dict[str, Any],
    tenant: dict[str, Any],
    s: dict[str, Any],
) -> bytes:
    """Generate executive logo-branded Payment Receipt PDF with provider reference, verified status & exact minor-unit amount."""
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4
    from reportlab.lib.styles import ParagraphStyle
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    font_reg, font_bold, font_ital = _get_pdf_fonts()
    buf = io.BytesIO()

    seller = _json_loads_safe(invoice.get("seller_snapshot_json"), {}) or _build_seller_snapshot(tenant)
    buyer = _json_loads_safe(invoice.get("buyer_snapshot_json"), {})
    currency = (payment.get("currency") or invoice.get("currency") or "EUR").upper()
    receipt_ref = f"RCPT-T{int(tenant['id'])}-P{int(payment['id'])}"
    inv_num = str(invoice.get("invoice_number") or f"INV-{invoice.get('id', 0)}")
    ixp_short = str(s.get("ixp_shortname") or "OpenIX").strip()
    ixp_name = str(s.get("ixp_name") or ixp_short).strip()

    navy = colors.HexColor("#0b1322")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#64748b")
    emerald = colors.HexColor("#059669")
    emerald_bg = colors.HexColor("#ecfdf5")
    border_col = colors.HexColor("#cbd5e1")
    grid_light = colors.HexColor("#e2e8f0")
    bg_tint = colors.HexColor("#f8fafc")

    def _on_page(canvas, doc):
        canvas.saveState()
        w, _ = A4
        canvas.setStrokeColor(grid_light)
        canvas.setLineWidth(0.6)
        canvas.line(16 * mm, 14 * mm, w - 16 * mm, 14 * mm)
        canvas.setFont(font_reg, 7.5)
        canvas.setFillColor(muted)
        canvas.drawString(16 * mm, 9.5 * mm, f"{seller.get('legal_name') or ixp_name}  ·  Payment Receipt"[:95])
        canvas.drawRightString(w - 16 * mm, 9.5 * mm, f"{receipt_ref}  |  Page {doc.page}")
        canvas.restoreState()

    doc = SimpleDocTemplate(
        buf,
        pagesize=A4,
        leftMargin=16 * mm,
        rightMargin=16 * mm,
        topMargin=14 * mm,
        bottomMargin=19 * mm,
        title=f"Payment Receipt {receipt_ref}",
    )

    st_brand = ParagraphStyle("RcptBrand", fontName=font_bold, fontSize=15, leading=18, textColor=colors.white)
    st_brand_sub = ParagraphStyle("RcptBrandSub", fontName=font_reg, fontSize=8, leading=10.5, textColor=colors.HexColor("#cbd5e1"))
    st_hdr_r = ParagraphStyle("RcptHdrR", fontName=font_bold, fontSize=12, leading=15, textColor=colors.white, alignment=2)
    st_hdr_r_sub = ParagraphStyle("RcptHdrRSub", fontName=font_reg, fontSize=8, leading=11, textColor=colors.HexColor("#cbd5e1"), alignment=2)
    st_badge = ParagraphStyle("RcptBadge", fontName=font_bold, fontSize=8.2, leading=11, textColor=emerald)
    st_k = ParagraphStyle("RcptK", fontName=font_bold, fontSize=8.2, leading=11, textColor=muted)
    st_v = ParagraphStyle("RcptV", fontName=font_reg, fontSize=8.4, leading=11.2, textColor=dark)
    st_amt = ParagraphStyle("RcptAmt", fontName=font_bold, fontSize=11, leading=14, textColor=emerald)
    st_small = ParagraphStyle("RcptSmall", fontName=font_ital, fontSize=7.4, leading=10, textColor=muted)

    story: list[Any] = []
    env_label = str(payment.get("environment") or "sandbox").upper()
    status_label = str(payment.get("payment_status") or "initiated").upper()

    logo_img = _load_pdf_logo_flowable(s, max_w_mm=44.0, max_h_mm=11.5)
    left_cell: list[Any] = []
    if logo_img is not None:
        left_cell.append(logo_img)
        left_cell.append(Spacer(1, 1.5 * mm))
        left_cell.append(Paragraph(_html.escape(ixp_name), st_brand_sub))
    else:
        left_cell.append(Paragraph(_html.escape(ixp_short), st_brand))
        if ixp_name.lower() != ixp_short.lower():
            left_cell.append(Paragraph(_html.escape(ixp_name), st_brand_sub))

    right_cell = [
        Paragraph("PAYMENT RECEIPT", st_hdr_r),
        Paragraph(
            f"{_html.escape(receipt_ref)} &nbsp;|&nbsp; "
            f"<font backColor='#059669' color='#ffffff'><b>&nbsp;{_html.escape(status_label)}&nbsp;</b></font>",
            st_hdr_r_sub,
        ),
    ]
    hero_tbl = Table([[left_cell, right_cell]], colWidths=[98 * mm, 80 * mm])
    hero_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), navy),
                ("LINEBELOW", (0, 0), (-1, -1), 2.5, emerald),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 10),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 10),
                ("LEFTPADDING", (0, 0), (-1, -1), 12),
                ("RIGHTPADDING", (0, 0), (-1, -1), 12),
            ]
        )
    )
    story.append(hero_tbl)
    story.append(Spacer(1, 3.5 * mm))

    badge_tbl = Table(
        [
            [
                Paragraph(
                    f"OFFICIAL PAYMENT RECEIPT ({_html.escape(env_label)}) — STATUS: {_html.escape(status_label)} "
                    "| Distinct from Statutory Tax Invoice / Proforma",
                    st_badge,
                )
            ]
        ],
        colWidths=[178 * mm],
    )
    badge_tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (-1, -1), emerald_bg),
                ("BOX", (0, 0), (-1, -1), 0.7, emerald),
                ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 8),
                ("RIGHTPADDING", (0, 0), (-1, -1), 8),
            ]
        )
    )
    story.append(badge_tbl)
    story.append(Spacer(1, 5 * mm))

    amount_minor = int(payment.get("amount_minor") or 0)
    refund_minor = int(payment.get("refund_minor") or 0)
    verified_txt = (
        f"Webhook Verified: {'YES' if int(payment.get('webhook_verified') or 0) else 'NO'}  |  "
        f"Provider API Verified: {'YES' if int(payment.get('provider_status_verified') or 0) else 'NO'}"
    )
    seller_tax = str(seller.get("tax_id") or "").strip()
    seller_disp = str(seller.get("legal_name") or ixp_name) + (f" (Tax ID: {seller_tax})" if seller_tax else "")

    rows = [
        ("Receipt Reference", receipt_ref, False),
        ("Linked Invoice Number", inv_num, False),
        ("Merchant / Direct Beneficiary", seller_disp, False),
        ("Payer / Participant", f"{buyer.get('legal_name') or 'Participant'} (AS{int(invoice.get('asn') or buyer.get('asn') or 0)})", False),
        ("Payment Provider", str(payment.get("provider_id") or "manual").upper(), False),
        ("Environment", env_label, False),
        ("Provider Payment Reference", str(payment.get("provider_payment_id") or "—"), False),
        ("Provider Session ID", str(payment.get("provider_session_id") or "—"), False),
        ("Idempotency Key", str(payment.get("idempotency_key") or "—"), False),
        ("Amount Received", format_minor_currency(amount_minor, currency), True),
        ("Refunded Amount", format_minor_currency(refund_minor, currency), False),
        ("Verification Status", verified_txt, False),
        ("Recorded Timestamp (UTC)", str(payment.get("updated_at") or payment.get("created_at") or ""), False),
    ]

    data = [
        [Paragraph(_html.escape(k), st_k), Paragraph(_html.escape(v), st_amt if is_amt else st_v)]
        for k, v, is_amt in rows
    ]
    tbl = Table(data, colWidths=[58 * mm, 120 * mm])
    tbl.setStyle(
        TableStyle(
            [
                ("BACKGROUND", (0, 0), (0, -1), bg_tint),
                ("BOX", (0, 0), (-1, -1), 0.6, border_col),
                ("INNERGRID", (0, 0), (-1, -1), 0.4, grid_light),
                ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
                ("TOPPADDING", (0, 0), (-1, -1), 5.5),
                ("BOTTOMPADDING", (0, 0), (-1, -1), 5.5),
                ("LEFTPADDING", (0, 0), (-1, -1), 7),
                ("RIGHTPADDING", (0, 0), (-1, -1), 7),
            ]
        )
    )
    story.append(tbl)
    story.append(Spacer(1, 7 * mm))

    story.append(
        Paragraph(
            "This Payment Receipt confirms settlement recording into the Merchant Tenant's own payment account. "
            "This receipt is NOT a statutory e-Fatura / e-Ar\u015fiv tax invoice. For tax compliance, refer to the "
            "authorized statutory document issued by the exchange operator.",
            st_small,
        )
    )

    doc.build(story, onFirstPage=_on_page, onLaterPages=_on_page)
    return buf.getvalue()


# ---------------------------------------------------------------------------
# Pydantic Request Models
# ---------------------------------------------------------------------------

class CommerceToggleIn(BaseModel):
    commerce_enabled: Optional[bool] = None
    dunning_auto_enabled: Optional[bool] = None


class MerchantTenantIn(BaseModel):
    slug: str = Field(..., min_length=2, max_length=64, pattern="^[a-z0-9][a-z0-9_-]*$")
    legal_name: str = Field(..., min_length=2, max_length=200)
    tax_id: str = ""
    country_code: str = Field(default="EU", min_length=2, max_length=8)
    default_currency: str = Field(default="EUR", min_length=3, max_length=8)
    timezone: str = "UTC"
    billing_email: str = ""
    address: str = ""
    is_default: bool = False
    e_invoice_enabled: bool = False
    e_invoice_provider: str = ""
    trial_post_policy: str = Field(default="suspend", pattern="^(suspend|notify_only|cancel)$")
    suspend_days_after_due: int = Field(default=7, ge=1, le=365)
    cancel_days_after_due: int = Field(default=30, ge=2, le=730)
    pre_notice_days: list[int] = Field(default_factory=lambda: [7, 3, 1])


class MerchantTenantUpdateIn(BaseModel):
    legal_name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    tax_id: Optional[str] = None
    country_code: Optional[str] = Field(default=None, min_length=2, max_length=8)
    default_currency: Optional[str] = Field(default=None, min_length=3, max_length=8)
    timezone: Optional[str] = None
    billing_email: Optional[str] = None
    address: Optional[str] = None
    is_default: Optional[bool] = None
    e_invoice_enabled: Optional[bool] = None
    e_invoice_provider: Optional[str] = None
    trial_post_policy: Optional[str] = Field(default=None, pattern="^(suspend|notify_only|cancel)$")
    suspend_days_after_due: Optional[int] = Field(default=None, ge=1, le=365)
    cancel_days_after_due: Optional[int] = Field(default=None, ge=2, le=730)
    pre_notice_days: Optional[list[int]] = None


class CatalogProductIn(BaseModel):
    tenant_id: Optional[int] = Field(default=None, ge=1)
    sku: str = Field(..., min_length=2, max_length=80)
    name: str = Field(..., min_length=2, max_length=200)
    description: str = ""
    product_type: str = Field(default="ix_port", pattern="^(ix_port|ix_vlan|capacity_upgrade|ip_transit)$")
    pop_id: Optional[int] = None
    pop_name: str = ""
    access_type: str = Field(default="physical_port", pattern="^(physical_port|existing_access_vlan|lag_upgrade|transit_hand_off)$")
    physical_port_speed_mbps: int = Field(default=0, ge=0)
    service_rate_limit_mbps: int = Field(default=0, ge=0)
    speed_display_note: str = ""
    commitment_months: int = Field(default=0, ge=0, le=120)
    pricing_model: str = Field(default="fixed", pattern="^(fixed|quote|free|trial)$")
    setup_fee_minor: int = Field(default=0, ge=0)
    recurring_fee_minor: int = Field(default=0, ge=0)
    currency: str = Field(default="EUR", min_length=3, max_length=8)
    tax_rate_bps: int = Field(default=0, ge=0, le=10000)
    billing_cycle: str = Field(default="monthly", pattern="^(monthly|quarterly|annual|one_time)$")
    due_days: int = Field(default=14, ge=1, le=180)
    trial_days: int = Field(default=30, ge=1, le=365)
    trial_requires_card: bool = False
    trial_post_policy: str = Field(default="suspend", pattern="^(suspend|notify_only|cancel)$")
    requires_contract: bool = True
    requires_existing_access: bool = False
    stock_total: int = Field(default=-1, ge=-1)
    supported_technically: bool = True
    is_active: bool = True
    meta: dict[str, Any] = Field(default_factory=dict)


class CatalogProductUpdateIn(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=200)
    description: Optional[str] = None
    product_type: Optional[str] = Field(default=None, pattern="^(ix_port|ix_vlan|capacity_upgrade|ip_transit)$")
    pop_id: Optional[int] = None
    pop_name: Optional[str] = None
    access_type: Optional[str] = Field(default=None, pattern="^(physical_port|existing_access_vlan|lag_upgrade|transit_hand_off)$")
    physical_port_speed_mbps: Optional[int] = Field(default=None, ge=0)
    service_rate_limit_mbps: Optional[int] = Field(default=None, ge=0)
    speed_display_note: Optional[str] = None
    commitment_months: Optional[int] = Field(default=None, ge=0, le=120)
    pricing_model: Optional[str] = Field(default=None, pattern="^(fixed|quote|free|trial)$")
    setup_fee_minor: Optional[int] = Field(default=None, ge=0)
    recurring_fee_minor: Optional[int] = Field(default=None, ge=0)
    currency: Optional[str] = Field(default=None, min_length=3, max_length=8)
    tax_rate_bps: Optional[int] = Field(default=None, ge=0, le=10000)
    billing_cycle: Optional[str] = Field(default=None, pattern="^(monthly|quarterly|annual|one_time)$")
    due_days: Optional[int] = Field(default=None, ge=1, le=180)
    trial_days: Optional[int] = Field(default=None, ge=1, le=365)
    trial_requires_card: Optional[bool] = None
    trial_post_policy: Optional[str] = Field(default=None, pattern="^(suspend|notify_only|cancel)$")
    requires_contract: Optional[bool] = None
    requires_existing_access: Optional[bool] = None
    stock_total: Optional[int] = Field(default=None, ge=-1)
    supported_technically: Optional[bool] = None
    is_active: Optional[bool] = None
    meta: Optional[dict[str, Any]] = None


class QuoteRequestIn(BaseModel):
    tenant_id: Optional[int] = Field(default=None, ge=1)
    product_id: int = Field(..., ge=1)
    asn: Optional[int] = Field(default=None, ge=1)
    commitment_months: Optional[int] = Field(default=None, ge=0, le=120)
    notes: str = ""


class QuoteAdminUpdateIn(BaseModel):
    setup_fee_minor: Optional[int] = Field(default=None, ge=0)
    recurring_fee_minor: Optional[int] = Field(default=None, ge=0)
    tax_rate_bps: Optional[int] = Field(default=None, ge=0, le=10000)
    currency: Optional[str] = Field(default=None, min_length=3, max_length=8)
    billing_cycle: Optional[str] = Field(default=None, pattern="^(monthly|quarterly|annual|one_time)$")
    commitment_months: Optional[int] = Field(default=None, ge=0, le=120)
    valid_until: Optional[str] = None
    status: Optional[str] = Field(default=None, pattern="^(draft|sent|rejected|expired)$")
    notes: Optional[str] = None


class QuoteAcceptIn(BaseModel):
    pop_name: str = ""
    vlan_id: Optional[int] = Field(default=None, ge=1, le=4094)
    ipv4_address: str = ""
    ipv6_address: str = ""
    switch_port: str = ""


class OrderCreateIn(BaseModel):
    tenant_id: Optional[int] = Field(default=None, ge=1)
    product_id: int = Field(..., ge=1)
    asn: Optional[int] = Field(default=None, ge=1)
    pop_name: str = ""
    vlan_id: Optional[int] = Field(default=None, ge=1, le=4094)
    ipv4_address: str = ""
    ipv6_address: str = ""
    switch_port: str = ""
    trial_auto_upgrade_consent: bool = False


class EDocumentUpdateIn(BaseModel):
    e_document_status: str = Field(..., pattern="^(not_required|pending_authorized_integration|issued|failed)$")
    e_document_ref: str = ""


# ---------------------------------------------------------------------------
# Serialization Helpers
# ---------------------------------------------------------------------------

def _serialize_tenant(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["is_default"] = bool(out.get("is_default"))
    out["e_invoice_enabled"] = bool(out.get("e_invoice_enabled"))
    out["pre_notice_days"] = _json_loads_safe(out.get("pre_notice_days_json"), [7, 3, 1])
    return out


def _serialize_product(row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    stock_total = int(out.get("stock_total", -1))
    stock_reserved = int(out.get("stock_reserved", 0))
    available_stock = None if stock_total < 0 else max(0, stock_total - stock_reserved)
    supported = bool(out.get("supported_technically", 1))
    active = bool(out.get("is_active", 1))

    reason = ""
    if not active:
        reason = "Product is inactive"
    elif not supported:
        reason = "Not technically supported at this PoP"
    elif stock_total >= 0 and (available_stock or 0) <= 0:
        reason = "Out of stock"

    out["available_stock"] = available_stock
    out["purchasable"] = bool(active and supported and (stock_total < 0 or (available_stock or 0) > 0))
    out["availability_reason"] = reason
    out["trial_requires_card"] = bool(out.get("trial_requires_card"))
    out["requires_contract"] = bool(out.get("requires_contract"))
    out["requires_existing_access"] = bool(out.get("requires_existing_access"))
    out["supported_technically"] = supported
    out["is_active"] = active
    out["meta"] = _json_loads_safe(out.get("meta_json"), {})
    out["setup_fee_formatted"] = format_minor_currency(int(out.get("setup_fee_minor") or 0), out.get("currency", "EUR"))
    out["recurring_fee_formatted"] = format_minor_currency(int(out.get("recurring_fee_minor") or 0), out.get("currency", "EUR"))
    out["tax_rate_display"] = format_tax_rate_bps(int(out.get("tax_rate_bps") or 0))
    return out


def _serialize_invoice(conn: sqlite3.Connection, row: dict[str, Any]) -> dict[str, Any]:
    out = dict(row)
    out["seller_snapshot"] = _json_loads_safe(out.get("seller_snapshot_json"), {})
    out["buyer_snapshot"] = _json_loads_safe(out.get("buyer_snapshot_json"), {})
    out["lines"] = [
        dict(r)
        for r in conn.execute("SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id ASC", (int(row["id"]),)).fetchall()
    ]
    cur = out.get("currency", "EUR")
    out["subtotal_formatted"] = format_minor_currency(int(out.get("subtotal_minor") or 0), cur)
    out["tax_formatted"] = format_minor_currency(int(out.get("tax_minor") or 0), cur)
    out["total_formatted"] = format_minor_currency(int(out.get("total_minor") or 0), cur)
    out["paid_formatted"] = format_minor_currency(int(out.get("paid_minor") or 0), cur)
    balance_minor = max(0, int(out.get("total_minor") or 0) - int(out.get("paid_minor") or 0))
    out["balance_minor"] = balance_minor
    out["balance_formatted"] = format_minor_currency(balance_minor, cur)
    return out


def _expire_stale_quotes(conn: sqlite3.Connection, tenant_id: int) -> None:
    now = utc_now_iso()
    conn.execute(
        """UPDATE quotes
           SET status = 'expired', updated_at = ?
           WHERE tenant_id = ? AND status IN ('draft', 'sent')
             AND valid_until != '' AND valid_until < ?""",
        (now, int(tenant_id), now),
    )


# ---------------------------------------------------------------------------
# Isolated Demo Seeder & Reset (100% Isolated from Production Data)
# ---------------------------------------------------------------------------

def seed_isolated_demo(conn: sqlite3.Connection, actor_email: str) -> dict[str, Any]:
    """Seed an isolated 'demo-ix-eu' tenant with 5 canonical products + sample ASN 64550 records (simulated)."""
    now_dt = utc_now()
    now = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")

    existing_t = conn.execute("SELECT * FROM merchant_tenants WHERE slug = ?", (DEMO_TENANT_SLUG,)).fetchone()
    if existing_t:
        demo_tenant = dict(existing_t)
        demo_tid = int(demo_tenant["id"])
    else:
        cur = conn.execute(
            """INSERT INTO merchant_tenants (
                slug, legal_name, tax_id, country_code, default_currency, timezone,
                billing_email, address, is_default, e_invoice_enabled, e_invoice_provider,
                trial_post_policy, suspend_days_after_due, cancel_days_after_due,
                pre_notice_days_json, created_at, updated_at
            ) VALUES (?, ?, ?, 'DE', 'EUR', 'Europe/Berlin', ?, ?, 0, 0, '', 'suspend', 7, 30, '[7,3,1]', ?, ?)""",
            (
                DEMO_TENANT_SLUG,
                "DemoIX Europe Exchange GmbH (SIMULATED)",
                "DE-SIM-999000111",
                "demo-billing@demo-ix.invalid",
                "Hanauer Landstrasse 302, Frankfurt am Main, DE (Simulated)",
                now,
                now,
            ),
        )
        demo_tid = int(cur.lastrowid)
        demo_tenant = dict(conn.execute("SELECT * FROM merchant_tenants WHERE id = ?", (demo_tid,)).fetchone())

    demo_products_spec = [
        {
            "sku": "DEMO-IX-1G-FREE",
            "name": "Demo 1G IX Peering Port (Free Community Tier)",
            "description": "Zero-fee 1G physical Ethernet peering port at FRA-DC1 (Simulated). Contract & inventory rules still apply.",
            "product_type": "ix_port",
            "pop_name": "FRA-DC1 (Simulated)",
            "access_type": "physical_port",
            "physical_port_speed_mbps": 1000,
            "service_rate_limit_mbps": 1000,
            "speed_display_note": "",
            "commitment_months": 0,
            "pricing_model": "free",
            "setup_fee_minor": 0,
            "recurring_fee_minor": 0,
            "currency": "EUR",
            "tax_rate_bps": 1900,
            "billing_cycle": "monthly",
            "due_days": 14,
            "trial_days": 0,
            "trial_requires_card": 0,
            "trial_post_policy": "suspend",
            "requires_contract": 1,
            "requires_existing_access": 0,
            "stock_total": 10,
            "meta_json": json.dumps({"simulated": True, "pop_city": "Frankfurt", "tier": "community_free"}),
        },
        {
            "sku": "DEMO-IX-100M-TRIAL",
            "name": "Demo 30-Day 100M IX Trial (No Card Required)",
            "description": "30-day evaluation peering VLAN (100 Mbit/s rate limit, 1 per ASN, clock starts only on delivery).",
            "product_type": "ix_vlan",
            "pop_name": "FRA-DC1 (Simulated)",
            "access_type": "existing_access_vlan",
            "physical_port_speed_mbps": 0,
            "service_rate_limit_mbps": 100,
            "speed_display_note": "100 Mbit/s Service Rate Limit over existing physical access",
            "commitment_months": 0,
            "pricing_model": "trial",
            "setup_fee_minor": 0,
            "recurring_fee_minor": 9900,
            "currency": "EUR",
            "tax_rate_bps": 1900,
            "billing_cycle": "monthly",
            "due_days": 14,
            "trial_days": 30,
            "trial_requires_card": 0,
            "trial_post_policy": "suspend",
            "requires_contract": 1,
            "requires_existing_access": 0,
            "stock_total": -1,
            "meta_json": json.dumps({"simulated": True, "pop_city": "Frankfurt", "tier": "trial_30d"}),
        },
        {
            "sku": "DEMO-IX-10G-60G-RL",
            "name": "Demo 10G + 60G Rate-Limit IX VLAN Bundle",
            "description": "Fixed-price IX VLAN with 60 Gbit/s aggregate service rate limit across redundant fabric links.",
            "product_type": "ix_vlan",
            "pop_name": "AMS-DC2 (Simulated)",
            "access_type": "existing_access_vlan",
            "physical_port_speed_mbps": 10000,
            "service_rate_limit_mbps": 60000,
            "speed_display_note": auto_speed_display_note(10000, 60000),
            "commitment_months": 12,
            "pricing_model": "fixed",
            "setup_fee_minor": 25000,
            "recurring_fee_minor": 149000,
            "currency": "EUR",
            "tax_rate_bps": 1900,
            "billing_cycle": "monthly",
            "due_days": 14,
            "trial_days": 0,
            "trial_requires_card": 0,
            "trial_post_policy": "suspend",
            "requires_contract": 1,
            "requires_existing_access": 0,
            "stock_total": 25,
            "meta_json": json.dumps({"simulated": True, "pop_city": "Amsterdam", "tier": "fixed_aggregate"}),
        },
        {
            "sku": "DEMO-IX-100G-QUOTE",
            "name": "Demo 100G Dedicated IX Port (Quote Only)",
            "description": "High-capacity 100GBASE-LR4 physical port with custom commercial quote and LOA workflow.",
            "product_type": "ix_port",
            "pop_name": "FRA-DC1 (Simulated)",
            "access_type": "physical_port",
            "physical_port_speed_mbps": 100000,
            "service_rate_limit_mbps": 100000,
            "speed_display_note": "",
            "commitment_months": 12,
            "pricing_model": "quote",
            "setup_fee_minor": 150000,
            "recurring_fee_minor": 650000,
            "currency": "EUR",
            "tax_rate_bps": 1900,
            "billing_cycle": "monthly",
            "due_days": 14,
            "trial_days": 0,
            "trial_requires_card": 0,
            "trial_post_policy": "suspend",
            "requires_contract": 1,
            "requires_existing_access": 0,
            "stock_total": 4,
            "meta_json": json.dumps({"simulated": True, "pop_city": "Frankfurt", "tier": "quote_100g"}),
        },
        {
            "sku": "DEMO-TRANSIT-10G",
            "name": "Demo 10G IP Transit Hand-Off (Manual Provisioning)",
            "description": "BGP full-table IP Transit hand-off delivered via manual NOC carrier ticket workflow.",
            "product_type": "ip_transit",
            "pop_name": "AMS-DC2 (Simulated)",
            "access_type": "transit_hand_off",
            "physical_port_speed_mbps": 10000,
            "service_rate_limit_mbps": 10000,
            "speed_display_note": "",
            "commitment_months": 12,
            "pricing_model": "fixed",
            "setup_fee_minor": 50000,
            "recurring_fee_minor": 290000,
            "currency": "EUR",
            "tax_rate_bps": 1900,
            "billing_cycle": "monthly",
            "due_days": 14,
            "trial_days": 0,
            "trial_requires_card": 0,
            "trial_post_policy": "suspend",
            "requires_contract": 1,
            "requires_existing_access": 0,
            "stock_total": 8,
            "meta_json": json.dumps({"simulated": True, "pop_city": "Amsterdam", "provisioning_mode": "manual_transit"}),
        },
    ]

    seeded_products: list[dict[str, Any]] = []
    for spec in demo_products_spec:
        existing_p = conn.execute(
            "SELECT * FROM catalog_products WHERE tenant_id = ? AND sku = ?",
            (demo_tid, spec["sku"]),
        ).fetchone()
        if existing_p:
            seeded_products.append(dict(existing_p))
            continue
        cur = conn.execute(
            """INSERT INTO catalog_products (
                tenant_id, sku, name, description, product_type, pop_id, pop_name, access_type,
                physical_port_speed_mbps, service_rate_limit_mbps, speed_display_note,
                commitment_months, pricing_model, setup_fee_minor, recurring_fee_minor,
                currency, tax_rate_bps, billing_cycle, due_days, trial_days, trial_requires_card,
                trial_post_policy, requires_contract, requires_existing_access, stock_total,
                stock_reserved, supported_technically, is_active, price_version, meta_json,
                created_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 1, 1, 1, ?, ?, ?)""",
            (
                demo_tid,
                spec["sku"],
                spec["name"],
                spec["description"],
                spec["product_type"],
                spec["pop_name"],
                spec["access_type"],
                spec["physical_port_speed_mbps"],
                spec["service_rate_limit_mbps"],
                spec["speed_display_note"],
                spec["commitment_months"],
                spec["pricing_model"],
                spec["setup_fee_minor"],
                spec["recurring_fee_minor"],
                spec["currency"],
                spec["tax_rate_bps"],
                spec["billing_cycle"],
                spec["due_days"],
                spec["trial_days"],
                spec["trial_requires_card"],
                spec["trial_post_policy"],
                spec["requires_contract"],
                spec["requires_existing_access"],
                spec["stock_total"],
                spec["meta_json"],
                now,
                now,
            ),
        )
        seeded_products.append(dict(conn.execute("SELECT * FROM catalog_products WHERE id = ?", (cur.lastrowid,)).fetchone()))

    # Seed one simulated sample order + invoice + simulated payment for ASN 64550 inside demo-ix-eu
    sample_order_num = "ORD-DEMO-64550-SIM01"
    existing_ord = conn.execute(
        "SELECT * FROM orders WHERE tenant_id = ? AND order_number = ?",
        (demo_tid, sample_order_num),
    ).fetchone()

    demo_invoice_id = None
    demo_payment_id = None
    if not existing_ord:
        fixed_prod = next((p for p in seeded_products if p["sku"] == "DEMO-IX-10G-60G-RL"), seeded_products[0])
        snap = _build_product_snapshot(fixed_prod)
        setup_m = int(fixed_prod["setup_fee_minor"])
        rec_m = int(fixed_prod["recurring_fee_minor"])
        bps = int(fixed_prod["tax_rate_bps"])
        sub_m = setup_m + rec_m
        tax_m = compute_tax_minor(setup_m, bps) + compute_tax_minor(rec_m, bps)
        tot_m = sub_m + tax_m

        admin_row = conn.execute("SELECT id, email FROM users ORDER BY id ASC LIMIT 1").fetchone()
        demo_uid = int(admin_row["id"]) if admin_row else 1

        cur_o = conn.execute(
            """INSERT INTO orders (
                tenant_id, order_number, user_id, member_id, asn, product_id, quote_id,
                pricing_model, snapshot_json, pop_name, vlan_id, ipv4_address, ipv6_address,
                switch_port, setup_fee_minor, recurring_fee_minor, subtotal_minor, tax_minor,
                total_minor, currency, billing_cycle, order_status, contract_verified,
                eligibility_verified, trial_ends_at, trial_delivered_at,
                trial_auto_upgrade_consent, reservation_id, created_at, updated_at
            ) VALUES (?, ?, ?, NULL, ?, ?, NULL, 'fixed', ?, ?, 2450, '192.0.2.50', '2001:db8:ix::50', 'xe-0/0/48',
                      ?, ?, ?, ?, ?, 'EUR', 'monthly', 'active', 1, 1, '', '', 0, NULL, ?, ?)""",
            (
                demo_tid,
                sample_order_num,
                demo_uid,
                DEMO_SAMPLE_ASN,
                int(fixed_prod["id"]),
                json.dumps(snap, ensure_ascii=False),
                fixed_prod["pop_name"],
                setup_m,
                rec_m,
                sub_m,
                tax_m,
                tot_m,
                now,
                now,
            ),
        )
        demo_order = dict(conn.execute("SELECT * FROM orders WHERE id = ?", (cur_o.lastrowid,)).fetchone())
        buyer_snap = {
            "user_id": demo_uid,
            "email": "noc@as64550-demo.invalid",
            "legal_name": "DemoNet AS64550 Networks (SIMULATED)",
            "tax_id": "DE-SIM-64550",
            "address": "Simulated Peering Lab, Frankfurt, DE",
            "asn": DEMO_SAMPLE_ASN,
            "member_id": None,
        }
        inv = create_invoice_for_order(conn, demo_tenant, demo_order, snap, buyer_snap)
        demo_invoice_id = int(inv["id"])
        conn.execute(
            "UPDATE invoices SET paid_minor = ?, status = 'paid', updated_at = ? WHERE id = ?",
            (int(inv["total_minor"]), now, demo_invoice_id),
        )
        cur_p = conn.execute(
            """INSERT INTO payments (
                tenant_id, invoice_id, order_id, provider_id, environment,
                provider_session_id, provider_payment_id, idempotency_key,
                amount_minor, currency, payment_status, refund_minor,
                webhook_verified, provider_status_verified, reconciliation_note,
                raw_safe_meta_json, created_at, updated_at
            ) VALUES (?, ?, ?, 'demo_simulator', 'simulated', 'sim_sess_64550', 'sim_pay_64550',
                      'demo-idemp-64550-sim01', ?, 'EUR', 'settled', 0, 1, 1,
                      'Isolated demo simulated settlement', ?, ?, ?)""",
            (
                demo_tid,
                demo_invoice_id,
                int(demo_order["id"]),
                int(inv["total_minor"]),
                json.dumps({"simulated": True, "sample_asn": DEMO_SAMPLE_ASN}),
                now,
                now,
            ),
        )
        demo_payment_id = int(cur_p.lastrowid)

    conn.execute(
        """UPDATE commerce_demo_state
           SET is_demo_seeded = 1, demo_tenant_id = ?, seeded_at = ?, meta_json = ?
           WHERE id = 1""",
        (
            demo_tid,
            now,
            json.dumps(
                {
                    "demo_tenant_slug": DEMO_TENANT_SLUG,
                    "sample_asn": DEMO_SAMPLE_ASN,
                    "products_count": len(seeded_products),
                    "environment": "simulated",
                }
            ),
        ),
    )
    record_audit(
        conn,
        actor_email,
        "admin",
        "commerce.demo.seed",
        "merchant_tenant",
        str(demo_tid),
        f"Seeded isolated simulated commerce demo tenant '{DEMO_TENANT_SLUG}' (ASN {DEMO_SAMPLE_ASN})",
    )
    conn.commit()
    return {
        "ok": True,
        "simulated": True,
        "demo_tenant": _serialize_tenant(demo_tenant),
        "sample_asn": DEMO_SAMPLE_ASN,
        "products_seeded": len(seeded_products),
        "products": [_serialize_product(p) for p in seeded_products],
        "sample_invoice_id": demo_invoice_id,
        "sample_payment_id": demo_payment_id,
    }


def reset_isolated_demo(conn: sqlite3.Connection, actor_email: str) -> dict[str, Any]:
    """Delete ONLY rows belonging to the isolated demo tenant ('demo-ix-eu'); NEVER touches live tenants."""
    row = conn.execute("SELECT * FROM merchant_tenants WHERE slug = ?", (DEMO_TENANT_SLUG,)).fetchone()
    if not row:
        conn.execute(
            "UPDATE commerce_demo_state SET is_demo_seeded = 0, demo_tenant_id = NULL, seeded_at = '', meta_json = '{}' WHERE id = 1"
        )
        conn.commit()
        return {"ok": True, "removed": False, "detail": "Demo tenant was not present."}

    demo_tid = int(row["id"])
    # Safety guard: NEVER delete default tenant
    if int(row["is_default"] or 0) == 1 or demo_tid == 1:
        raise HTTPException(400, "Refusing to reset primary default tenant.")

    conn.execute("DELETE FROM invoice_lines WHERE invoice_id IN (SELECT id FROM invoices WHERE tenant_id = ?)", (demo_tid,))
    for tbl in (
        "payment_webhook_events",
        "payments",
        "dunning_events",
        "quality_test_runs",
        "provisioning_queue",
        "provisioning_jobs",
        "asn_trial_claims",
        "inventory_reservations",
        "service_subscriptions",
        "invoices",
        "orders",
        "quotes",
        "payment_provider_configs",
        "catalog_products",
    ):
        has_tbl = conn.execute(
            "SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (tbl,)
        ).fetchone()
        if has_tbl:
            conn.execute(f"DELETE FROM {tbl} WHERE tenant_id = ?", (demo_tid,))
    conn.execute("DELETE FROM merchant_tenants WHERE id = ? AND slug = ?", (demo_tid, DEMO_TENANT_SLUG))
    conn.execute(
        "UPDATE commerce_demo_state SET is_demo_seeded = 0, demo_tenant_id = NULL, seeded_at = '', meta_json = '{}' WHERE id = 1"
    )
    record_audit(
        conn,
        actor_email,
        "admin",
        "commerce.demo.reset",
        "merchant_tenant",
        str(demo_tid),
        f"Purged isolated simulated demo tenant '{DEMO_TENANT_SLUG}' without touching production data",
    )
    conn.commit()
    return {"ok": True, "removed": True, "demo_tenant_slug": DEMO_TENANT_SLUG}


# ---------------------------------------------------------------------------
# FastAPI Router Builder
# ---------------------------------------------------------------------------

def build_commerce_core_router(require_user, require_admin) -> APIRouter:
    ensure_commerce_schema()
    r = APIRouter(prefix="/api/v1", tags=["commerce"])

    def _effective_tenant_id(
        tenant_id: Optional[int],
        x_tenant_id: Optional[str],
    ) -> Optional[int]:
        if tenant_id is not None:
            return int(tenant_id)
        if x_tenant_id and x_tenant_id.strip().isdigit():
            val = int(x_tenant_id.strip())
            if val >= 1:
                return val
        return None

    # ------------------------------------------------------------------
    # 1. Status & Admin Feature Toggle
    # ------------------------------------------------------------------

    @r.get("/commerce/status")
    def commerce_status(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
    ):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            eff_tid = _effective_tenant_id(tenant_id, x_tenant_id)
            active_tenant = resolve_tenant(conn, tenant_id=eff_tid)
            tenants_count = int(conn.execute("SELECT COUNT(*) AS cnt FROM merchant_tenants").fetchone()["cnt"])
            demo_row = conn.execute("SELECT * FROM commerce_demo_state WHERE id = 1").fetchone()
            return {
                "commerce_enabled": bool(s.get("commerce_enabled", False)),
                "dunning_auto_enabled": bool(s.get("dunning_auto_enabled", False)),
                "demo_mode": bool(demo_row["is_demo_seeded"]) if demo_row else False,
                "demo_tenant_id": demo_row["demo_tenant_id"] if demo_row else None,
                "tenants_count": tenants_count,
                "active_tenant": _serialize_tenant(active_tenant),
            }
        finally:
            conn.close()

    @r.put("/admin/commerce/toggle")
    def admin_toggle_commerce(payload: CommerceToggleIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            changes: list[str] = []
            if payload.commerce_enabled is not None:
                set_setting(conn, "commerce_enabled", bool(payload.commerce_enabled))
                changes.append(f"commerce_enabled={bool(payload.commerce_enabled)}")
            if payload.dunning_auto_enabled is not None:
                set_setting(conn, "dunning_auto_enabled", bool(payload.dunning_auto_enabled))
                changes.append(f"dunning_auto_enabled={bool(payload.dunning_auto_enabled)}")
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.toggle",
                "settings",
                "commerce",
                ", ".join(changes) or "no-op",
            )
            conn.commit()
            s = get_settings_dict(conn)
            return {
                "ok": True,
                "commerce_enabled": bool(s.get("commerce_enabled", False)),
                "dunning_auto_enabled": bool(s.get("dunning_auto_enabled", False)),
            }
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 2. Multi-Tenant Merchant CRUD (Admin — accessible even when OFF)
    # ------------------------------------------------------------------

    @r.get("/admin/commerce/tenants")
    def admin_list_tenants(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            rows = conn.execute("SELECT * FROM merchant_tenants ORDER BY is_default DESC, id ASC").fetchall()
            return {"tenants": [_serialize_tenant(dict(row)) for row in rows]}
        finally:
            conn.close()

    @r.post("/admin/commerce/tenants")
    def admin_create_tenant(payload: MerchantTenantIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            now = utc_now_iso()
            slug = payload.slug.strip().lower()
            if payload.is_default:
                conn.execute("UPDATE merchant_tenants SET is_default = 0, updated_at = ?", (now,))
            try:
                cur = conn.execute(
                    """INSERT INTO merchant_tenants (
                        slug, legal_name, tax_id, country_code, default_currency, timezone,
                        billing_email, address, is_default, e_invoice_enabled, e_invoice_provider,
                        trial_post_policy, suspend_days_after_due, cancel_days_after_due,
                        pre_notice_days_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                    (
                        slug,
                        payload.legal_name.strip(),
                        payload.tax_id.strip(),
                        payload.country_code.strip().upper(),
                        payload.default_currency.strip().upper(),
                        payload.timezone.strip() or "UTC",
                        payload.billing_email.strip(),
                        payload.address.strip(),
                        1 if payload.is_default else 0,
                        1 if payload.e_invoice_enabled else 0,
                        payload.e_invoice_provider.strip(),
                        payload.trial_post_policy,
                        int(payload.suspend_days_after_due),
                        int(payload.cancel_days_after_due),
                        json.dumps(sorted({int(d) for d in payload.pre_notice_days if int(d) > 0}, reverse=True)),
                        now,
                        now,
                    ),
                )
            except sqlite3.IntegrityError:
                raise HTTPException(409, f"Merchant tenant slug '{slug}' already exists.")

            tid = int(cur.lastrowid)
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.tenant.create",
                "merchant_tenant",
                str(tid),
                f"Created merchant tenant '{slug}' ({payload.legal_name})",
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM merchant_tenants WHERE id = ?", (tid,)).fetchone())
            return {"ok": True, "tenant": _serialize_tenant(row)}
        finally:
            conn.close()

    @r.put("/admin/commerce/tenants/{tenant_id}")
    def admin_update_tenant(tenant_id: int, payload: MerchantTenantUpdateIn, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM merchant_tenants WHERE id = ?", (int(tenant_id),)).fetchone()
            if not row:
                raise HTTPException(404, f"Merchant tenant {tenant_id} not found.")
            now = utc_now_iso()
            updates: list[str] = []
            params: list[Any] = []

            if payload.is_default is True:
                conn.execute("UPDATE merchant_tenants SET is_default = 0, updated_at = ?", (now,))

            field_map = {
                "legal_name": lambda v: v.strip(),
                "tax_id": lambda v: v.strip(),
                "country_code": lambda v: v.strip().upper(),
                "default_currency": lambda v: v.strip().upper(),
                "timezone": lambda v: v.strip() or "UTC",
                "billing_email": lambda v: v.strip(),
                "address": lambda v: v.strip(),
                "is_default": lambda v: 1 if v else 0,
                "e_invoice_enabled": lambda v: 1 if v else 0,
                "e_invoice_provider": lambda v: v.strip(),
                "trial_post_policy": lambda v: v,
                "suspend_days_after_due": lambda v: int(v),
                "cancel_days_after_due": lambda v: int(v),
            }
            for fname, xform in field_map.items():
                val = getattr(payload, fname)
                if val is not None:
                    updates.append(f"{fname} = ?")
                    params.append(xform(val))

            if payload.pre_notice_days is not None:
                updates.append("pre_notice_days_json = ?")
                params.append(json.dumps(sorted({int(d) for d in payload.pre_notice_days if int(d) > 0}, reverse=True)))

            if updates:
                updates.append("updated_at = ?")
                params.append(now)
                params.append(int(tenant_id))
                conn.execute(f"UPDATE merchant_tenants SET {', '.join(updates)} WHERE id = ?", params)
                record_audit(
                    conn,
                    admin.get("email", "admin"),
                    admin.get("role", "admin"),
                    "commerce.tenant.update",
                    "merchant_tenant",
                    str(tenant_id),
                    f"Updated merchant tenant {tenant_id}",
                )
                conn.commit()

            updated = dict(conn.execute("SELECT * FROM merchant_tenants WHERE id = ?", (int(tenant_id),)).fetchone())
            return {"ok": True, "tenant": _serialize_tenant(updated)}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 3. Product Catalog CRUD
    # ------------------------------------------------------------------

    @r.get("/commerce/catalog")
    def list_catalog_member(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        product_type: Optional[str] = Query(default=None),
        pop_name: Optional[str] = Query(default=None),
        pricing_model: Optional[str] = Query(default=None),
        include_unavailable: bool = Query(default=False),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            expire_stale_reservations(conn, tenant_id=tid)
            conn.commit()

            clauses = ["tenant_id = ?", "is_active = 1"]
            params: list[Any] = [tid]
            if not include_unavailable:
                clauses.append("supported_technically = 1")
            if product_type:
                clauses.append("product_type = ?")
                params.append(product_type)
            if pop_name:
                clauses.append("LOWER(pop_name) LIKE LOWER(?)")
                params.append(f"%{pop_name.strip()}%")
            if pricing_model:
                clauses.append("pricing_model = ?")
                params.append(pricing_model)

            rows = conn.execute(
                f"SELECT * FROM catalog_products WHERE {' AND '.join(clauses)} ORDER BY id ASC",
                params,
            ).fetchall()
            products = [_serialize_product(dict(r)) for r in rows]
            if not include_unavailable:
                products = [p for p in products if p["purchasable"]]
            return {"tenant": _serialize_tenant(tenant), "products": products}
        finally:
            conn.close()

    @r.get("/admin/commerce/catalog")
    def admin_list_catalog(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            expire_stale_reservations(conn, tenant_id=tid)
            conn.commit()
            rows = conn.execute(
                "SELECT * FROM catalog_products WHERE tenant_id = ? ORDER BY id ASC",
                (tid,),
            ).fetchall()
            return {"tenant": _serialize_tenant(tenant), "products": [_serialize_product(dict(r)) for r in rows]}
        finally:
            conn.close()

    @r.post("/admin/commerce/catalog")
    def admin_create_product(
        payload: CatalogProductIn,
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(payload.tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            now = utc_now_iso()

            setup_minor = 0 if payload.pricing_model == "free" else int(payload.setup_fee_minor)
            rec_minor = 0 if payload.pricing_model == "free" else int(payload.recurring_fee_minor)
            speed_note = auto_speed_display_note(
                payload.physical_port_speed_mbps,
                payload.service_rate_limit_mbps,
                payload.speed_display_note,
            )

            try:
                cur = conn.execute(
                    """INSERT INTO catalog_products (
                        tenant_id, sku, name, description, product_type, pop_id, pop_name,
                        access_type, physical_port_speed_mbps, service_rate_limit_mbps,
                        speed_display_note, commitment_months, pricing_model,
                        setup_fee_minor, recurring_fee_minor, currency, tax_rate_bps,
                        billing_cycle, due_days, trial_days, trial_requires_card,
                        trial_post_policy, requires_contract, requires_existing_access,
                        stock_total, stock_reserved, supported_technically, is_active,
                        price_version, meta_json, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?, ?, ?)""",
                    (
                        tid,
                        payload.sku.strip().upper(),
                        payload.name.strip(),
                        payload.description.strip(),
                        payload.product_type,
                        payload.pop_id,
                        payload.pop_name.strip(),
                        payload.access_type,
                        int(payload.physical_port_speed_mbps),
                        int(payload.service_rate_limit_mbps),
                        speed_note,
                        int(payload.commitment_months),
                        payload.pricing_model,
                        setup_minor,
                        rec_minor,
                        payload.currency.strip().upper(),
                        int(payload.tax_rate_bps),
                        payload.billing_cycle,
                        int(payload.due_days),
                        int(payload.trial_days),
                        1 if payload.trial_requires_card else 0,
                        payload.trial_post_policy,
                        1 if payload.requires_contract else 0,
                        1 if payload.requires_existing_access else 0,
                        int(payload.stock_total),
                        1 if payload.supported_technically else 0,
                        1 if payload.is_active else 0,
                        json.dumps(payload.meta or {}, ensure_ascii=False),
                        now,
                        now,
                    ),
                )
            except sqlite3.IntegrityError:
                raise HTTPException(409, f"Product SKU '{payload.sku.strip().upper()}' already exists in tenant {tid}.")

            pid = int(cur.lastrowid)
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.catalog.create",
                "catalog_product",
                str(pid),
                f"Created catalog product {payload.sku.strip().upper()} in tenant {tid}",
            )
            conn.commit()
            row = dict(conn.execute("SELECT * FROM catalog_products WHERE id = ?", (pid,)).fetchone())
            return {"ok": True, "product": _serialize_product(row)}
        finally:
            conn.close()

    @r.put("/admin/commerce/catalog/{product_id}")
    def admin_update_product(
        product_id: int,
        payload: CatalogProductUpdateIn,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            row_raw = conn.execute(
                "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
                (int(product_id), tid),
            ).fetchone()
            if not row_raw:
                raise HTTPException(404, f"Catalog product {product_id} not found in tenant {tid}.")
            cur_row = dict(row_raw)
            now = utc_now_iso()

            updates: list[str] = []
            params: list[Any] = []
            bump_price_version = False

            price_fields = {
                "pricing_model",
                "setup_fee_minor",
                "recurring_fee_minor",
                "currency",
                "tax_rate_bps",
                "billing_cycle",
                "commitment_months",
                "physical_port_speed_mbps",
                "service_rate_limit_mbps",
            }

            simple_fields = (
                "name",
                "description",
                "product_type",
                "pop_id",
                "pop_name",
                "access_type",
                "physical_port_speed_mbps",
                "service_rate_limit_mbps",
                "commitment_months",
                "pricing_model",
                "setup_fee_minor",
                "recurring_fee_minor",
                "currency",
                "tax_rate_bps",
                "billing_cycle",
                "due_days",
                "trial_days",
                "trial_post_policy",
                "stock_total",
            )
            bool_fields = (
                "trial_requires_card",
                "requires_contract",
                "requires_existing_access",
                "supported_technically",
                "is_active",
            )

            for fname in simple_fields:
                val = getattr(payload, fname)
                if val is not None:
                    if isinstance(val, str):
                        val = val.strip().upper() if fname == "currency" else val.strip()
                    updates.append(f"{fname} = ?")
                    params.append(val)
                    if fname in price_fields and val != cur_row.get(fname):
                        bump_price_version = True

            for bname in bool_fields:
                val = getattr(payload, bname)
                if val is not None:
                    updates.append(f"{bname} = ?")
                    params.append(1 if val else 0)

            new_phy = (
                int(payload.physical_port_speed_mbps)
                if payload.physical_port_speed_mbps is not None
                else int(cur_row["physical_port_speed_mbps"])
            )
            new_svc = (
                int(payload.service_rate_limit_mbps)
                if payload.service_rate_limit_mbps is not None
                else int(cur_row["service_rate_limit_mbps"])
            )
            if (
                payload.speed_display_note is not None
                or payload.physical_port_speed_mbps is not None
                or payload.service_rate_limit_mbps is not None
            ):
                note_in = payload.speed_display_note if payload.speed_display_note is not None else ""
                computed_note = auto_speed_display_note(new_phy, new_svc, note_in)
                updates.append("speed_display_note = ?")
                params.append(computed_note)

            if payload.meta is not None:
                updates.append("meta_json = ?")
                params.append(json.dumps(payload.meta, ensure_ascii=False))

            if bump_price_version:
                updates.append("price_version = price_version + 1")

            if updates:
                updates.append("updated_at = ?")
                params.append(now)
                params.extend([int(product_id), tid])
                conn.execute(
                    f"UPDATE catalog_products SET {', '.join(updates)} WHERE id = ? AND tenant_id = ?",
                    params,
                )
                record_audit(
                    conn,
                    admin.get("email", "admin"),
                    admin.get("role", "admin"),
                    "commerce.catalog.update",
                    "catalog_product",
                    str(product_id),
                    f"Updated catalog product {product_id} (price_version_bumped={bump_price_version})",
                )
                conn.commit()

            updated = dict(
                conn.execute(
                    "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
                    (int(product_id), tid),
                ).fetchone()
            )
            return {"ok": True, "product": _serialize_product(updated)}
        finally:
            conn.close()

    @r.delete("/admin/commerce/catalog/{product_id}")
    def admin_delete_product(
        product_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            row = conn.execute(
                "SELECT id, sku FROM catalog_products WHERE id = ? AND tenant_id = ?",
                (int(product_id), tid),
            ).fetchone()
            if not row:
                raise HTTPException(404, f"Catalog product {product_id} not found in tenant {tid}.")

            ref_count = (
                conn.execute("SELECT COUNT(*) FROM orders WHERE tenant_id = ? AND product_id = ?", (tid, int(product_id))).fetchone()[0]
                + conn.execute("SELECT COUNT(*) FROM quotes WHERE tenant_id = ? AND product_id = ?", (tid, int(product_id))).fetchone()[0]
                + conn.execute("SELECT COUNT(*) FROM service_subscriptions WHERE tenant_id = ? AND product_id = ?", (tid, int(product_id))).fetchone()[0]
            )
            now = utc_now_iso()
            if ref_count > 0:
                conn.execute(
                    "UPDATE catalog_products SET is_active = 0, updated_at = ? WHERE id = ? AND tenant_id = ?",
                    (now, int(product_id), tid),
                )
                soft_deleted = True
            else:
                conn.execute("DELETE FROM catalog_products WHERE id = ? AND tenant_id = ?", (int(product_id), tid))
                soft_deleted = False

            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.catalog.delete",
                "catalog_product",
                str(product_id),
                f"{'Soft-disabled' if soft_deleted else 'Deleted'} product {row['sku']} in tenant {tid}",
            )
            conn.commit()
            return {"ok": True, "product_id": int(product_id), "soft_deleted": soft_deleted}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 4. Quote Workflow (Immutable Price Snapshot & Version)
    # ------------------------------------------------------------------

    @r.post("/commerce/quotes")
    def request_quote(
        payload: QuoteRequestIn,
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(payload.tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])
            urow, verified_asns = _resolve_user_asns(conn, uid)

            asn = int(payload.asn or (verified_asns[0] if verified_asns else 0))
            if not _is_admin(user):
                allowed_asns = set(verified_asns)
                if urow.get("active_asn"):
                    try:
                        active_val = int(urow["active_asn"])
                        if active_val > 0:
                            allowed_asns.add(active_val)
                    except (TypeError, ValueError):
                        pass
                if (payload.asn is not None or asn > 0) and asn not in allowed_asns:
                    raise HTTPException(403, f"AS{asn} is not verified on your account.")

            prow = conn.execute(
                "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
                (int(payload.product_id), tid),
            ).fetchone()
            if not prow or not int(prow["is_active"]):
                raise HTTPException(404, "Catalog product not found in this tenant.")
            product = dict(prow)
            if not int(product["supported_technically"]):
                raise HTTPException(400, "This product is not technically supported at this PoP.")

            member = _lookup_member_for_asn(conn, asn)
            snap = _build_product_snapshot(product)
            now_dt = utc_now()
            now = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
            valid_until = (now_dt + datetime.timedelta(days=30)).strftime("%Y-%m-%dT%H:%M:%SZ")
            qnum = next_doc_number("QTE", tid)
            commit_months = int(payload.commitment_months if payload.commitment_months is not None else product["commitment_months"])

            cur = conn.execute(
                """INSERT INTO quotes (
                    tenant_id, quote_number, user_id, member_id, asn, product_id, price_version,
                    snapshot_json, setup_fee_minor, recurring_fee_minor, tax_rate_bps, currency,
                    billing_cycle, commitment_months, status, valid_until, notes, accepted_at,
                    converted_order_id, created_at, updated_at
                ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?, '', NULL, ?, ?)""",
                (
                    tid,
                    qnum,
                    uid,
                    int(member["id"]) if member else None,
                    asn,
                    int(product["id"]),
                    int(product["price_version"]),
                    json.dumps(snap, ensure_ascii=False),
                    int(product["setup_fee_minor"]),
                    int(product["recurring_fee_minor"]),
                    int(product["tax_rate_bps"]),
                    product["currency"],
                    product["billing_cycle"],
                    commit_months,
                    valid_until,
                    payload.notes.strip(),
                    now,
                    now,
                ),
            )
            qid = int(cur.lastrowid)
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "commerce.quote.request",
                "quote",
                str(qid),
                f"Requested quote {qnum} for SKU {product['sku']} (AS{asn})",
            )
            conn.commit()
            qrow = dict(conn.execute("SELECT * FROM quotes WHERE id = ?", (qid,)).fetchone())
            qrow["snapshot"] = _json_loads_safe(qrow.get("snapshot_json"), {})
            return {"ok": True, "quote": qrow}
        finally:
            conn.close()

    @r.get("/commerce/quotes")
    def list_quotes(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            _expire_stale_quotes(conn, tid)
            conn.commit()

            if _is_admin(user):
                rows = conn.execute(
                    "SELECT * FROM quotes WHERE tenant_id = ? ORDER BY id DESC",
                    (tid,),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM quotes WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC",
                    (tid, int(user["sub"])),
                ).fetchall()
            out = []
            for row in rows:
                d = dict(row)
                d["snapshot"] = _json_loads_safe(d.get("snapshot_json"), {})
                out.append(d)
            return {"tenant": _serialize_tenant(tenant), "quotes": out}
        finally:
            conn.close()

    @r.put("/admin/commerce/quotes/{quote_id}")
    def admin_update_quote(
        quote_id: int,
        payload: QuoteAdminUpdateIn,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            qraw = conn.execute(
                "SELECT * FROM quotes WHERE id = ? AND tenant_id = ?",
                (int(quote_id), tid),
            ).fetchone()
            if not qraw:
                raise HTTPException(404, f"Quote {quote_id} not found in tenant {tid}.")
            q = dict(qraw)
            if q["status"] in ("accepted", "converted"):
                raise HTTPException(409, "Accepted/converted quotes are immutable and cannot be modified.")

            now = utc_now_iso()
            snap = _json_loads_safe(q.get("snapshot_json"), {})
            setup_m = int(payload.setup_fee_minor) if payload.setup_fee_minor is not None else int(q["setup_fee_minor"])
            rec_m = int(payload.recurring_fee_minor) if payload.recurring_fee_minor is not None else int(q["recurring_fee_minor"])
            tax_bps = int(payload.tax_rate_bps) if payload.tax_rate_bps is not None else int(q["tax_rate_bps"])
            currency = (payload.currency.strip().upper() if payload.currency else q["currency"])
            cycle = payload.billing_cycle or q["billing_cycle"]
            commit_m = int(payload.commitment_months) if payload.commitment_months is not None else int(q["commitment_months"])
            valid_until = (payload.valid_until.strip() if payload.valid_until is not None else q["valid_until"])
            status = payload.status or "sent"
            notes = payload.notes.strip() if payload.notes is not None else q["notes"]
            new_pv = int(q["price_version"]) + 1

            # Stamp final quoted commercial terms into the quote's immutable snapshot
            snap.update(
                {
                    "setup_fee_minor": setup_m,
                    "recurring_fee_minor": rec_m,
                    "tax_rate_bps": tax_bps,
                    "currency": currency,
                    "billing_cycle": cycle,
                    "commitment_months": commit_m,
                    "price_version": new_pv,
                    "quoted_at": now,
                }
            )

            conn.execute(
                """UPDATE quotes
                   SET setup_fee_minor = ?, recurring_fee_minor = ?, tax_rate_bps = ?,
                       currency = ?, billing_cycle = ?, commitment_months = ?,
                       valid_until = ?, status = ?, notes = ?, price_version = ?,
                       snapshot_json = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (
                    setup_m,
                    rec_m,
                    tax_bps,
                    currency,
                    cycle,
                    commit_m,
                    valid_until,
                    status,
                    notes,
                    new_pv,
                    json.dumps(snap, ensure_ascii=False),
                    now,
                    int(quote_id),
                    tid,
                ),
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.quote.update",
                "quote",
                str(quote_id),
                f"Updated quote {q['quote_number']} -> status={status}, setup={setup_m}, rec={rec_m} {currency}",
            )
            conn.commit()
            updated = dict(conn.execute("SELECT * FROM quotes WHERE id = ?", (int(quote_id),)).fetchone())
            updated["snapshot"] = _json_loads_safe(updated.get("snapshot_json"), {})
            return {"ok": True, "quote": updated}
        finally:
            conn.close()

    @r.post("/commerce/quotes/{quote_id}/accept")
    def accept_quote(
        quote_id: int,
        payload: Optional[QuoteAcceptIn] = None,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        body = payload or QuoteAcceptIn()
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])

            qraw = conn.execute(
                "SELECT * FROM quotes WHERE id = ? AND tenant_id = ?",
                (int(quote_id), tid),
            ).fetchone()
            if not qraw:
                raise HTTPException(404, f"Quote {quote_id} not found in tenant {tid}.")
            q = dict(qraw)
            if not _is_admin(user) and int(q["user_id"]) != uid:
                raise HTTPException(403, "You do not have permission to accept this quote.")

            now = utc_now_iso()
            if q["status"] in ("accepted", "converted"):
                raise HTTPException(409, "Quote has already been accepted and converted to an order.")
            if q["status"] == "rejected":
                raise HTTPException(400, "Rejected quotes cannot be accepted.")
            if q["status"] == "draft":
                raise HTTPException(400, "Quote has not been finalized and sent by exchange administration yet.")
            if q["status"] == "expired" or (q["valid_until"] and q["valid_until"] < now):
                conn.execute("UPDATE quotes SET status = 'expired', updated_at = ? WHERE id = ?", (now, int(quote_id)))
                conn.commit()
                raise HTTPException(410, "Quote has expired and can no longer be accepted.")

            # Immutable snapshot comes directly from the quote (NEVER re-read live prices from catalog!)
            snap = _json_loads_safe(q.get("snapshot_json"), {})
            prow = conn.execute(
                "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
                (int(q["product_id"]), tid),
            ).fetchone()
            if not prow:
                raise HTTPException(404, "Underlying product record not found.")
            product = dict(prow)

            owner_row, _ = _resolve_user_asns(conn, int(q["user_id"]))
            asn = int(q["asn"] or 0)
            member = _lookup_member_for_asn(conn, asn)
            buyer_snap = _build_buyer_snapshot(owner_row, member, asn)

            requires_existing = bool(snap.get("requires_existing_access", product.get("requires_existing_access")))
            eligibility_ok = True
            if requires_existing and not _has_existing_physical_access(conn, tid, int(q["user_id"]), asn):
                if not _is_admin(user):
                    raise HTTPException(400, "This product requires an existing active physical IX access port.")
                eligibility_ok = False

            requires_contract = bool(snap.get("requires_contract", product.get("requires_contract", 1)))
            contract_ok = (not requires_contract) or check_member_contract_approved(conn, int(q["user_id"]), asn)

            setup_m = int(q["setup_fee_minor"])
            rec_m = int(q["recurring_fee_minor"])
            tax_bps = int(q["tax_rate_bps"])
            subtotal_m = setup_m + rec_m
            tax_m = compute_tax_minor(setup_m, tax_bps) + compute_tax_minor(rec_m, tax_bps)
            total_m = subtotal_m + tax_m

            if not contract_ok:
                order_status = "pending_contract"
            elif total_m == 0:
                order_status = "provisioning_queued"
            else:
                order_status = "awaiting_payment"

            ord_num = next_doc_number("ORD", tid)
            pop_name = (body.pop_name or snap.get("pop_name") or product.get("pop_name") or "").strip()

            conn.execute("BEGIN IMMEDIATE")
            try:
                qraw_locked = conn.execute(
                    "SELECT * FROM quotes WHERE id = ? AND tenant_id = ?",
                    (int(quote_id), tid),
                ).fetchone()
                if not qraw_locked:
                    raise HTTPException(404, f"Quote {quote_id} not found in tenant {tid}.")
                q_locked = dict(qraw_locked)
                if q_locked["status"] != "sent":
                    raise HTTPException(409, "Quote has already been accepted, expired, or is not in 'sent' state.")
                if q_locked["valid_until"] and q_locked["valid_until"] < now:
                    conn.execute("UPDATE quotes SET status = 'expired', updated_at = ? WHERE id = ?", (now, int(quote_id)))
                    conn.commit()
                    raise HTTPException(410, "Quote has expired and can no longer be accepted.")

                cur_o = conn.execute(
                    """INSERT INTO orders (
                        tenant_id, order_number, user_id, member_id, asn, product_id, quote_id,
                        pricing_model, snapshot_json, pop_name, vlan_id, ipv4_address, ipv6_address,
                        switch_port, setup_fee_minor, recurring_fee_minor, subtotal_minor, tax_minor,
                        total_minor, currency, billing_cycle, order_status, contract_verified,
                        eligibility_verified, trial_ends_at, trial_delivered_at,
                        trial_auto_upgrade_consent, reservation_id, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, ?, 'quote', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', 0, NULL, ?, ?)""",
                    (
                        tid,
                        ord_num,
                        int(q["user_id"]),
                        int(member["id"]) if member else None,
                        asn,
                        int(q["product_id"]),
                        int(q["id"]),
                        json.dumps(snap, ensure_ascii=False),
                        pop_name,
                        body.vlan_id,
                        body.ipv4_address.strip(),
                        body.ipv6_address.strip().lower(),
                        body.switch_port.strip(),
                        setup_m,
                        rec_m,
                        subtotal_m,
                        tax_m,
                        total_m,
                        q["currency"],
                        q["billing_cycle"],
                        order_status,
                        1 if contract_ok else 0,
                        1 if eligibility_ok else 0,
                        now,
                        now,
                    ),
                )
                order_id = int(cur_o.lastrowid)

                reservations = reserve_order_resources_atomic(
                    conn,
                    tenant_id=tid,
                    order_id=order_id,
                    product=product,
                    pop_name=pop_name,
                    vlan_id=body.vlan_id,
                    ipv4_address=body.ipv4_address,
                    ipv6_address=body.ipv6_address,
                    switch_port=body.switch_port,
                    manage_transaction=False,
                )
                primary_res_id = reservations[0]["id"] if reservations else None
                if primary_res_id is not None:
                    conn.execute("UPDATE orders SET reservation_id = ? WHERE id = ?", (primary_res_id, order_id))

                cur_q = conn.execute(
                    """UPDATE quotes
                       SET status = 'converted', accepted_at = ?, converted_order_id = ?, updated_at = ?
                       WHERE id = ? AND tenant_id = ? AND status = 'sent'""",
                    (now, order_id, now, int(quote_id), tid),
                )
                if cur_q.rowcount != 1:
                    raise HTTPException(409, "Quote has already been accepted and converted to an order.")

                order_row = dict(conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
                invoice_obj = None
                if total_m > 0:
                    invoice_obj = create_invoice_for_order(conn, tenant, order_row, snap, buyer_snap)

                conn.commit()
            except Exception:
                if conn.in_transaction:
                    conn.rollback()
                raise

            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "commerce.quote.accept",
                "order",
                str(order_id),
                f"Accepted quote {q['quote_number']} -> created immutable order {ord_num}",
            )
            order_row["snapshot"] = snap
            return {
                "ok": True,
                "order": order_row,
                "invoice": invoice_obj,
                "reservations": reservations,
            }
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 5. Orders (Fixed, Free, Trial w/ 1-per-ASN & Deferred Trial Clock)
    # ------------------------------------------------------------------

    @r.post("/commerce/orders")
    def create_order(
        payload: OrderCreateIn,
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(payload.tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])
            urow, verified_asns = _resolve_user_asns(conn, uid)

            asn = int(payload.asn or (verified_asns[0] if verified_asns else 0))
            if not _is_admin(user):
                allowed_asns = set(verified_asns)
                if urow.get("active_asn"):
                    try:
                        active_val = int(urow["active_asn"])
                        if active_val > 0:
                            allowed_asns.add(active_val)
                    except (TypeError, ValueError):
                        pass
                if (payload.asn is not None or asn > 0) and asn not in allowed_asns:
                    raise HTTPException(403, f"AS{asn} is not verified on your account.")

            prow = conn.execute(
                "SELECT * FROM catalog_products WHERE id = ? AND tenant_id = ?",
                (int(payload.product_id), tid),
            ).fetchone()
            if not prow or not int(prow["is_active"]):
                raise HTTPException(404, "Catalog product not found or inactive in this tenant.")
            product = dict(prow)

            if not int(product["supported_technically"]):
                raise HTTPException(400, "This product is marked as not technically supported at this location.")

            pmodel = product["pricing_model"]
            if pmodel == "quote":
                raise HTTPException(400, "This product requires a custom quote. Please submit a quote request first.")

            if pmodel == "trial" and asn <= 0:
                raise HTTPException(400, "A valid ASN is required to claim a trial package (1 trial per ASN).")

            member = _lookup_member_for_asn(conn, asn)
            buyer_snap = _build_buyer_snapshot(urow, member, asn)
            snap = _build_product_snapshot(product)

            # Free & Trial still enforce existing-access eligibility and contract rules!
            eligibility_ok = True
            if int(product["requires_existing_access"]):
                if not _has_existing_physical_access(conn, tid, uid, asn):
                    if not _is_admin(user):
                        raise HTTPException(400, "This product requires an existing active physical IX access port.")
                    eligibility_ok = False

            requires_contract = bool(int(product["requires_contract"]))
            contract_ok = (not requires_contract) or check_member_contract_approved(conn, uid, asn)

            tax_bps = int(product["tax_rate_bps"])
            if pmodel in ("free", "trial"):
                setup_m = 0
                rec_m = 0
                subtotal_m = 0
                tax_m = 0
                total_m = 0
            else:
                setup_m = int(product["setup_fee_minor"])
                rec_m = int(product["recurring_fee_minor"])
                subtotal_m = setup_m + rec_m
                tax_m = compute_tax_minor(setup_m, tax_bps) + compute_tax_minor(rec_m, tax_bps)
                total_m = subtotal_m + tax_m

            # Determine initial order state:
            # - Free skips payment step ONLY, still enforces contract!
            # - Trial requires NO card by default, still enforces contract, and trial clock does NOT start until delivery!
            if not contract_ok:
                order_status = "pending_contract"
            elif pmodel in ("free", "trial") or total_m == 0:
                order_status = "provisioning_queued"
            else:
                order_status = "awaiting_payment"

            now = utc_now_iso()
            ord_num = next_doc_number("ORD", tid)
            pop_name = (payload.pop_name or product.get("pop_name") or "").strip()

            conn.execute("BEGIN IMMEDIATE")
            try:
                cur_o = conn.execute(
                    """INSERT INTO orders (
                        tenant_id, order_number, user_id, member_id, asn, product_id, quote_id,
                        pricing_model, snapshot_json, pop_name, vlan_id, ipv4_address, ipv6_address,
                        switch_port, setup_fee_minor, recurring_fee_minor, subtotal_minor, tax_minor,
                        total_minor, currency, billing_cycle, order_status, contract_verified,
                        eligibility_verified, trial_ends_at, trial_delivered_at,
                        trial_auto_upgrade_consent, reservation_id, created_at, updated_at
                    ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', '', ?, NULL, ?, ?)""",
                    (
                        tid,
                        ord_num,
                        uid,
                        int(member["id"]) if member else None,
                        asn,
                        int(product["id"]),
                        pmodel,
                        json.dumps(snap, ensure_ascii=False),
                        pop_name,
                        payload.vlan_id,
                        payload.ipv4_address.strip(),
                        payload.ipv6_address.strip().lower(),
                        payload.switch_port.strip(),
                        setup_m,
                        rec_m,
                        subtotal_m,
                        tax_m,
                        total_m,
                        product["currency"],
                        product["billing_cycle"],
                        order_status,
                        1 if contract_ok else 0,
                        1 if eligibility_ok else 0,
                        1 if payload.trial_auto_upgrade_consent else 0,
                        now,
                        now,
                    ),
                )
                order_id = int(cur_o.lastrowid)

                # Enforce strictly 1 trial per ASN per tenant via UNIQUE(tenant_id, asn)
                if pmodel == "trial":
                    try:
                        conn.execute(
                            """INSERT INTO asn_trial_claims (tenant_id, asn, order_id, subscription_id, claimed_at)
                               VALUES (?, ?, ?, NULL, ?)""",
                            (tid, asn, order_id, now),
                        )
                    except sqlite3.IntegrityError:
                        raise HTTPException(
                            status_code=409,
                            detail=f"AS{asn} has already claimed a trial with this exchange tenant. Limit is strictly 1 trial per ASN.",
                        )

                # Atomic stock + VLAN/IPv4/IPv6/port reservation
                reservations = reserve_order_resources_atomic(
                    conn,
                    tenant_id=tid,
                    order_id=order_id,
                    product=product,
                    pop_name=pop_name,
                    vlan_id=payload.vlan_id,
                    ipv4_address=payload.ipv4_address,
                    ipv6_address=payload.ipv6_address,
                    switch_port=payload.switch_port,
                    manage_transaction=False,
                )
                primary_res_id = reservations[0]["id"] if reservations else None
                if primary_res_id is not None:
                    conn.execute("UPDATE orders SET reservation_id = ? WHERE id = ?", (primary_res_id, order_id))

                order_row = dict(conn.execute("SELECT * FROM orders WHERE id = ?", (order_id,)).fetchone())
                invoice_obj = None
                if pmodel == "fixed" and total_m > 0:
                    invoice_obj = create_invoice_for_order(conn, tenant, order_row, snap, buyer_snap)

                conn.commit()
            except Exception:
                conn.rollback()
                raise

            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "commerce.order.create",
                "order",
                str(order_id),
                f"Created {pmodel} order {ord_num} for SKU {product['sku']} (AS{asn}, status={order_status})",
            )
            order_row["snapshot"] = snap
            return {
                "ok": True,
                "order": order_row,
                "invoice": invoice_obj,
                "reservations": reservations,
            }
        finally:
            conn.close()

    @r.get("/commerce/orders")
    def member_workspace_orders(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        scope: str = Query(default="mine", pattern="^(mine|all)$"),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        """Unified member commerce workspace: orders, quotes, invoices, payments, subscriptions & contract status."""
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])
            _, verified_asns = _resolve_user_asns(conn, uid)
            primary_asn = verified_asns[0] if verified_asns else 0

            expire_stale_reservations(conn, tenant_id=tid)
            _expire_stale_quotes(conn, tid)
            conn.commit()

            view_all = _is_admin(user) and scope == "all"
            if view_all:
                ord_rows = conn.execute("SELECT * FROM orders WHERE tenant_id = ? ORDER BY id DESC", (tid,)).fetchall()
                q_rows = conn.execute("SELECT * FROM quotes WHERE tenant_id = ? ORDER BY id DESC", (tid,)).fetchall()
                inv_rows = conn.execute("SELECT * FROM invoices WHERE tenant_id = ? ORDER BY id DESC", (tid,)).fetchall()
                pay_rows = conn.execute("SELECT * FROM payments WHERE tenant_id = ? ORDER BY id DESC", (tid,)).fetchall()
                sub_rows = conn.execute("SELECT * FROM service_subscriptions WHERE tenant_id = ? ORDER BY id DESC", (tid,)).fetchall()
            else:
                ord_rows = conn.execute(
                    "SELECT * FROM orders WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC",
                    (tid, uid),
                ).fetchall()
                q_rows = conn.execute(
                    "SELECT * FROM quotes WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC",
                    (tid, uid),
                ).fetchall()
                inv_rows = conn.execute(
                    "SELECT * FROM invoices WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC",
                    (tid, uid),
                ).fetchall()
                pay_rows = conn.execute(
                    """SELECT p.* FROM payments p
                       LEFT JOIN invoices i ON i.id = p.invoice_id
                       LEFT JOIN orders o ON o.id = p.order_id
                       WHERE p.tenant_id = ? AND (i.user_id = ? OR o.user_id = ?)
                       ORDER BY p.id DESC""",
                    (tid, uid, uid),
                ).fetchall()
                sub_rows = conn.execute(
                    "SELECT * FROM service_subscriptions WHERE tenant_id = ? AND user_id = ? ORDER BY id DESC",
                    (tid, uid),
                ).fetchall()

            orders = []
            for r_ord in ord_rows:
                d = dict(r_ord)
                d["snapshot"] = _json_loads_safe(d.get("snapshot_json"), {})
                orders.append(d)

            quotes = []
            for r_q in q_rows:
                d = dict(r_q)
                d["snapshot"] = _json_loads_safe(d.get("snapshot_json"), {})
                quotes.append(d)

            invoices = [_serialize_invoice(conn, dict(r_i)) for r_i in inv_rows]
            payments = [dict(r_p) for r_p in pay_rows]
            subscriptions = [dict(r_s) for r_s in sub_rows]

            return {
                "tenant": _serialize_tenant(tenant),
                "orders": orders,
                "quotes": quotes,
                "invoices": invoices,
                "payments": payments,
                "subscriptions": subscriptions,
                "contract_status": {
                    "asn": primary_asn,
                    "approved": check_member_contract_approved(conn, uid, primary_asn),
                },
            }
        finally:
            conn.close()

    @r.post("/commerce/orders/{order_id}/verify-contract")
    def verify_order_contract(
        order_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])

            oraw = conn.execute(
                "SELECT * FROM orders WHERE id = ? AND tenant_id = ?",
                (int(order_id), tid),
            ).fetchone()
            if not oraw:
                raise HTTPException(404, f"Order {order_id} not found in tenant {tid}.")
            order = dict(oraw)
            if not _is_admin(user) and int(order["user_id"]) != uid:
                raise HTTPException(403, "You do not have permission to verify this order.")

            if order["order_status"] in ("cancelled", "failed"):
                raise HTTPException(400, f"Cannot verify contract for order in '{order['order_status']}' state.")

            approved = check_member_contract_approved(conn, int(order["user_id"]), int(order["asn"] or 0))
            if not approved and not _is_admin(user):
                raise HTTPException(
                    400,
                    "No approved Interconnection Agreement found for your account/ASN. Please complete and submit your contract first.",
                )

            now = utc_now_iso()
            next_status = order["order_status"]
            if next_status == "pending_contract":
                if order["pricing_model"] in ("free", "trial") or int(order["total_minor"]) == 0:
                    next_status = "provisioning_queued"
                else:
                    next_status = "awaiting_payment"

            conn.execute(
                """UPDATE orders
                   SET contract_verified = 1, order_status = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (next_status, now, int(order_id), tid),
            )
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "commerce.order.verify_contract",
                "order",
                str(order_id),
                f"Verified contract on order {order['order_number']} -> status={next_status}",
            )
            conn.commit()

            updated = dict(conn.execute("SELECT * FROM orders WHERE id = ?", (int(order_id),)).fetchone())
            updated["snapshot"] = _json_loads_safe(updated.get("snapshot_json"), {})
            return {"ok": True, "order": updated}
        finally:
            conn.close()

    @r.post("/commerce/orders/{order_id}/cancel")
    def cancel_order(
        order_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            uid = int(user["sub"])

            oraw = conn.execute(
                "SELECT * FROM orders WHERE id = ? AND tenant_id = ?",
                (int(order_id), tid),
            ).fetchone()
            if not oraw:
                raise HTTPException(404, f"Order {order_id} not found in tenant {tid}.")
            order = dict(oraw)
            if not _is_admin(user) and int(order["user_id"]) != uid:
                raise HTTPException(403, "You do not have permission to cancel this order.")
            if order["order_status"] == "cancelled":
                raise HTTPException(409, "Order is already cancelled.")
            if order["order_status"] == "active" and not _is_admin(user):
                raise HTTPException(400, "Active orders must be cancelled through exchange administration or subscription management.")

            now = utc_now_iso()
            conn.execute("BEGIN IMMEDIATE")
            try:
                released_count = release_reservation(conn, tenant_id=tid, order_id=int(order_id))
                conn.execute(
                    "UPDATE orders SET order_status = 'cancelled', updated_at = ? WHERE id = ? AND tenant_id = ?",
                    (now, int(order_id), tid),
                )
                conn.execute(
                    """UPDATE invoices
                       SET status = 'void', updated_at = ?
                       WHERE order_id = ? AND tenant_id = ? AND status IN ('draft', 'open') AND paid_minor = 0""",
                    (now, int(order_id), tid),
                )
                # Release ASN trial claim only if the trial was never delivered
                if order["pricing_model"] == "trial" and not (order.get("trial_delivered_at") or "").strip():
                    conn.execute(
                        "DELETE FROM asn_trial_claims WHERE tenant_id = ? AND order_id = ?",
                        (tid, int(order_id)),
                    )
                conn.commit()
            except Exception:
                conn.rollback()
                raise

            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "commerce.order.cancel",
                "order",
                str(order_id),
                f"Cancelled order {order['order_number']} (released {released_count} reservations)",
            )
            updated = dict(conn.execute("SELECT * FROM orders WHERE id = ?", (int(order_id),)).fetchone())
            return {"ok": True, "order": updated, "reservations_released": released_count}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 6. Invoices, e-Document Reference & Distinct PDFs
    # ------------------------------------------------------------------

    @r.get("/commerce/invoices")
    def list_invoices(
        tenant_id: Optional[int] = Query(default=None, ge=1),
        status: Optional[str] = Query(default=None),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            clauses = ["tenant_id = ?"]
            params: list[Any] = [tid]
            if not _is_admin(user):
                clauses.append("user_id = ?")
                params.append(int(user["sub"]))
            if status:
                clauses.append("status = ?")
                params.append(status)

            rows = conn.execute(
                f"SELECT * FROM invoices WHERE {' AND '.join(clauses)} ORDER BY id DESC",
                params,
            ).fetchall()
            return {
                "tenant": _serialize_tenant(tenant),
                "invoices": [_serialize_invoice(conn, dict(r_inv)) for r_inv in rows],
            }
        finally:
            conn.close()

    @r.get("/commerce/invoices/{invoice_id}")
    def get_invoice_detail(
        invoice_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            row = conn.execute(
                "SELECT * FROM invoices WHERE id = ? AND tenant_id = ?",
                (int(invoice_id), tid),
            ).fetchone()
            if not row:
                raise HTTPException(404, f"Invoice {invoice_id} not found in tenant {tid}.")
            inv = dict(row)
            if not _is_admin(user) and int(inv["user_id"]) != int(user["sub"]):
                raise HTTPException(403, "You do not have permission to view this invoice.")

            serialized = _serialize_invoice(conn, inv)
            serialized["payments"] = [
                dict(p)
                for p in conn.execute(
                    "SELECT * FROM payments WHERE tenant_id = ? AND invoice_id = ? ORDER BY id DESC",
                    (tid, int(invoice_id)),
                ).fetchall()
            ]
            return {"tenant": _serialize_tenant(tenant), "invoice": serialized}
        finally:
            conn.close()

    @r.get("/commerce/invoices/{invoice_id}/pdf")
    def download_invoice_pdf(
        invoice_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            row = conn.execute(
                "SELECT * FROM invoices WHERE id = ? AND tenant_id = ?",
                (int(invoice_id), tid),
            ).fetchone()
            if not row:
                raise HTTPException(404, f"Invoice {invoice_id} not found in tenant {tid}.")
            inv = dict(row)
            if not _is_admin(user) and int(inv["user_id"]) != int(user["sub"]):
                raise HTTPException(403, "You do not have permission to download this invoice.")

            lines = [
                dict(ln)
                for ln in conn.execute(
                    "SELECT * FROM invoice_lines WHERE invoice_id = ? ORDER BY id ASC",
                    (int(invoice_id),),
                ).fetchall()
            ]
            s = get_settings_dict(conn)
            pdf_bytes = generate_internal_invoice_pdf(inv, lines, tenant, s)
            safe_num = re.sub(r"[^A-Za-z0-9._-]+", "-", inv["invoice_number"]) or f"INV-{invoice_id}"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f'inline; filename="{safe_num}-internal.pdf"',
                    "X-Document-Classification": str(inv.get("doc_classification") or "internal_proforma"),
                },
            )
        finally:
            conn.close()

    @r.get("/commerce/payments/{payment_id}/receipt-pdf")
    def download_payment_receipt_pdf(
        payment_id: int,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            disabled_resp = check_commerce_disabled_response(conn)
            if disabled_resp is not None:
                return disabled_resp

            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            prow = conn.execute(
                "SELECT * FROM payments WHERE id = ? AND tenant_id = ?",
                (int(payment_id), tid),
            ).fetchone()
            if not prow:
                raise HTTPException(404, f"Payment {payment_id} not found in tenant {tid}.")
            payment = dict(prow)

            inv = None
            if payment.get("invoice_id"):
                irow = conn.execute(
                    "SELECT * FROM invoices WHERE id = ? AND tenant_id = ?",
                    (int(payment["invoice_id"]), tid),
                ).fetchone()
                if irow:
                    inv = dict(irow)

            if not _is_admin(user):
                owner_uid = int(inv["user_id"]) if inv else None
                if owner_uid is None and payment.get("order_id"):
                    orow = conn.execute(
                        "SELECT user_id FROM orders WHERE id = ? AND tenant_id = ?",
                        (int(payment["order_id"]), tid),
                    ).fetchone()
                    owner_uid = int(orow["user_id"]) if orow else None
                if owner_uid != int(user["sub"]):
                    raise HTTPException(403, "You do not have permission to download this payment receipt.")

            if inv is None:
                inv = {
                    "id": 0,
                    "invoice_number": "UNLINKED",
                    "currency": payment.get("currency", "EUR"),
                    "seller_snapshot_json": json.dumps(_build_seller_snapshot(tenant)),
                    "buyer_snapshot_json": "{}",
                    "asn": 0,
                }

            s = get_settings_dict(conn)
            pdf_bytes = generate_payment_receipt_pdf(payment, inv, tenant, s)
            fname = f"RECEIPT-T{tid}-P{int(payment_id)}.pdf"
            return StreamingResponse(
                io.BytesIO(pdf_bytes),
                media_type="application/pdf",
                headers={
                    "Content-Disposition": f'inline; filename="{fname}"',
                    "X-Document-Classification": "payment_receipt",
                },
            )
        finally:
            conn.close()

    @r.put("/admin/commerce/invoices/{invoice_id}/e-document")
    def admin_update_invoice_edocument(
        invoice_id: int,
        payload: EDocumentUpdateIn,
        tenant_id: Optional[int] = Query(default=None, ge=1),
        x_tenant_id: Optional[str] = Header(default=None, alias="X-Tenant-Id"),
        admin=Depends(require_admin),
    ):
        """Record external authorized statutory e-Fatura / e-Arsiv reference separately from OpenIX internal proforma."""
        conn = get_conn()
        try:
            tenant = resolve_tenant(conn, tenant_id=_effective_tenant_id(tenant_id, x_tenant_id))
            tid = int(tenant["id"])
            row = conn.execute(
                "SELECT * FROM invoices WHERE id = ? AND tenant_id = ?",
                (int(invoice_id), tid),
            ).fetchone()
            if not row:
                raise HTTPException(404, f"Invoice {invoice_id} not found in tenant {tid}.")

            if payload.e_document_status == "issued" and not payload.e_document_ref.strip():
                raise HTTPException(400, "e_document_ref is required when marking e_document_status as 'issued'.")

            now = utc_now_iso()
            conn.execute(
                """UPDATE invoices
                   SET e_document_status = ?, e_document_ref = ?, updated_at = ?
                   WHERE id = ? AND tenant_id = ?""",
                (payload.e_document_status, payload.e_document_ref.strip(), now, int(invoice_id), tid),
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "commerce.invoice.e_document",
                "invoice",
                str(invoice_id),
                f"Updated statutory e-Document metadata: status={payload.e_document_status}, ref={payload.e_document_ref.strip()}",
            )
            conn.commit()
            updated = dict(conn.execute("SELECT * FROM invoices WHERE id = ?", (int(invoice_id),)).fetchone())
            return {"ok": True, "invoice": _serialize_invoice(conn, updated)}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # 7. Isolated Demo Seeder & Reset (Admin — accessible even when OFF)
    # ------------------------------------------------------------------

    @r.post("/admin/commerce/demo/seed")
    def admin_seed_demo(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            return seed_isolated_demo(conn, admin.get("email", "admin"))
        finally:
            conn.close()

    @r.post("/admin/commerce/demo/reset")
    def admin_reset_demo(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            return reset_isolated_demo(conn, admin.get("email", "admin"))
        finally:
            conn.close()

    return r
