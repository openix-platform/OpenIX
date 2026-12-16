#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Stage 3 — Isolated IX Delivery, Separate IPv4/IPv6 Quality Testing & Deduplicated Ticket Escalation.

Integrates natively with `commerce_core.py` unified tables in `openix.db`:
- `merchant_tenants`, `catalog_products`, `orders`, `inventory_reservations`,
  `service_subscriptions`, `invoices`, `payments`, `provisioning_jobs`, `quality_test_runs`
- Extends existing `tickets`, `ticket_messages`, `members`, `switches`, `contract_submissions`, `notifications`

Strict Automation Boundaries:
- Automated provisioning ONLY for `ix_vlan` (on pre-approved existing access) & `capacity_upgrade`:
  5 pre-flight gates + idempotent `provisioning_jobs` + `SimulatedLabAdapter` default + `config_diff` +
  `rollback_plan_json` + automatic rollback on partial failure.
- `ix_port` (new physical port): Automated Work Order + LOA PDF task (`job_type='physical_port_loa'`,
  `status='waiting_manual'`). NEVER activates service or starts trial clock until admin confirms physical
  cross-connect & link up via `POST /api/v1/admin/commerce/provisioning/{job_id}/confirm-cross-connect`.
- `ip_transit`: Sales & billing in OpenIX; technical provisioning strictly `job_type='manual_transit'`,
  `status='waiting_manual'` for NOC engineers.
"""
from __future__ import annotations

import datetime
import hashlib
import json
import os
import sqlite3
from abc import ABC, abstractmethod
from typing import Any, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from commerce_core import ensure_commerce_schema
from database import get_conn, get_settings_dict, record_audit
from notifier import emit_notification

try:
    from config_gen import generate_config as _generate_vendor_config
except Exception:
    _generate_vendor_config = None


NOT_CONFIGURED_LABEL = "Not Configured (No SLA Claimed)"

AUTOMATED_SERVICE_TYPES = {"ix_vlan", "capacity_upgrade"}
PHYSICAL_PORT_TYPES = {"ix_port"}
MANUAL_TRANSIT_TYPES = {"ip_transit"}


# ---------------------------------------------------------------------------
# Internal Helpers
# ---------------------------------------------------------------------------
def _utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso(dt: Optional[datetime.datetime] = None) -> str:
    return (dt or _utc_now()).strftime("%Y-%m-%dT%H:%M:%SZ")


def _parse_utc(raw: Any) -> Optional[datetime.datetime]:
    if not raw:
        return None
    if isinstance(raw, datetime.datetime):
        return raw if raw.tzinfo else raw.replace(tzinfo=datetime.timezone.utc)
    text = str(raw).strip()
    if not text:
        return None
    try:
        if text.endswith("Z"):
            text = text[:-1] + "+00:00"
        dt = datetime.datetime.fromisoformat(text)
        return dt if dt.tzinfo else dt.replace(tzinfo=datetime.timezone.utc)
    except Exception:
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%d"):
            try:
                return datetime.datetime.strptime(text[:19], fmt).replace(tzinfo=datetime.timezone.utc)
            except Exception:
                continue
    return None


def _jloads(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    try:
        val = json.loads(str(raw))
        return val if val is not None else default
    except Exception:
        return default


def _jdumps(val: Any) -> str:
    return json.dumps(val, ensure_ascii=False, sort_keys=True)


def _table_exists(conn: sqlite3.Connection, table: str) -> bool:
    return (
        conn.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?", (table,)).fetchone()
        is not None
    )


def _row_get(row: Any, *keys: str, default: Any = None) -> Any:
    if row is None:
        return default
    d = dict(row) if not isinstance(row, dict) else row
    for k in keys:
        if k in d and d[k] is not None and d[k] != "":
            return d[k]
    return default


# ---------------------------------------------------------------------------
# Schema Initialization (Extends commerce_core Unified Tables)
# ---------------------------------------------------------------------------
def ensure_provisioning_schema(conn: Optional[sqlite3.Connection] = None) -> None:
    """Ensure unified commerce tables + configurable `quality_thresholds` table exist."""
    own = conn is None
    if own:
        conn = get_conn()
    try:
        ensure_commerce_schema(conn)
        if not own and _table_exists(conn, "quality_thresholds"):
            return
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS quality_thresholds (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                tenant_id INTEGER NOT NULL DEFAULT 1,
                pop_id TEXT NOT NULL DEFAULT '*',
                package_id TEXT NOT NULL DEFAULT '*',
                mtu_min INTEGER DEFAULT NULL,
                max_latency_ms REAL DEFAULT NULL,
                max_loss_pct REAL DEFAULT NULL,
                expect_ipv4 INTEGER DEFAULT NULL,
                expect_ipv6 INTEGER DEFAULT NULL,
                expect_bgp_v4 INTEGER DEFAULT NULL,
                expect_bgp_v6 INTEGER DEFAULT NULL,
                member_announces_routes INTEGER DEFAULT NULL,
                updated_at TEXT NOT NULL,
                UNIQUE(tenant_id, pop_id, package_id)
            );
            """
        )
        if own:
            conn.commit()
    finally:
        if own:
            conn.close()


# ---------------------------------------------------------------------------
# Switch & Route Server Adapter Abstraction (Default: SimulatedLabAdapter)
# ---------------------------------------------------------------------------
class SwitchRouteServerAdapter(ABC):
    """Abstract adapter for isolated single-member switch VLAN/capacity & Route Server BGP operations."""

    adapter_mode: str = "simulated"

    @abstractmethod
    def build_plan(self, context: dict[str, Any]) -> tuple[dict[str, Any], str, dict[str, Any]]:
        """Return (plan_dict, config_diff_text, rollback_plan_dict)."""

    @abstractmethod
    def apply_switch_step(self, plan: dict[str, Any]) -> dict[str, Any]:
        """Apply single-member switch VLAN or port rate-limit change."""

    @abstractmethod
    def apply_route_server_step(self, plan: dict[str, Any]) -> dict[str, Any]:
        """Apply single-member Route Server BGP peer configuration."""

    @abstractmethod
    def verify_oper_state(self, plan: dict[str, Any]) -> dict[str, Any]:
        """Verify switch VLAN and Route Server peer state after provisioning."""

    @abstractmethod
    def rollback(self, rollback_plan: dict[str, Any]) -> dict[str, Any]:
        """Execute atomic rollback of any previously applied step."""

    @abstractmethod
    def suspend_service(self, context: dict[str, Any]) -> dict[str, Any]:
        """Admin-suspend ONLY a single isolated member VLAN/BGP session (preserves resources)."""

    @abstractmethod
    def reactivate_service(self, context: dict[str, Any]) -> dict[str, Any]:
        """Restore a previously suspended isolated member VLAN/BGP session."""

    @abstractmethod
    def deprovision_service(self, context: dict[str, Any]) -> dict[str, Any]:
        """Remove an exclusively owned member ix_vlan & Route Server session."""

    @abstractmethod
    def collect_quality_telemetry(
        self,
        context: dict[str, Any],
        telemetry_override: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Collect independent IPv4 and IPv6 operational telemetry for a subscription."""


class SimulatedLabAdapter(SwitchRouteServerAdapter):
    """Safe default lab/demo adapter — NEVER touches live production switches or BGP daemons."""

    adapter_mode: str = "simulated"

    def build_plan(self, context: dict[str, Any]) -> tuple[dict[str, Any], str, dict[str, Any]]:
        job_type = context.get("job_type") or "ix_vlan_auto"
        asn = int(context.get("asn") or 0)
        vlan_id = int(context.get("vlan_id") or 100)
        switch_name = str(context.get("switch_name") or "sim-sw-01")
        port_name = str(context.get("port_name") or "sfp-sfpplus1")
        speed_mbps = int(context.get("speed_mbps") or 1000)
        prev_speed_mbps = int(context.get("previous_speed_mbps") or speed_mbps)
        ipv4 = str(context.get("ipv4") or "")
        ipv6 = str(context.get("ipv6") or "")
        max_v4 = int(context.get("max_prefix_v4") or 500)
        max_v6 = int(context.get("max_prefix_v6") or 100)
        pop_name = str(context.get("pop_name") or "LAB-POP-1")
        sub_id = context.get("subscription_id")

        steps = []
        diff_lines = [
            f"# SimulatedLabAdapter Config Diff (adapter_mode=simulated, pop={pop_name})",
            f"# Target: subscription_id={sub_id} AS{asn} switch={switch_name} port={port_name}",
        ]
        rollback_steps = []

        if job_type == "capacity_upgrade_auto":
            steps.append(
                {
                    "step": "switch_capacity_update",
                    "target_switch": switch_name,
                    "port": port_name,
                    "vlan_id": vlan_id,
                    "from_speed_mbps": prev_speed_mbps,
                    "to_speed_mbps": speed_mbps,
                }
            )
            diff_lines.extend(
                [
                    f"--- switch:{switch_name}/{port_name} (before)",
                    f"+++ switch:{switch_name}/{port_name} (after)",
                    f"- service-rate-limit-mbps {prev_speed_mbps}",
                    f"+ service-rate-limit-mbps {speed_mbps}",
                ]
            )
            rollback_steps.append(
                {
                    "step": "revert_switch_capacity",
                    "target_switch": switch_name,
                    "port": port_name,
                    "vlan_id": vlan_id,
                    "restore_speed_mbps": prev_speed_mbps,
                }
            )
        else:
            steps.append(
                {
                    "step": "switch_vlan_attach",
                    "target_switch": switch_name,
                    "port": port_name,
                    "vlan_id": vlan_id,
                    "speed_mbps": speed_mbps,
                    "isolation_mode": "member_vlan_only",
                }
            )
            diff_lines.extend(
                [
                    f"--- switch:{switch_name}/{port_name}",
                    f"+++ switch:{switch_name}/{port_name}",
                    f"+ /interface bridge vlan add vlan-ids={vlan_id} tagged={port_name} comment=SVC-{sub_id}-AS{asn}",
                    f"+ /interface ethernet set {port_name} bandwidth={speed_mbps}M/{speed_mbps}M",
                ]
            )
            rollback_steps.append(
                {
                    "step": "detach_switch_vlan",
                    "target_switch": switch_name,
                    "port": port_name,
                    "vlan_id": vlan_id,
                }
            )

        rs_peers = []
        if ipv4:
            rs_peers.append({"family": "ipv4", "neighbor": ipv4, "asn": asn, "max_prefix": max_v4})
            diff_lines.append(f"+ bird2: protocol bgp pb_as{asn}_v4 {{ neighbor {ipv4} as {asn}; import limit {max_v4}; }}")
        if ipv6:
            rs_peers.append({"family": "ipv6", "neighbor": ipv6, "asn": asn, "max_prefix": max_v6})
            diff_lines.append(f"+ bird2: protocol bgp pb_as{asn}_v6 {{ neighbor {ipv6} as {asn}; import limit {max_v6}; }}")

        if rs_peers:
            steps.append({"step": "route_server_peer_provision", "peers": rs_peers})
            rollback_steps.append({"step": "route_server_peer_remove", "peers": rs_peers})

        plan = {
            "adapter_mode": self.adapter_mode,
            "job_type": job_type,
            "subscription_id": sub_id,
            "asn": asn,
            "switch_name": switch_name,
            "port_name": port_name,
            "vlan_id": vlan_id,
            "speed_mbps": speed_mbps,
            "ipv4": ipv4,
            "ipv6": ipv6,
            "steps": steps,
            "simulate_fail_step": context.get("simulate_fail_step"),
            "simulate_rollback_fail": bool(context.get("simulate_rollback_fail", False)),
        }
        rollback_plan = {
            "adapter_mode": self.adapter_mode,
            "subscription_id": sub_id,
            "asn": asn,
            "steps": list(reversed(rollback_steps)),
            "simulate_rollback_fail": bool(context.get("simulate_rollback_fail", False)),
        }
        return plan, "\n".join(diff_lines) + "\n", rollback_plan

    def apply_switch_step(self, plan: dict[str, Any]) -> dict[str, Any]:
        if plan.get("simulate_fail_step") == "switch":
            raise RuntimeError("Simulated switch configuration failure on lab adapter.")
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "step": "switch",
            "switch_name": plan.get("switch_name"),
            "port_name": plan.get("port_name"),
            "vlan_id": plan.get("vlan_id"),
            "speed_mbps": plan.get("speed_mbps"),
            "applied_at": _utc_iso(),
        }

    def apply_route_server_step(self, plan: dict[str, Any]) -> dict[str, Any]:
        if plan.get("simulate_fail_step") == "route_server":
            raise RuntimeError("Simulated Route Server reload failure on lab adapter.")
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "step": "route_server",
            "asn": plan.get("asn"),
            "ipv4": plan.get("ipv4"),
            "ipv6": plan.get("ipv6"),
            "applied_at": _utc_iso(),
        }

    def verify_oper_state(self, plan: dict[str, Any]) -> dict[str, Any]:
        if plan.get("simulate_fail_step") == "verify":
            raise RuntimeError("Simulated post-provisioning operational verification failure.")
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "step": "verify",
            "vlan_oper_up": True,
            "rs_config_valid": True,
            "verified_at": _utc_iso(),
        }

    def rollback(self, rollback_plan: dict[str, Any]) -> dict[str, Any]:
        if rollback_plan.get("simulate_rollback_fail"):
            return {
                "ok": False,
                "adapter_mode": self.adapter_mode,
                "error": "Simulated rollback verification error; manual NOC intervention required.",
                "rolled_back_at": _utc_iso(),
            }
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "reverted_steps": [s.get("step") for s in (rollback_plan.get("steps") or [])],
            "rolled_back_at": _utc_iso(),
        }

    def suspend_service(self, context: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "action": "admin_suspend_isolated_vlan",
            "subscription_id": context.get("subscription_id"),
            "vlan_id": context.get("vlan_id"),
            "port_name": context.get("port_name"),
            "resources_preserved": True,
            "executed_at": _utc_iso(),
        }

    def reactivate_service(self, context: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "action": "admin_unsuspend_isolated_vlan",
            "subscription_id": context.get("subscription_id"),
            "vlan_id": context.get("vlan_id"),
            "port_name": context.get("port_name"),
            "resources_preserved": True,
            "executed_at": _utc_iso(),
        }

    def deprovision_service(self, context: dict[str, Any]) -> dict[str, Any]:
        return {
            "ok": True,
            "adapter_mode": self.adapter_mode,
            "action": "deprovision_isolated_vlan",
            "subscription_id": context.get("subscription_id"),
            "vlan_id": context.get("vlan_id"),
            "port_name": context.get("port_name"),
            "executed_at": _utc_iso(),
        }

    def collect_quality_telemetry(
        self,
        context: dict[str, Any],
        telemetry_override: Optional[dict[str, Any]] = None,
    ) -> dict[str, Any]:
        """Generate deterministic simulated IPv4 & IPv6 telemetry with optional lab override."""
        asn = int(context.get("asn") or 0)
        vlan_id = int(context.get("vlan_id") or 100)
        ipv4 = str(context.get("ipv4") or "")
        ipv6 = str(context.get("ipv6") or "")
        mac = str(context.get("mac_address") or "52:54:00:ab:cd:01")
        service_status = str(context.get("service_status") or "active").lower()
        is_up = service_status == "active"

        seed = int(hashlib.sha256(f"{asn}:{vlan_id}".encode("utf-8")).hexdigest()[:6], 16)
        base_lat = round(0.4 + (seed % 18) * 0.1, 2)

        default_v4 = {
            "configured": bool(ipv4),
            "port_vlan_up": is_up,
            "switch_admin_state": "up" if is_up else "admin_down",
            "vlan_id": vlan_id,
            "arp_resolved": bool(ipv4) and is_up,
            "mac_address": mac if (ipv4 and is_up) else "",
            "neighbor_ip": ipv4,
            "measured_mtu": 1500 if is_up else 0,
            "latency_ms": base_lat if (ipv4 and is_up) else None,
            "packet_loss_pct": 0.0 if (ipv4 and is_up) else 100.0,
            "bgp_state": "Established" if (ipv4 and is_up) else "Idle",
            "peer_asn": asn,
            "route_count": 4 if (ipv4 and is_up) else 0,
            "rs_daemon_up": True,
        }
        default_v6 = {
            "configured": bool(ipv6),
            "port_vlan_up": is_up,
            "switch_admin_state": "up" if is_up else "admin_down",
            "vlan_id": vlan_id,
            "nd_resolved": bool(ipv6) and is_up,
            "mac_address": mac if (ipv6 and is_up) else "",
            "neighbor_ip": ipv6,
            "measured_mtu": 1500 if is_up else 0,
            "latency_ms": round(base_lat + 0.05, 2) if (ipv6 and is_up) else None,
            "packet_loss_pct": 0.0 if (ipv6 and is_up) else 100.0,
            "bgp_state": "Established" if (ipv6 and is_up) else "Idle",
            "peer_asn": asn,
            "route_count": 2 if (ipv6 and is_up) else 0,
            "rs_daemon_up": True,
        }

        if telemetry_override:
            if isinstance(telemetry_override.get("ipv4"), dict):
                default_v4.update(telemetry_override["ipv4"])
            if isinstance(telemetry_override.get("ipv6"), dict):
                default_v6.update(telemetry_override["ipv6"])

        return {
            "adapter_mode": self.adapter_mode,
            "collected_at": _utc_iso(),
            "ipv4": default_v4,
            "ipv6": default_v6,
        }


def get_adapter(conn: Optional[sqlite3.Connection] = None, force_mode: Optional[str] = None) -> SwitchRouteServerAdapter:
    """Resolve adapter. Defaults strictly to SimulatedLabAdapter (`adapter_mode='simulated'`)."""
    requested = (force_mode or "").strip().lower()
    if not requested and conn is not None:
        try:
            s = get_settings_dict(conn)
            requested = str(s.get("provisioning_adapter_mode") or "simulated").strip().lower()
        except Exception:
            requested = "simulated"
    if requested == "live" and os.environ.get("OPENIX_ALLOW_LIVE_PROVISIONING") == "1":
        raise RuntimeError(
            "Live provisioning driver requested but no site-specific live switch/BGP plugin is registered. "
            "Keep adapter_mode='simulated' or register a verified site plugin."
        )
    return SimulatedLabAdapter()


# ---------------------------------------------------------------------------
# Context Loaders (Aligned Directly to commerce_core.py Unified Schema)
# ---------------------------------------------------------------------------
def _ensure_subscription_for_order(
    conn: sqlite3.Connection,
    order: dict[str, Any],
    product: dict[str, Any],
    service_type: str,
) -> dict[str, Any]:
    """Return existing `service_subscriptions` row for `order_id`, or create one in `pending_delivery` state."""
    existing = conn.execute(
        "SELECT * FROM service_subscriptions WHERE order_id=? ORDER BY id DESC LIMIT 1",
        (order["id"],),
    ).fetchone()
    if existing:
        return dict(existing)

    snap = _jloads(order.get("snapshot_json"), {})
    now_iso = _utc_iso()
    is_trial = 1 if str(order.get("pricing_model") or "").lower() == "trial" else 0
    phy_speed = int(_row_get(product, "physical_port_speed_mbps") or snap.get("physical_port_speed_mbps") or 0)
    svc_rate = int(_row_get(product, "service_rate_limit_mbps") or snap.get("service_rate_limit_mbps") or phy_speed or 1000)
    access_type = str(_row_get(product, "access_type") or snap.get("access_type") or "existing_access_vlan")
    manually_managed = 1 if service_type in ("ix_port", "ip_transit") else 0

    cur = conn.execute(
        """INSERT INTO service_subscriptions (
               tenant_id, order_id, user_id, member_id, asn, product_id, product_type,
               pop_name, access_type, physical_port_speed_mbps, service_rate_limit_mbps,
               vlan_id, ipv4_address, ipv6_address, switch_port,
               is_trial, trial_ends_at, is_shared_resource, manually_managed,
               service_status, delivered_at, billing_cycle, recurring_fee_minor, currency,
               created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, '', 0, ?, 'pending_delivery', '', ?, ?, ?, ?, ?)""",
        (
            int(order["tenant_id"]),
            int(order["id"]),
            int(order["user_id"]),
            order.get("member_id"),
            int(order.get("asn") or 0),
            order.get("product_id"),
            service_type,
            str(order.get("pop_name") or _row_get(product, "pop_name") or ""),
            access_type,
            phy_speed,
            svc_rate,
            order.get("vlan_id"),
            str(order.get("ipv4_address") or ""),
            str(order.get("ipv6_address") or ""),
            str(order.get("switch_port") or ""),
            is_trial,
            manually_managed,
            str(order.get("billing_cycle") or "monthly"),
            int(order.get("recurring_fee_minor") or 0),
            str(order.get("currency") or "EUR"),
            now_iso,
            now_iso,
        ),
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM service_subscriptions WHERE id=?", (cur.lastrowid,)).fetchone())


def _load_order_bundle(conn: sqlite3.Connection, order_id: int, tenant_id: int) -> dict[str, Any]:
    orow = conn.execute(
        "SELECT * FROM orders WHERE id=? AND tenant_id=?",
        (order_id, tenant_id),
    ).fetchone()
    if not orow:
        raise ValueError(f"Order {order_id} not found for tenant {tenant_id}.")
    order = dict(orow)

    product: dict[str, Any] = {}
    if order.get("product_id"):
        pr = conn.execute("SELECT * FROM catalog_products WHERE id=?", (int(order["product_id"]),)).fetchone()
        if pr:
            product = dict(pr)

    sub_row = conn.execute(
        "SELECT * FROM service_subscriptions WHERE order_id=? AND tenant_id=? ORDER BY id DESC LIMIT 1",
        (order_id, tenant_id),
    ).fetchone()
    sub = dict(sub_row) if sub_row else None

    reservations = [
        dict(r)
        for r in conn.execute(
            "SELECT * FROM inventory_reservations WHERE order_id=? AND tenant_id=? ORDER BY id ASC",
            (order_id, tenant_id),
        ).fetchall()
    ]
    if not reservations and order.get("reservation_id"):
        rr = conn.execute("SELECT * FROM inventory_reservations WHERE id=?", (int(order["reservation_id"]),)).fetchone()
        if rr:
            reservations = [dict(rr)]

    member: dict[str, Any] = {}
    if order.get("member_id"):
        mr = conn.execute("SELECT * FROM members WHERE id=?", (int(order["member_id"]),)).fetchone()
        if mr:
            member = dict(mr)
    elif order.get("asn"):
        mr = conn.execute("SELECT * FROM members WHERE asn=?", (int(order["asn"]),)).fetchone()
        if mr:
            member = dict(mr)

    invoice: dict[str, Any] = {}
    ir = conn.execute(
        "SELECT * FROM invoices WHERE order_id=? AND tenant_id=? ORDER BY id DESC LIMIT 1",
        (order_id, tenant_id),
    ).fetchone()
    if ir:
        invoice = dict(ir)

    switch: dict[str, Any] = {}
    switch_id = (sub.get("switch_id") if sub else None) or member.get("switch_id")
    if switch_id:
        sr = conn.execute("SELECT * FROM switches WHERE id=?", (int(switch_id),)).fetchone()
        if sr:
            switch = dict(sr)

    return {
        "order": order,
        "subscription": sub,
        "product": product,
        "reservations": reservations,
        "member": member,
        "invoice": invoice,
        "switch": switch,
    }


def _load_subscription_context(conn: sqlite3.Connection, subscription_id: int, tenant_id: int) -> dict[str, Any]:
    srow = conn.execute(
        "SELECT * FROM service_subscriptions WHERE id=? AND tenant_id=?",
        (subscription_id, tenant_id),
    ).fetchone()
    if not srow:
        raise ValueError(f"Subscription {subscription_id} not found for tenant {tenant_id}.")
    sub = dict(srow)

    member: dict[str, Any] = {}
    if sub.get("member_id"):
        mr = conn.execute("SELECT * FROM members WHERE id=?", (int(sub["member_id"]),)).fetchone()
        if mr:
            member = dict(mr)
    elif sub.get("asn"):
        mr = conn.execute("SELECT * FROM members WHERE asn=?", (int(sub["asn"]),)).fetchone()
        if mr:
            member = dict(mr)

    product: dict[str, Any] = {}
    if sub.get("product_id"):
        pr = conn.execute("SELECT * FROM catalog_products WHERE id=?", (int(sub["product_id"]),)).fetchone()
        if pr:
            product = dict(pr)

    settings = get_settings_dict(conn)
    pop_name = str(sub.get("pop_name") or product.get("pop_name") or settings.get("ixp_shortname") or "Default-PoP")
    pop_id = str(product.get("pop_id") or pop_name)
    asn = int(sub.get("asn") or member.get("asn") or 0)
    vlan_id = int(sub.get("vlan_id") or settings.get("vlan_id") or 100)
    ipv4 = str(sub.get("ipv4_address") or member.get("ipv4") or "")
    ipv6 = str(sub.get("ipv6_address") or member.get("ipv6") or "")
    port_name = str(sub.get("switch_port") or member.get("port_name") or "sfp-sfpplus1")
    speed_mbps = int(
        sub.get("service_rate_limit_mbps")
        or sub.get("physical_port_speed_mbps")
        or product.get("service_rate_limit_mbps")
        or member.get("port_speed_mbps")
        or 1000
    )

    return {
        "tenant_id": tenant_id,
        "subscription_id": subscription_id,
        "subscription": sub,
        "order_id": sub.get("order_id"),
        "member": member,
        "member_id": sub.get("member_id") or member.get("id"),
        "user_id": sub.get("user_id"),
        "product": product,
        "package_id": str(sub.get("product_id") or ""),
        "asn": asn,
        "member_name": member.get("name") or f"AS{asn}",
        "pop_id": pop_id,
        "pop_name": pop_name,
        "vlan_id": vlan_id,
        "ipv4": ipv4,
        "ipv6": ipv6,
        "port_name": port_name,
        "mac_address": member.get("mac_address") or "",
        "speed_mbps": speed_mbps,
        "service_type": str(sub.get("product_type") or product.get("product_type") or "ix_vlan").strip().lower(),
        "service_status": str(sub.get("service_status") or "pending_delivery").strip().lower(),
        "settings": settings,
    }


def _normalize_service_type(order: dict, sub: Optional[dict], product: dict) -> str:
    snap = _jloads(order.get("snapshot_json"), {})
    raw = str(
        _row_get(product, "product_type")
        or snap.get("product_type")
        or _row_get(sub, "product_type")
        or "ix_vlan"
    ).strip().lower()
    if raw in ("ix_vlan", "vlan", "peering_vlan"):
        return "ix_vlan"
    if raw in ("capacity_upgrade", "upgrade", "lag_upgrade"):
        return "capacity_upgrade"
    if raw in ("ix_port", "physical_port", "port"):
        return "ix_port"
    if raw in ("ip_transit", "transit"):
        return "ip_transit"
    return raw


def _stamp_delivery_and_trial_clock(
    conn: sqlite3.Connection,
    subscription_id: int,
    product: dict[str, Any],
    order: Optional[dict[str, Any]] = None,
    delivered_at_iso: Optional[str] = None,
) -> dict[str, Any]:
    """Delivery & Trial Clock Rule:
    ONLY when delivery succeeds & service transitions to `active` does `delivered_at` get stamped.
    For trials, `trial_ends_at = delivered_at + trial_days` starts ONLY now (undelivered trials NEVER burn days!).
    """
    srow = conn.execute("SELECT * FROM service_subscriptions WHERE id=?", (subscription_id,)).fetchone()
    if not srow:
        return {"delivered_at": None, "trial_ends_at": None, "activated": False}
    sub = dict(srow)

    now_dt = _parse_utc(delivered_at_iso) or _utc_now()
    now_iso = _utc_iso(now_dt)

    final_delivered = sub.get("delivered_at") or now_iso
    delivered_dt = _parse_utc(final_delivered) or now_dt

    snap = _jloads((order or {}).get("snapshot_json"), {})
    trial_days = int(product.get("trial_days") or snap.get("trial_days") or 0)
    is_trial = bool(sub.get("is_trial")) or str((order or {}).get("pricing_model") or "").lower() == "trial"

    trial_ends_at = sub.get("trial_ends_at") or ""
    if is_trial and trial_days > 0 and not trial_ends_at:
        trial_ends_at = _utc_iso(delivered_dt + datetime.timedelta(days=trial_days))

    conn.execute(
        """UPDATE service_subscriptions
           SET service_status='active', delivered_at=?, trial_ends_at=?, updated_at=?
           WHERE id=?""",
        (final_delivered, trial_ends_at, now_iso, subscription_id),
    )

    if order and order.get("id"):
        conn.execute(
            """UPDATE orders
               SET order_status='active', trial_delivered_at=?, trial_ends_at=?, updated_at=?
               WHERE id=?""",
            (final_delivered if is_trial else (order.get("trial_delivered_at") or ""), trial_ends_at, now_iso, int(order["id"])),
        )

    return {
        "delivered_at": final_delivered,
        "trial_ends_at": trial_ends_at or None,
        "is_trial": is_trial,
        "trial_days": trial_days,
        "activated": True,
    }


# ---------------------------------------------------------------------------
# 5 Pre-Flight Gates for Automated Scenarios (ix_vlan & capacity_upgrade)
# ---------------------------------------------------------------------------
def _evaluate_five_preflight_gates(
    conn: sqlite3.Connection,
    bundle: dict[str, Any],
    service_type: str,
    trigger: str,
) -> dict[str, Any]:
    order = bundle["order"]
    sub = bundle["subscription"] or {}
    product = bundle["product"]
    reservations = bundle["reservations"]
    member = bundle["member"]
    invoice = bundle["invoice"]
    switch = bundle["switch"]
    snap = _jloads(order.get("snapshot_json"), {})

    asn = int(order.get("asn") or sub.get("asn") or member.get("asn") or 0)
    user_id = order.get("user_id") or sub.get("user_id")

    # Gate (a): ASN authorization
    asn_ok = False
    asn_reason = "Missing valid ASN."
    if asn > 0:
        if member and int(member.get("asn") or 0) == asn:
            asn_ok = True
            asn_reason = f"AS{asn} verified against registered member record."
        elif user_id:
            urow = conn.execute("SELECT id, active_asn, peeringdb_asns, role FROM users WHERE id=?", (int(user_id),)).fetchone()
            if urow:
                pdb_asns = {int(x) for x in _jloads(urow["peeringdb_asns"], []) if str(x).isdigit()}
                if urow["role"] in ("admin", "superadmin") or int(urow["active_asn"] or 0) == asn or asn in pdb_asns:
                    asn_ok = True
                    asn_reason = f"AS{asn} authorized for user #{urow['id']}."
                else:
                    asn_reason = f"User #{urow['id']} is not authorized for AS{asn}."
            else:
                asn_reason = f"User #{user_id} not found."
        elif order.get("eligibility_verified"):
            asn_ok = True
            asn_reason = f"AS{asn} pre-verified via order eligibility."
        else:
            asn_reason = f"AS{asn} has no verified member or user authorization."

    # Gate (b): Contract signed/verified (if required)
    req_raw = product.get("requires_contract") if "requires_contract" in product else snap.get("requires_contract", 1)
    requires_contract = bool(int(req_raw)) if req_raw is not None else True
    contract_ok = not requires_contract
    contract_reason = "Contract not required for this package." if not requires_contract else "Signed/approved contract missing."
    if requires_contract:
        if int(order.get("contract_verified") or 0) == 1:
            contract_ok = True
            contract_reason = "Order contract_verified=1 confirmed."
        elif asn > 0 and _table_exists(conn, "contract_submissions"):
            crow = conn.execute(
                "SELECT id, status FROM contract_submissions WHERE asn=? AND status IN ('approved','active','signed') ORDER BY id DESC LIMIT 1",
                (asn,),
            ).fetchone()
            if crow:
                contract_ok = True
                contract_reason = f"Contract submission #{crow['id']} status={crow['status']}."

    # Gate (c): Atomic inventory reservation committed
    inv_ok = False
    inv_reason = "No committed inventory reservation found."
    committed_res = [r for r in reservations if str(r.get("status") or "").lower() in ("committed", "active")]
    if committed_res:
        inv_ok = True
        inv_reason = f"{len(committed_res)} atomic inventory reservation(s) committed/active."
    elif service_type == "capacity_upgrade" and (order.get("vlan_id") or order.get("switch_port") or sub.get("vlan_id")):
        inv_ok = True
        inv_reason = "Existing committed VLAN/port reused for capacity_upgrade."

    # Gate (d): Switch / PoP capacity available
    cap_ok = False
    cap_reason = "Switch/PoP capacity could not be confirmed."
    if switch:
        sw_status = str(switch.get("status") or "").lower()
        total_ports = int(switch.get("total_ports") or 0)
        if sw_status in ("decommissioned", "failed", "offline"):
            cap_reason = f"Switch {switch.get('name')} unavailable (status={sw_status})."
        elif total_ports <= 0:
            cap_reason = f"Switch {switch.get('name')} has 0 total_ports."
        else:
            cap_ok = True
            cap_reason = f"Switch {switch.get('name')} ({total_ports} ports) has available capacity."
    else:
        has_access = bool(
            order.get("switch_port")
            or order.get("vlan_id")
            or sub.get("switch_port")
            or sub.get("vlan_id")
            or member.get("port_name")
            or committed_res
        )
        if has_access:
            cap_ok = True
            cap_reason = "Pre-approved existing access / PoP capacity verified."
        else:
            cap_reason = "No switch or pre-approved existing access port/VLAN found."

    # Gate (e): Payment verified (or valid free/trial)
    pay_ok = False
    pay_reason = "Payment has not been verified."
    pricing_model = str(order.get("pricing_model") or product.get("pricing_model") or "fixed").lower()
    order_status = str(order.get("order_status") or "").lower()
    inv_status = str(invoice.get("status") or "").lower()
    total_minor = int(order.get("total_minor") or 0)

    if order_status in ("payment_verified", "provisioning_queued", "testing", "active"):
        pay_ok = True
        pay_reason = f"Order payment verified (order_status={order_status})."
    elif inv_status == "paid":
        pay_ok = True
        pay_reason = f"Invoice #{invoice.get('id')} is paid."
    elif invoice.get("id"):
        prow = conn.execute(
            "SELECT id, payment_status FROM payments WHERE invoice_id=? AND payment_status IN ('paid','captured','succeeded','settled') ORDER BY id DESC LIMIT 1",
            (invoice["id"],),
        ).fetchone()
        if prow:
            pay_ok = True
            pay_reason = f"Verified payment #{prow['id']} ({prow['payment_status']})."
    elif pricing_model in ("free", "trial") or total_minor == 0 or trigger in ("trial_approved", "free_order"):
        pay_ok = True
        pay_reason = f"Valid {pricing_model} order authorized without payment capture."

    gates = {
        "asn_authorized": {"passed": asn_ok, "reason": asn_reason},
        "contract_verified": {"passed": contract_ok, "reason": contract_reason, "required": requires_contract},
        "inventory_committed": {"passed": inv_ok, "reason": inv_reason},
        "switch_pop_capacity": {"passed": cap_ok, "reason": cap_reason},
        "payment_verified": {"passed": pay_ok, "reason": pay_reason},
    }
    all_passed = all(g["passed"] for g in gates.values())
    failed_gates = [k for k, v in gates.items() if not v["passed"]]
    return {"all_passed": all_passed, "failed_gates": failed_gates, "gates": gates}


# ---------------------------------------------------------------------------
# Public API 1: enqueue_provisioning_for_order
# ---------------------------------------------------------------------------
def enqueue_provisioning_for_order(
    conn: sqlite3.Connection,
    order_id: int,
    tenant_id: int,
    trigger: str = "payment_verified",
    simulate_fail_step: Optional[str] = None,
    simulate_rollback_fail: bool = False,
) -> dict[str, Any]:
    """Idempotent scenario-aware provisioning dispatcher.

    - `ix_vlan` & `capacity_upgrade`: Automated via SimulatedLabAdapter (default) after 5 pre-flight gates,
      with `config_diff`, `rollback_plan_json`, and automatic rollback on any partial failure.
    - `ix_port`: Automated Work Order + LOA PDF task (`job_type='physical_port_loa'`, `status='waiting_manual'`);
      NEVER marks service active until admin confirms physical cross-connect & link up.
    - `ip_transit`: Strict manual NOC handoff (`job_type='manual_transit'`, `status='waiting_manual'`).
    """
    ensure_provisioning_schema(conn)
    bundle = _load_order_bundle(conn, order_id, tenant_id)
    order = bundle["order"]
    product = bundle["product"]
    member = bundle["member"]
    switch = bundle["switch"]

    service_type = _normalize_service_type(order, bundle["subscription"], product)
    sub = bundle["subscription"] or _ensure_subscription_for_order(conn, order, product, service_type)
    bundle["subscription"] = sub
    sub_id = int(sub["id"])

    if service_type == "ix_vlan":
        job_type = "ix_vlan_auto"
    elif service_type == "capacity_upgrade":
        job_type = "capacity_upgrade_auto"
    elif service_type in PHYSICAL_PORT_TYPES:
        job_type = "physical_port_loa"
    elif service_type in MANUAL_TRANSIT_TYPES:
        job_type = "manual_transit"
    else:
        job_type = "manual_review"

    idempotency_key = f"prov:{tenant_id}:{order_id}:{job_type}"
    now_iso = _utc_iso()

    # Strict idempotency check: NEVER allocate new VLANs/IPs/ports on retry!
    existing = conn.execute(
        "SELECT * FROM provisioning_jobs WHERE idempotency_key=?",
        (idempotency_key,),
    ).fetchone()
    if existing:
        ex = dict(existing)
        if ex["status"] in ("completed", "waiting_manual", "running"):
            ex_log = _jloads(ex.get("execution_log_json"), [])
            return {
                "ok": ex["status"] in ("completed", "waiting_manual"),
                "idempotent_replay": True,
                "job_id": ex["id"],
                "idempotency_key": idempotency_key,
                "job_type": ex["job_type"],
                "service_type": service_type,
                "subscription_id": ex["subscription_id"],
                "status": ex["status"],
                "adapter_mode": ex["adapter_mode"],
                "preflight": _jloads(ex["preflight_json"], {}),
                "config_diff": ex["config_diff"],
                "rollback_plan": _jloads(ex["rollback_plan_json"], {}),
                "execution_log": ex_log,
            }

    asn = int(order.get("asn") or sub.get("asn") or member.get("asn") or 0)
    adapter = get_adapter(conn)

    if existing:
        job_id = int(existing["id"])
        conn.execute(
            "UPDATE provisioning_jobs SET attempt_count=attempt_count+1, status='running', error_detail='', updated_at=? WHERE id=?",
            (now_iso, job_id),
        )
    else:
        cur = conn.execute(
            """INSERT INTO provisioning_jobs (
                   tenant_id, order_id, subscription_id, job_type, status, attempt_count,
                   idempotency_key, preflight_json, config_diff, rollback_plan_json,
                   execution_log_json, adapter_mode, error_detail, created_at, updated_at
               ) VALUES (?, ?, ?, ?, 'queued', 1, ?, '{}', '', '{}', '[]', ?, '', ?, ?)""",
            (tenant_id, order_id, sub_id, job_type, idempotency_key, adapter.adapter_mode, now_iso, now_iso),
        )
        job_id = int(cur.lastrowid)
    conn.commit()

    # ------------------------------------------------------------------
    # Scenario B: ix_port -> Work Order + LOA PDF task (waiting_manual)
    # ------------------------------------------------------------------
    if job_type == "physical_port_loa":
        loa_ref = f"LOA-T{tenant_id}-ORD{order_id}-AS{asn}"
        work_order = {
            "event": "work_order_created",
            "task": "physical_port_cross_connect_and_loa",
            "loa_reference": loa_ref,
            "loa_pdf_task_status": "ready_for_generation",
            "tenant_id": tenant_id,
            "order_id": order_id,
            "subscription_id": sub_id,
            "asn": asn,
            "member_name": member.get("name") or f"AS{asn}",
            "facility_pop": order.get("pop_name") or sub.get("pop_name") or switch.get("facility") or "TBD-PoP",
            "switch_name": switch.get("name") or "TBD-Switch",
            "reserved_port": order.get("switch_port") or sub.get("switch_port") or "TBD-Port",
            "speed_mbps": int(sub.get("physical_port_speed_mbps") or sub.get("service_rate_limit_mbps") or 10000),
            "fiber_type": "SMF-LC",
            "physical_cross_connect_confirmed": False,
            "link_up_confirmed": False,
            "confirm_endpoint": f"/api/v1/admin/commerce/provisioning/{job_id}/confirm-cross-connect",
            "created_at": now_iso,
        }
        conn.execute(
            "UPDATE provisioning_jobs SET status='waiting_manual', execution_log_json=?, updated_at=? WHERE id=?",
            (_jdumps([work_order]), now_iso, job_id),
        )
        # NEVER mark active and NEVER stamp delivered_at / trial_ends_at before cross-connect confirmation!
        conn.execute(
            "UPDATE service_subscriptions SET service_status='waiting_manual', updated_at=? WHERE id=?",
            (now_iso, sub_id),
        )
        conn.execute(
            "UPDATE orders SET order_status='provisioning_queued', updated_at=? WHERE id=?",
            (now_iso, order_id),
        )
        conn.commit()
        emit_notification(
            conn,
            "peering",
            "info",
            f"Physical Port Work Order & LOA Ready ({loa_ref})",
            f"Order #{order_id} (AS{asn}) requires physical cross-connect & link-up confirmation before activation.",
            meta={"job_id": job_id, "order_id": order_id, "subscription_id": sub_id, "loa_ref": loa_ref},
        )
        return {
            "ok": True,
            "idempotent_replay": False,
            "job_id": job_id,
            "idempotency_key": idempotency_key,
            "job_type": job_type,
            "service_type": service_type,
            "subscription_id": sub_id,
            "status": "waiting_manual",
            "adapter_mode": adapter.adapter_mode,
            "work_order": work_order,
            "activated": False,
        }

    # ------------------------------------------------------------------
    # Scenario C: ip_transit (or unknown) -> Strictly Manual NOC Handoff
    # ------------------------------------------------------------------
    if job_type in ("manual_transit", "manual_review"):
        work_order = {
            "event": "manual_noc_handoff",
            "task": "manual_noc_ip_transit_provisioning" if job_type == "manual_transit" else "manual_noc_review",
            "tenant_id": tenant_id,
            "order_id": order_id,
            "subscription_id": sub_id,
            "asn": asn,
            "service_type": service_type,
            "billing_scope": "Sales and billing handled in OpenIX; technical transit provisioning strictly manual for NOC engineers.",
            "complete_endpoint": f"/api/v1/admin/commerce/provisioning/{job_id}/complete-manual",
            "created_at": now_iso,
        }
        conn.execute(
            "UPDATE provisioning_jobs SET status='waiting_manual', execution_log_json=?, updated_at=? WHERE id=?",
            (_jdumps([work_order]), now_iso, job_id),
        )
        conn.execute(
            "UPDATE service_subscriptions SET service_status='waiting_manual', updated_at=? WHERE id=?",
            (now_iso, sub_id),
        )
        conn.execute(
            "UPDATE orders SET order_status='provisioning_queued', updated_at=? WHERE id=?",
            (now_iso, order_id),
        )
        conn.commit()
        emit_notification(
            conn,
            "peering",
            "info",
            f"Manual NOC Provisioning Queued (Order #{order_id} / {service_type})",
            f"Order #{order_id} (AS{asn}, service={service_type}) queued for manual NOC engineering delivery.",
            meta={"job_id": job_id, "order_id": order_id, "subscription_id": sub_id},
        )
        return {
            "ok": True,
            "idempotent_replay": False,
            "job_id": job_id,
            "idempotency_key": idempotency_key,
            "job_type": job_type,
            "service_type": service_type,
            "subscription_id": sub_id,
            "status": "waiting_manual",
            "adapter_mode": adapter.adapter_mode,
            "work_order": work_order,
            "activated": False,
        }

    # ------------------------------------------------------------------
    # Scenario A: Automated ix_vlan & capacity_upgrade (5 Pre-Flight Gates)
    # ------------------------------------------------------------------
    preflight = _evaluate_five_preflight_gates(conn, bundle, service_type, trigger)
    if not preflight["all_passed"]:
        err_msg = "Pre-flight gates failed: " + ", ".join(preflight["failed_gates"])
        conn.execute(
            "UPDATE provisioning_jobs SET status='preflight_failed', preflight_json=?, error_detail=?, updated_at=? WHERE id=?",
            (_jdumps(preflight), err_msg, now_iso, job_id),
        )
        conn.commit()
        return {
            "ok": False,
            "idempotent_replay": False,
            "job_id": job_id,
            "idempotency_key": idempotency_key,
            "job_type": job_type,
            "service_type": service_type,
            "subscription_id": sub_id,
            "status": "preflight_failed",
            "adapter_mode": adapter.adapter_mode,
            "preflight": preflight,
            "error": err_msg,
            "activated": False,
        }

    snap = _jloads(order.get("snapshot_json"), {})
    plan_ctx = {
        "job_type": job_type,
        "subscription_id": sub_id,
        "asn": asn,
        "vlan_id": int(order.get("vlan_id") or sub.get("vlan_id") or 100),
        "switch_name": switch.get("name") or "sim-sw-01",
        "port_name": order.get("switch_port") or sub.get("switch_port") or member.get("port_name") or "sfp-sfpplus1",
        "speed_mbps": int(
            product.get("service_rate_limit_mbps")
            or snap.get("service_rate_limit_mbps")
            or sub.get("service_rate_limit_mbps")
            or 1000
        ),
        "previous_speed_mbps": int(sub.get("service_rate_limit_mbps") or member.get("port_speed_mbps") or 1000),
        "ipv4": str(order.get("ipv4_address") or sub.get("ipv4_address") or member.get("ipv4") or ""),
        "ipv6": str(order.get("ipv6_address") or sub.get("ipv6_address") or member.get("ipv6") or ""),
        "max_prefix_v4": int(member.get("max_prefix_v4") or 500),
        "max_prefix_v6": int(member.get("max_prefix_v6") or 100),
        "pop_name": str(order.get("pop_name") or sub.get("pop_name") or switch.get("facility") or "LAB-POP-1"),
        "simulate_fail_step": simulate_fail_step,
        "simulate_rollback_fail": simulate_rollback_fail,
    }

    plan, config_diff, rollback_plan = adapter.build_plan(plan_ctx)
    conn.execute(
        """UPDATE provisioning_jobs
           SET status='running', preflight_json=?, config_diff=?, rollback_plan_json=?, updated_at=?
           WHERE id=?""",
        (_jdumps(preflight), config_diff, _jdumps(rollback_plan), now_iso, job_id),
    )
    conn.commit()

    exec_log: list[dict[str, Any]] = [{"event": "plan_built", "plan": plan, "at": now_iso}]
    try:
        exec_log.append(adapter.apply_switch_step(plan))
        exec_log.append(adapter.apply_route_server_step(plan))
        exec_log.append(adapter.verify_oper_state(plan))
    except Exception as exc:
        err_text = str(exc)
        rb_res = adapter.rollback(rollback_plan)
        final_status = "rolled_back" if rb_res.get("ok") else "waiting_manual"
        exec_log.append({"event": "error", "error": err_text, "rollback": rb_res, "at": _utc_iso()})
        conn.execute(
            "UPDATE provisioning_jobs SET status=?, execution_log_json=?, error_detail=?, updated_at=? WHERE id=?",
            (final_status, _jdumps(exec_log), err_text, _utc_iso(), job_id),
        )
        conn.commit()
        if final_status == "waiting_manual":
            emit_notification(
                conn,
                "uptime",
                "critical",
                f"Provisioning Rollback Requires Manual NOC Review (Job #{job_id})",
                f"Order #{order_id} (AS{asn}) failed provisioning ({err_text}) and rollback requires manual NOC verification.",
                meta={"job_id": job_id, "order_id": order_id, "subscription_id": sub_id},
            )
        return {
            "ok": False,
            "idempotent_replay": False,
            "job_id": job_id,
            "idempotency_key": idempotency_key,
            "job_type": job_type,
            "service_type": service_type,
            "subscription_id": sub_id,
            "status": final_status,
            "adapter_mode": adapter.adapter_mode,
            "preflight": preflight,
            "config_diff": config_diff,
            "rollback_plan": rollback_plan,
            "rollback_result": rb_res,
            "error": err_text,
            "activated": False,
        }

    # Commit reservations if still 'active'
    done_iso = _utc_iso()
    conn.execute(
        "UPDATE inventory_reservations SET status='committed', updated_at=? WHERE order_id=? AND tenant_id=? AND status='active'",
        (done_iso, order_id, tenant_id),
    )

    # Stamp delivered_at & start trial_ends_at ONLY now!
    delivery_info = _stamp_delivery_and_trial_clock(conn, sub_id, product, order=order, delivered_at_iso=done_iso)

    # Sync non-destructive fields on `members` if member record exists
    if member and member.get("id"):
        conn.execute(
            """UPDATE members
               SET port_speed_mbps=?,
                   ipv4=CASE WHEN ?!='' THEN ? ELSE ipv4 END,
                   ipv6=CASE WHEN ?!='' THEN ? ELSE ipv6 END,
                   status='active'
               WHERE id=?""",
            (plan_ctx["speed_mbps"], plan_ctx["ipv4"], plan_ctx["ipv4"], plan_ctx["ipv6"], plan_ctx["ipv6"], member["id"]),
        )

    exec_log.append({"event": "delivered", "delivery": delivery_info, "at": done_iso})
    conn.execute(
        "UPDATE provisioning_jobs SET status='completed', execution_log_json=?, updated_at=? WHERE id=?",
        (_jdumps(exec_log), done_iso, job_id),
    )
    conn.commit()

    # Automatically run independent IPv4 & IPv6 quality checks
    qc_result = None
    try:
        qc_result = run_quality_checks_for_subscription(conn, sub_id, tenant_id, trigger="provisioning")
    except Exception as qc_exc:
        qc_result = {"ok": False, "error": str(qc_exc)}

    return {
        "ok": True,
        "idempotent_replay": False,
        "job_id": job_id,
        "idempotency_key": idempotency_key,
        "job_type": job_type,
        "service_type": service_type,
        "subscription_id": sub_id,
        "status": "completed",
        "adapter_mode": adapter.adapter_mode,
        "preflight": preflight,
        "config_diff": config_diff,
        "rollback_plan": rollback_plan,
        "delivery": delivery_info,
        "quality_check": qc_result,
        "activated": True,
    }


# ---------------------------------------------------------------------------
# Quality Testing Thresholds + Independent IPv4/IPv6 Engine
# ---------------------------------------------------------------------------
def _resolve_thresholds(conn: sqlite3.Connection, tenant_id: int, pop_id: str, package_id: str) -> dict[str, Any]:
    """Lookup configurable per-PoP / per-package thresholds.
    Undefined thresholds stay None -> explicitly reported as 'Not Configured (No SLA Claimed)'.
    """
    keys = (
        "mtu_min",
        "max_latency_ms",
        "max_loss_pct",
        "expect_ipv4",
        "expect_ipv6",
        "expect_bgp_v4",
        "expect_bgp_v6",
        "member_announces_routes",
    )
    merged: dict[str, Any] = {k: None for k in keys}
    matched_scope = "none"

    if not _table_exists(conn, "quality_thresholds"):
        return {"matched_scope": matched_scope, **merged}

    candidates = [
        ("*", "*"),
        ("*", package_id or "*"),
        (pop_id or "*", "*"),
        (pop_id or "*", package_id or "*"),
    ]
    seen: set[tuple[str, str]] = set()
    for p, pkg in candidates:
        if (p, pkg) in seen:
            continue
        seen.add((p, pkg))
        row = conn.execute(
            "SELECT * FROM quality_thresholds WHERE tenant_id=? AND pop_id=? AND package_id=?",
            (tenant_id, p, pkg),
        ).fetchone()
        if row:
            matched_scope = f"{p}:{pkg}"
            rd = dict(row)
            for k in keys:
                if rd.get(k) is not None:
                    if k in ("expect_ipv4", "expect_ipv6", "expect_bgp_v4", "expect_bgp_v6", "member_announces_routes"):
                        merged[k] = bool(int(rd[k]))
                    elif k == "mtu_min":
                        merged[k] = int(rd[k])
                    else:
                        merged[k] = float(rd[k])

    return {"matched_scope": matched_scope, **merged}


def _not_configured_control(measured: Any = None, extra: Optional[dict[str, Any]] = None) -> dict[str, Any]:
    out: dict[str, Any] = {
        "status": "not_configured",
        "label": NOT_CONFIGURED_LABEL,
        "configured": False,
        "measured": measured,
    }
    if extra:
        out.update(extra)
    return out


def _evaluate_address_family(
    family: str,
    tel: dict[str, Any],
    thresholds: dict[str, Any],
    expected_asn: int,
) -> dict[str, Any]:
    """Evaluate IPv4 or IPv6 completely independently."""
    expect_key = "expect_ipv4" if family == "ipv4" else "expect_ipv6"
    expect_bgp_key = "expect_bgp_v4" if family == "ipv4" else "expect_bgp_v6"
    nbr_key = "arp_resolved" if family == "ipv4" else "nd_resolved"

    expect_af = thresholds.get(expect_key)
    if expect_af is None:
        expect_af = bool(tel.get("configured"))

    if not expect_af:
        return {
            "family": family,
            "enabled": False,
            "passed": True,
            "status": "not_expected",
            "controls": {},
            "failed_controls": [],
        }

    controls: dict[str, dict[str, Any]] = {}
    failed_controls: list[str] = []

    # 1. port_vlan_up
    pv_up = bool(tel.get("port_vlan_up"))
    controls["port_vlan_up"] = {
        "status": "pass" if pv_up else "fail",
        "oper_state": "up" if pv_up else "down",
        "admin_state": str(tel.get("switch_admin_state") or ("up" if pv_up else "admin_down")),
        "vlan_id": tel.get("vlan_id"),
    }
    if not pv_up:
        failed_controls.append(f"{family}.port_vlan_up")

    # 2. arp_nd_neighbor
    nbr_ok = bool(tel.get(nbr_key))
    controls["arp_nd_neighbor"] = {
        "status": "pass" if nbr_ok else "fail",
        "protocol": "ARP" if family == "ipv4" else "NDP",
        "state": "reachable" if nbr_ok else "incomplete_or_missing",
        "neighbor_ip": tel.get("neighbor_ip") or "",
        "mac_address": tel.get("mac_address") or "",
    }
    if not nbr_ok:
        failed_controls.append(f"{family}.arp_nd_neighbor")

    # 3. mtu_check
    mtu_min = thresholds.get("mtu_min")
    measured_mtu = tel.get("measured_mtu")
    if mtu_min is None:
        controls["mtu_check"] = _not_configured_control(measured=measured_mtu, extra={"threshold_mtu": None})
    else:
        mtu_ok = measured_mtu is not None and int(measured_mtu) >= int(mtu_min)
        controls["mtu_check"] = {
            "status": "pass" if mtu_ok else "fail",
            "configured": True,
            "measured_mtu": measured_mtu,
            "threshold_mtu": int(mtu_min),
        }
        if not mtu_ok:
            failed_controls.append(f"{family}.mtu_check")

    # 4. latency_ms
    max_lat = thresholds.get("max_latency_ms")
    measured_lat = tel.get("latency_ms")
    if max_lat is None:
        controls["latency_ms"] = _not_configured_control(measured=measured_lat, extra={"threshold_ms": None})
    else:
        lat_ok = measured_lat is not None and float(measured_lat) <= float(max_lat)
        controls["latency_ms"] = {
            "status": "pass" if lat_ok else "fail",
            "configured": True,
            "measured_ms": measured_lat,
            "threshold_ms": float(max_lat),
        }
        if not lat_ok:
            failed_controls.append(f"{family}.latency_ms")

    # 5. packet_loss_pct
    max_loss = thresholds.get("max_loss_pct")
    measured_loss = tel.get("packet_loss_pct")
    if max_loss is None:
        controls["packet_loss_pct"] = _not_configured_control(measured=measured_loss, extra={"threshold_pct": None})
    else:
        loss_ok = measured_loss is not None and float(measured_loss) <= float(max_loss)
        controls["packet_loss_pct"] = {
            "status": "pass" if loss_ok else "fail",
            "configured": True,
            "measured_pct": measured_loss,
            "threshold_pct": float(max_loss),
        }
        if not loss_ok:
            failed_controls.append(f"{family}.packet_loss_pct")

    # 6. bgp_session_state
    expect_bgp = thresholds.get(expect_bgp_key)
    bgp_state = str(tel.get("bgp_state") or "Unknown")
    peer_asn = int(tel.get("peer_asn") or 0)
    rs_daemon_up = bool(tel.get("rs_daemon_up", True))
    if expect_bgp is None:
        controls["bgp_session_state"] = _not_configured_control(
            measured=bgp_state,
            extra={"peer_asn": peer_asn, "expected_asn": expected_asn, "rs_daemon_up": rs_daemon_up},
        )
    elif not expect_bgp:
        controls["bgp_session_state"] = {
            "status": "not_expected",
            "state": bgp_state,
            "peer_asn": peer_asn,
            "expected_asn": expected_asn,
            "rs_daemon_up": rs_daemon_up,
        }
    else:
        asn_matches = (expected_asn == 0) or (peer_asn == expected_asn)
        bgp_ok = bgp_state.lower() == "established" and asn_matches and rs_daemon_up
        controls["bgp_session_state"] = {
            "status": "pass" if bgp_ok else "fail",
            "configured": True,
            "state": bgp_state,
            "peer_asn": peer_asn,
            "expected_asn": expected_asn,
            "asn_matches": asn_matches,
            "rs_daemon_up": rs_daemon_up,
        }
        if not bgp_ok:
            failed_controls.append(f"{family}.bgp_session_state")

    # 7. route_count (Zero-Prefix Policy Rule: member_announces_routes=False => 0 prefixes PASSES!)
    announces = thresholds.get("member_announces_routes")
    route_count = int(tel.get("route_count") or 0)
    if announces is False:
        controls["route_count"] = {
            "status": "pass",
            "configured": True,
            "received_prefixes": route_count,
            "member_announces_routes": False,
            "policy_note": "Zero-prefix policy active (member_announces_routes=False); 0 routes is normal and NOT a fault.",
        }
    elif announces is None:
        controls["route_count"] = _not_configured_control(
            measured=route_count,
            extra={"received_prefixes": route_count, "member_announces_routes": None},
        )
    else:
        rc_ok = route_count > 0
        controls["route_count"] = {
            "status": "pass" if rc_ok else "fail",
            "configured": True,
            "received_prefixes": route_count,
            "member_announces_routes": True,
            "policy_note": "Member expected to announce at least 1 valid prefix.",
        }
        if not rc_ok:
            failed_controls.append(f"{family}.route_count")

    passed = len(failed_controls) == 0
    return {
        "family": family,
        "enabled": True,
        "passed": passed,
        "status": "pass" if passed else "fail",
        "controls": controls,
        "failed_controls": failed_controls,
    }


def _assess_evidence_backed_blame(
    v4_eval: dict[str, Any],
    v6_eval: dict[str, Any],
) -> tuple[str, list[str]]:
    """Determine blame_assessment ('ix_side' | 'member_side' | 'indeterminate' | 'none') strictly from evidence."""
    if v4_eval.get("passed", True) and v6_eval.get("passed", True):
        return "none", []

    ix_evidence: list[str] = []
    member_evidence: list[str] = []
    ambiguous_evidence: list[str] = []

    for fam_eval in (v4_eval, v6_eval):
        if not fam_eval.get("enabled"):
            continue
        fam = fam_eval["family"]
        ctrls = fam_eval.get("controls") or {}
        pv = ctrls.get("port_vlan_up") or {}
        nbr = ctrls.get("arp_nd_neighbor") or {}
        bgp = ctrls.get("bgp_session_state") or {}
        rc = ctrls.get("route_count") or {}
        lat = ctrls.get("latency_ms") or {}
        loss = ctrls.get("packet_loss_pct") or {}
        mtu = ctrls.get("mtu_check") or {}

        if pv.get("status") == "fail":
            if pv.get("admin_state") in ("admin_down", "switch_fault", "vlan_missing"):
                ix_evidence.append(f"{fam}: Switch port/VLAN is {pv.get('admin_state')} on IX fabric.")
            else:
                ambiguous_evidence.append(f"{fam}: Link/VLAN is down without confirmed switch admin fault.")

        if bgp.get("status") == "fail" and bgp.get("rs_daemon_up") is False:
            ix_evidence.append(f"{fam}: IX Route Server daemon unavailable.")

        if pv.get("status") == "pass":
            if nbr.get("status") == "fail":
                member_evidence.append(f"{fam}: IX port/VLAN is UP, but peer {nbr.get('protocol')} neighbor {nbr.get('neighbor_ip')} is missing/incomplete.")
            if bgp.get("status") == "fail" and bgp.get("rs_daemon_up", True):
                if bgp.get("asn_matches") is False:
                    member_evidence.append(
                        f"{fam}: IX port/VLAN is UP, but peer presented wrong ASN {bgp.get('peer_asn')} (expected {bgp.get('expected_asn')})."
                    )
                else:
                    member_evidence.append(
                        f"{fam}: IX port/VLAN is UP and RS is healthy, but peer BGP session state is {bgp.get('state')}."
                    )
            if rc.get("status") == "fail":
                member_evidence.append(f"{fam}: Member announcing 0 prefixes while member_announces_routes=True.")

        if mtu.get("status") == "fail":
            ambiguous_evidence.append(f"{fam}: MTU failed (measured={mtu.get('measured_mtu')}, min={mtu.get('threshold_mtu')}).")
        if lat.get("status") == "fail":
            ambiguous_evidence.append(f"{fam}: Latency breached ({lat.get('measured_ms')}ms > {lat.get('threshold_ms')}ms).")
        if loss.get("status") == "fail":
            ambiguous_evidence.append(f"{fam}: Packet loss breached ({loss.get('measured_pct')}% > {loss.get('threshold_pct')}%).")

    if ix_evidence and not member_evidence:
        return "ix_side", ix_evidence + ambiguous_evidence
    if member_evidence and not ix_evidence:
        return "member_side", member_evidence + ambiguous_evidence
    return "indeterminate", ix_evidence + member_evidence + ambiguous_evidence


def _recommended_next_step(blame: str, failed_controls: list[str]) -> str:
    if blame == "ix_side":
        return "NOC Action: Inspect IX switch VLAN/port admin state and Route Server daemon health immediately."
    if blame == "member_side":
        return "Member Action: Verify router VLAN tagging, Peering LAN IPv4/IPv6 addressing, ARP/NDP, BGP ASN, and route policy."
    return f"Joint NOC & Member Triage: Investigate affected controls ({', '.join(failed_controls) or 'intermittent degradation'})."


# ---------------------------------------------------------------------------
# Deduplicated Single-Ticket Escalation (Extends Existing `tickets` & `ticket_messages`)
# ---------------------------------------------------------------------------
def _handle_deduplicated_quality_ticket(
    conn: sqlite3.Connection,
    ctx: dict[str, Any],
    overall_passed: bool,
    failed_controls: list[str],
    blame: str,
    blame_evidence: list[str],
    last_healthy_at: Optional[str],
    checked_at: str,
    prev_signature: Optional[str],
    current_signature: str,
) -> Optional[int]:
    """Maintain AT MOST ONE open ticket per [SVC-{subscription_id}] in `tickets` & `ticket_messages`."""
    sub_id = ctx["subscription_id"]
    asn = ctx["asn"]
    pop_name = ctx["pop_name"]
    tag = f"[SVC-{sub_id}]"

    open_ticket = conn.execute(
        """SELECT * FROM tickets
           WHERE subject LIKE ? AND status IN ('open', 'in_progress', 'waiting', 'pending')
           ORDER BY id DESC LIMIT 1""",
        (f"%{tag}%",),
    ).fetchone()

    user_id = int(ctx.get("user_id") or 0)
    user_email = str((ctx.get("member") or {}).get("noc_email") or "noc@openix.local")
    user_name = str(ctx.get("member_name") or f"AS{asn}")
    if user_id:
        urow = conn.execute("SELECT id, email, full_name FROM users WHERE id=?", (user_id,)).fetchone()
        if urow:
            user_email = urow["email"] or user_email
            user_name = urow["full_name"] or user_name
    else:
        urow = conn.execute("SELECT id FROM users ORDER BY id ASC LIMIT 1").fetchone()
        if urow:
            user_id = int(urow["id"])

    # Recovery path
    if overall_passed:
        if not open_ticket:
            return None
        tid = int(open_ticket["id"])
        recovery_body = (
            f"[AUTO-RECOVERY VERIFIED] Service {tag} (AS{asn} @ {pop_name}) passed IPv4/IPv6 quality re-test.\n"
            f"- Timestamp (UTC): {checked_at}\n"
            f"- Status: All configured IPv4 and IPv6 controls healthy.\n"
            f"- Action: Ticket automatically marked resolved."
        )
        conn.execute(
            """INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at)
               VALUES (?, ?, 'OpenIX Quality Monitor', 'system', ?, ?)""",
            (tid, user_id, recovery_body, checked_at),
        )
        conn.execute("UPDATE tickets SET status='resolved', updated_at=? WHERE id=?", (checked_at, tid))
        conn.commit()
        emit_notification(
            conn,
            "uptime",
            "info",
            f"Recovered: {tag} AS{asn} ({pop_name})",
            f"Quality re-test passed for subscription #{sub_id}. Ticket #{tid} marked resolved.",
            meta={"ticket_id": tid, "subscription_id": sub_id, "asn": asn, "pop_name": pop_name},
        )
        return tid

    # Failure path
    next_step = _recommended_next_step(blame, failed_controls)
    evidence_block = "\n".join(f"  - {e}" for e in blame_evidence) if blame_evidence else "  - None"
    body = (
        f"Automated IPv4/IPv6 Quality Check Fault Report\n"
        f"- Service Tag: {tag}\n"
        f"- PoP / Facility: {pop_name}\n"
        f"- Member ASN: AS{asn}\n"
        f"- Timestamp (UTC): {checked_at}\n"
        f"- Failed Controls: {', '.join(failed_controls) if failed_controls else 'unspecified'}\n"
        f"- Last Healthy (UTC): {last_healthy_at or 'None recorded'}\n"
        f"- Blame Assessment: {blame}\n"
        f"- Supporting Evidence:\n{evidence_block}\n"
        f"- Recommended Next Step: {next_step}"
    )

    if not open_ticket:
        subject = f"{tag} Quality Fault ({blame}) - AS{asn} @ {pop_name}"
        priority = "high" if blame == "ix_side" else "normal"
        cur = conn.execute(
            """INSERT INTO tickets (user_id, user_email, user_name, asn, category, subject, priority, status, created_at, updated_at)
               VALUES (?, ?, ?, ?, 'Quality / BGP Fault', ?, ?, 'open', ?, ?)""",
            (user_id, user_email, user_name, asn or None, subject, priority, checked_at, checked_at),
        )
        tid = int(cur.lastrowid)
        conn.execute(
            """INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at)
               VALUES (?, ?, 'OpenIX Quality Monitor', 'system', ?, ?)""",
            (tid, user_id, body, checked_at),
        )
        conn.commit()
        emit_notification(
            conn,
            "uptime",
            "critical" if blame == "ix_side" else "warning",
            subject,
            f"Failed controls: {', '.join(failed_controls)}. Blame: {blame}. {next_step}",
            meta={"ticket_id": tid, "subscription_id": sub_id, "asn": asn, "blame": blame, "pop_name": pop_name},
        )
        return tid

    # Existing open ticket -> append ONLY if status/signature changed (NEVER duplicate ticket!)
    tid = int(open_ticket["id"])
    if prev_signature != current_signature:
        conn.execute(
            """INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at)
               VALUES (?, ?, 'OpenIX Quality Monitor', 'system', ?, ?)""",
            (tid, user_id, f"[QUALITY STATUS CHANGED]\n{body}", checked_at),
        )
        conn.execute("UPDATE tickets SET updated_at=? WHERE id=?", (checked_at, tid))
        conn.commit()
    return tid


# ---------------------------------------------------------------------------
# Public API 2: run_quality_checks_for_subscription
# ---------------------------------------------------------------------------
def run_quality_checks_for_subscription(
    conn: sqlite3.Connection,
    subscription_id: int,
    tenant_id: int,
    trigger: str = "provisioning",
    telemetry_override: Optional[dict[str, Any]] = None,
) -> dict[str, Any]:
    """Run independent IPv4 & IPv6 quality checks, persist to `quality_test_runs`,
    update `service_subscriptions.last_healthy_at`, and manage deduplicated `[SVC-{sub_id}]` ticket.
    """
    ensure_provisioning_schema(conn)
    ctx = _load_subscription_context(conn, subscription_id, tenant_id)
    adapter = get_adapter(conn)
    thresholds = _resolve_thresholds(conn, tenant_id, ctx["pop_id"], ctx["package_id"])
    telemetry = adapter.collect_quality_telemetry(ctx, telemetry_override=telemetry_override)

    v4_eval = _evaluate_address_family("ipv4", telemetry["ipv4"], thresholds, ctx["asn"])
    v6_eval = _evaluate_address_family("ipv6", telemetry["ipv6"], thresholds, ctx["asn"])

    overall_passed = bool(v4_eval["passed"] and v6_eval["passed"])
    failed_controls = list(v4_eval["failed_controls"]) + list(v6_eval["failed_controls"])
    blame, blame_evidence = _assess_evidence_backed_blame(v4_eval, v6_eval)
    checked_at = _utc_iso()

    # Fetch last healthy timestamp & previous signature
    last_healthy_row = conn.execute(
        "SELECT tested_at FROM quality_test_runs WHERE subscription_id=? AND overall_passed=1 ORDER BY id DESC LIMIT 1",
        (subscription_id,),
    ).fetchone()
    last_healthy_at = checked_at if overall_passed else (
        (last_healthy_row["tested_at"] if last_healthy_row else None) or (ctx["subscription"].get("last_healthy_at") or None)
    )

    prev_row = conn.execute(
        "SELECT overall_passed, blame_assessment, checks_json FROM quality_test_runs WHERE subscription_id=? ORDER BY id DESC LIMIT 1",
        (subscription_id,),
    ).fetchone()
    prev_signature = None
    if prev_row:
        prev_checks = _jloads(prev_row["checks_json"], {})
        if isinstance(prev_checks, dict):
            p_failed = sorted(
                (prev_checks.get("ipv4", {}).get("failed_controls") or [])
                + (prev_checks.get("ipv6", {}).get("failed_controls") or [])
            )
            prev_signature = f"{prev_row['overall_passed']}|{prev_row['blame_assessment']}|{','.join(p_failed)}"
    current_signature = f"{int(overall_passed)}|{blame}|{','.join(sorted(failed_controls))}"

    ticket_id = _handle_deduplicated_quality_ticket(
        conn=conn,
        ctx=ctx,
        overall_passed=overall_passed,
        failed_controls=failed_controls,
        blame=blame,
        blame_evidence=blame_evidence,
        last_healthy_at=last_healthy_at,
        checked_at=checked_at,
        prev_signature=prev_signature,
        current_signature=current_signature,
    )

    checks_payload = {
        "adapter_mode": adapter.adapter_mode,
        "ipv4": v4_eval,
        "ipv6": v6_eval,
        "failed_controls": failed_controls,
        "blame_evidence": blame_evidence,
        "last_healthy_at": last_healthy_at,
    }

    cur = conn.execute(
        """INSERT INTO quality_test_runs (
               tenant_id, subscription_id, order_id, pop_name, trigger_source,
               ipv4_passed, ipv6_passed, overall_passed, checks_json, thresholds_json,
               blame_assessment, ticket_id, tested_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            tenant_id,
            subscription_id,
            ctx["order_id"],
            ctx["pop_name"],
            trigger,
            1 if v4_eval["passed"] else 0,
            1 if v6_eval["passed"] else 0,
            1 if overall_passed else 0,
            _jdumps(checks_payload),
            _jdumps(thresholds),
            blame,
            ticket_id,
            checked_at,
        ),
    )
    qc_id = int(cur.lastrowid)
    if overall_passed:
        conn.execute(
            "UPDATE service_subscriptions SET last_healthy_at=?, updated_at=? WHERE id=?",
            (checked_at, checked_at, subscription_id),
        )
    conn.commit()

    return {
        "ok": True,
        "quality_test_run_id": qc_id,
        "tenant_id": tenant_id,
        "subscription_id": subscription_id,
        "asn": ctx["asn"],
        "pop_name": ctx["pop_name"],
        "adapter_mode": adapter.adapter_mode,
        "overall_passed": overall_passed,
        "ipv4": v4_eval,
        "ipv6": v6_eval,
        "failed_controls": failed_controls,
        "blame_assessment": blame,
        "blame_evidence": blame_evidence,
        "recommended_next_step": _recommended_next_step(blame, failed_controls) if not overall_passed else "No action required.",
        "thresholds": thresholds,
        "ticket_id": ticket_id,
        "last_healthy_at": last_healthy_at,
        "tested_at": checked_at,
    }


# ---------------------------------------------------------------------------
# Lifecycle Adapter Hooks (Used by dunning_engine.py)
# ---------------------------------------------------------------------------
def suspend_service_via_adapter(conn: sqlite3.Connection, subscription_id: int, tenant_id: int) -> dict[str, Any]:
    ctx = _load_subscription_context(conn, subscription_id, tenant_id)
    return get_adapter(conn).suspend_service(ctx)


def reactivate_service_via_adapter(conn: sqlite3.Connection, subscription_id: int, tenant_id: int) -> dict[str, Any]:
    ctx = _load_subscription_context(conn, subscription_id, tenant_id)
    return get_adapter(conn).reactivate_service(ctx)


def deprovision_service_via_adapter(conn: sqlite3.Connection, subscription_id: int, tenant_id: int) -> dict[str, Any]:
    ctx = _load_subscription_context(conn, subscription_id, tenant_id)
    return get_adapter(conn).deprovision_service(ctx)


# ---------------------------------------------------------------------------
# Member Peering Connection Card Builder
# ---------------------------------------------------------------------------
def _build_peering_instructions(conn: sqlite3.Connection, ctx: dict[str, Any]) -> dict[str, Any]:
    s = ctx["settings"]
    ixp_asn = int(s.get("ixp_asn") or 64512)
    ixp_short = str(s.get("ixp_shortname") or s.get("ixp_name") or "OpenIX")
    rs1_v4 = str(s.get("rs1_ipv4") or "192.0.2.253")
    rs2_v4 = str(s.get("rs2_ipv4") or "")
    rs1_v6 = str(s.get("rs1_ipv6") or "2001:db8::253")
    rs2_v6 = str(s.get("rs2_ipv6") or "")
    lan_v4 = str(s.get("peering_lan_v4") or "192.0.2.0/24")
    lan_v6 = str(s.get("peering_lan_v6") or "2001:db8::/64")

    thresholds = _resolve_thresholds(conn, ctx["tenant_id"], ctx["pop_id"], ctx["package_id"])
    mtu = int(thresholds.get("mtu_min") or s.get("peering_mtu") or 1500)

    rs_v4_list = [{"name": "RS1", "ip": rs1_v4, "asn": ixp_asn}]
    if rs2_v4:
        rs_v4_list.append({"name": "RS2", "ip": rs2_v4, "asn": ixp_asn})
    rs_v6_list = [{"name": "RS1", "ip": rs1_v6, "asn": ixp_asn}]
    if rs2_v6:
        rs_v6_list.append({"name": "RS2", "ip": rs2_v6, "asn": ixp_asn})

    bgp_communities = [
        {"community": f"0:{ixp_asn}", "description": "Do not announce to any peer via Route Server"},
        {"community": f"{ixp_asn}:{ixp_asn}", "description": "Announce to all Route Server peers (default)"},
        {"community": "0:<peer_asn>", "description": "Do not announce to specific <peer_asn>"},
        {"community": f"{ixp_asn}:<peer_asn>", "description": "Announce specifically to <peer_asn>"},
        {"community": "65535:0", "description": "GRACEFUL_SHUTDOWN (RFC 8326) prior to maintenance"},
        {"community": "65535:666", "description": "BLACKHOLE (RFC 7999) if blackholing enabled"},
    ]

    member_for_gen = {
        "asn": ctx["asn"],
        "name": ctx["member_name"],
        "shortname": ctx["member_name"],
        "ipv4": ctx["ipv4"],
        "ipv6": ctx["ipv6"],
        "port_name": ctx["port_name"],
        "mac_address": ctx["mac_address"],
        "max_prefix_v4": int((ctx.get("member") or {}).get("max_prefix_v4") or 500),
        "max_prefix_v6": int((ctx.get("member") or {}).get("max_prefix_v6") or 100),
        "irr_as_set": (ctx.get("member") or {}).get("irr_as_set") or f"AS{ctx['asn']}",
    }
    gen_settings = dict(s)
    gen_settings["vlan_id"] = ctx["vlan_id"]
    gen_settings["rs1_ipv4"] = rs1_v4
    gen_settings["rs1_ipv6"] = rs1_v6

    vendor_instructions: dict[str, str] = {}
    if _generate_vendor_config is not None and ctx["asn"] > 0:
        for vendor in ("mikrotik", "bird2", "frr", "arista"):
            try:
                vendor_instructions[vendor] = _generate_vendor_config(vendor, member_for_gen, gen_settings)
            except Exception:
                pass

    vendor_instructions.setdefault(
        "cisco",
        (
            f"! {ixp_short} Cisco IOS-XE / IOS-XR Peering Snippet (AS{ctx['asn']})\n"
            f"interface TenGigE0/0/0/0.{ctx['vlan_id']}\n"
            f" encapsulation dot1q {ctx['vlan_id']}\n"
            f" mtu {mtu}\n"
            + (f" ipv4 address {ctx['ipv4']} 255.255.255.0\n" if ctx["ipv4"] else "")
            + (f" ipv6 address {ctx['ipv6']}/64\n" if ctx["ipv6"] else "")
            + f"router bgp {ctx['asn']}\n"
            + (f" neighbor {rs1_v4} remote-as {ixp_asn}\n" if ctx["ipv4"] else "")
            + (f" neighbor {rs1_v6} remote-as {ixp_asn}\n" if ctx["ipv6"] else "")
        ),
    )
    vendor_instructions.setdefault(
        "juniper",
        (
            f"# {ixp_short} Juniper Junos Peering Snippet (AS{ctx['asn']})\n"
            f"set interfaces xe-0/0/0 unit {ctx['vlan_id']} vlan-id {ctx['vlan_id']}\n"
            + (f"set interfaces xe-0/0/0 unit {ctx['vlan_id']} family inet address {ctx['ipv4']}/24\n" if ctx["ipv4"] else "")
            + (f"set interfaces xe-0/0/0 unit {ctx['vlan_id']} family inet6 address {ctx['ipv6']}/64\n" if ctx["ipv6"] else "")
            + (f"set protocols bgp group {ixp_short.lower()}-rs-v4 neighbor {rs1_v4} peer-as {ixp_asn}\n" if ctx["ipv4"] else "")
            + (f"set protocols bgp group {ixp_short.lower()}-rs-v6 neighbor {rs1_v6} peer-as {ixp_asn}\n" if ctx["ipv6"] else "")
        ),
    )

    sub = ctx["subscription"]
    return {
        "subscription_id": ctx["subscription_id"],
        "tenant_id": ctx["tenant_id"],
        "service_type": ctx["service_type"],
        "service_status": ctx["service_status"],
        "delivered_at": sub.get("delivered_at") or None,
        "trial_ends_at": sub.get("trial_ends_at") or None,
        "asn": ctx["asn"],
        "member_name": ctx["member_name"],
        "pop_name": ctx["pop_name"],
        "vlan_id": ctx["vlan_id"],
        "port_name": ctx["port_name"],
        "speed_mbps": ctx["speed_mbps"],
        "assigned_ipv4": ctx["ipv4"],
        "assigned_ipv6": ctx["ipv6"],
        "peering_lan_v4": lan_v4,
        "peering_lan_v6": lan_v6,
        "mtu": mtu,
        "ixp_asn": ixp_asn,
        "route_servers": {"ipv4": rs_v4_list, "ipv6": rs_v6_list},
        "bgp_communities": bgp_communities,
        "vendor_instructions": vendor_instructions,
        "security_reminders": [
            "Disable Proxy ARP, IPv6 Router Advertisements (RA), DHCP/DHCPv6, STP, LLDP, and CDP on the peering VLAN.",
            "Publish valid RPKI ROAs and IRR route/route6 objects before announcing prefixes to Route Servers.",
            "Enforce BGP maximum-prefix limits and drop bogons/default routes.",
        ],
    }


def _assert_subscription_access(conn: sqlite3.Connection, user: dict, ctx: dict[str, Any]) -> None:
    if (user.get("role") or "").lower() in ("admin", "superadmin"):
        return
    uid = str(user.get("sub") or "")
    if ctx.get("user_id") and str(ctx["user_id"]) == uid:
        return
    if uid.isdigit():
        urow = conn.execute("SELECT active_asn, peeringdb_asns FROM users WHERE id=?", (int(uid),)).fetchone()
        if urow:
            pdb_asns = {int(x) for x in _jloads(urow["peeringdb_asns"], []) if str(x).isdigit()}
            if ctx["asn"] and (int(urow["active_asn"] or 0) == ctx["asn"] or ctx["asn"] in pdb_asns):
                return
    raise HTTPException(403, "You do not have access to this subscription.")


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class EnqueueProvisioningBody(BaseModel):
    tenant_id: int = 1
    trigger: str = "manual_admin"
    simulate_fail_step: Optional[str] = None
    simulate_rollback_fail: bool = False


class ConfirmCrossConnectBody(BaseModel):
    cross_connect_confirmed: bool = True
    link_up_confirmed: bool = True
    patch_panel_ref: str = ""
    switch_port: str = ""
    optical_rx_dbm: Optional[float] = None
    note: str = ""


class CompleteManualJobBody(BaseModel):
    delivered: bool = True
    note: str = ""


class RunQualityCheckBody(BaseModel):
    tenant_id: int = 1
    trigger: str = "manual_admin"
    telemetry_override: Optional[dict[str, Any]] = None


class QualityThresholdUpsertBody(BaseModel):
    tenant_id: int = 1
    pop_id: str = "*"
    package_id: str = "*"
    mtu_min: Optional[int] = Field(default=None, ge=576, le=9216)
    max_latency_ms: Optional[float] = Field(default=None, ge=0.1, le=5000.0)
    max_loss_pct: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    expect_ipv4: Optional[bool] = None
    expect_ipv6: Optional[bool] = None
    expect_bgp_v4: Optional[bool] = None
    expect_bgp_v6: Optional[bool] = None
    member_announces_routes: Optional[bool] = None


# ---------------------------------------------------------------------------
# Public API 3: build_provisioning_router
# ---------------------------------------------------------------------------
def build_provisioning_router(require_user, require_admin) -> APIRouter:
    r = APIRouter(prefix="/api/v1", tags=["commerce-provisioning"])

    @r.get("/admin/commerce/provisioning/jobs")
    def list_provisioning_jobs(
        tenant_id: int = Query(default=1),
        status: str = Query(default=""),
        job_type: str = Query(default=""),
        limit: int = Query(default=50, ge=1, le=200),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            sql = "SELECT * FROM provisioning_jobs WHERE tenant_id=?"
            params: list[Any] = [tenant_id]
            if status:
                sql += " AND status=?"
                params.append(status.strip())
            if job_type:
                sql += " AND job_type=?"
                params.append(job_type.strip())
            sql += " ORDER BY id DESC LIMIT ?"
            params.append(limit)
            rows = [dict(x) for x in conn.execute(sql, params).fetchall()]
            for item in rows:
                item["preflight"] = _jloads(item.pop("preflight_json", "{}"), {})
                item["rollback_plan"] = _jloads(item.pop("rollback_plan_json", "{}"), {})
                item["execution_log"] = _jloads(item.pop("execution_log_json", "[]"), [])
            return {"ok": True, "jobs": rows}
        finally:
            conn.close()

    @r.get("/admin/commerce/provisioning/{job_id}")
    def get_provisioning_job(job_id: int, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            row = conn.execute("SELECT * FROM provisioning_jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Provisioning job not found.")
            item = dict(row)
            item["preflight"] = _jloads(item.pop("preflight_json", "{}"), {})
            item["rollback_plan"] = _jloads(item.pop("rollback_plan_json", "{}"), {})
            item["execution_log"] = _jloads(item.pop("execution_log_json", "[]"), [])
            return {"ok": True, "job": item}
        finally:
            conn.close()

    @r.post("/admin/commerce/provisioning/orders/{order_id}/enqueue")
    def admin_enqueue_provisioning(
        order_id: int,
        body: EnqueueProvisioningBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            res = enqueue_provisioning_for_order(
                conn,
                order_id=order_id,
                tenant_id=body.tenant_id,
                trigger=body.trigger,
                simulate_fail_step=body.simulate_fail_step,
                simulate_rollback_fail=body.simulate_rollback_fail,
            )
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "provisioning_enqueue",
                "order",
                order_id,
                f"job_id={res.get('job_id')} status={res.get('status')} replay={res.get('idempotent_replay')}",
                request.client.host if request.client else "",
            )
            return res
        except ValueError as ve:
            raise HTTPException(404, str(ve))
        finally:
            conn.close()

    @r.post("/admin/commerce/provisioning/{job_id}/confirm-cross-connect")
    def confirm_physical_cross_connect(
        job_id: int,
        body: ConfirmCrossConnectBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        """Admin confirms physical cross-connect & link up for ix_port (`physical_port_loa`).
        ONLY now does the service transition to active and start delivered_at / trial_ends_at!
        """
        if not body.cross_connect_confirmed or not body.link_up_confirmed:
            raise HTTPException(
                400,
                "Both cross_connect_confirmed=True and link_up_confirmed=True are required before activating a physical port.",
            )
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            row = conn.execute("SELECT * FROM provisioning_jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Provisioning job not found.")
            job = dict(row)
            if job["job_type"] != "physical_port_loa":
                raise HTTPException(400, f"Job #{job_id} has type '{job['job_type']}', expected 'physical_port_loa'.")
            if job["status"] == "completed":
                return {
                    "ok": True,
                    "idempotent_replay": True,
                    "job_id": job_id,
                    "status": "completed",
                    "execution_log": _jloads(job["execution_log_json"], []),
                }

            now_iso = _utc_iso()
            exec_log = _jloads(job["execution_log_json"], [])
            if not isinstance(exec_log, list):
                exec_log = [exec_log]

            order = None
            if job.get("order_id"):
                orow = conn.execute("SELECT * FROM orders WHERE id=?", (int(job["order_id"]),)).fetchone()
                if orow:
                    order = dict(orow)

            sub_id = job.get("subscription_id")
            product: dict[str, Any] = {}
            if sub_id:
                srow = conn.execute("SELECT * FROM service_subscriptions WHERE id=?", (int(sub_id),)).fetchone()
                if srow:
                    if srow["product_id"]:
                        pr = conn.execute("SELECT * FROM catalog_products WHERE id=?", (int(srow["product_id"]),)).fetchone()
                        if pr:
                            product = dict(pr)
                    if body.switch_port:
                        conn.execute(
                            "UPDATE service_subscriptions SET switch_port=?, updated_at=? WHERE id=?",
                            (body.switch_port.strip(), now_iso, int(sub_id)),
                        )

            delivery = (
                _stamp_delivery_and_trial_clock(conn, int(sub_id), product, order=order, delivered_at_iso=now_iso)
                if sub_id
                else {"activated": False}
            )
            exec_log.append(
                {
                    "event": "cross_connect_confirmed",
                    "physical_cross_connect_confirmed": True,
                    "link_up_confirmed": True,
                    "patch_panel_ref": body.patch_panel_ref,
                    "switch_port": body.switch_port,
                    "optical_rx_dbm": body.optical_rx_dbm,
                    "confirmed_by": admin.get("email", "admin"),
                    "confirmed_at": now_iso,
                    "note": body.note,
                    "delivery": delivery,
                }
            )
            conn.execute(
                "UPDATE provisioning_jobs SET status='completed', execution_log_json=?, updated_at=? WHERE id=?",
                (_jdumps(exec_log), now_iso, job_id),
            )
            conn.commit()

            qc = None
            if sub_id:
                try:
                    qc = run_quality_checks_for_subscription(conn, int(sub_id), int(job["tenant_id"]), trigger="cross_connect_confirmed")
                except Exception as exc:
                    qc = {"ok": False, "error": str(exc)}

            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "confirm_cross_connect",
                "provisioning_job",
                job_id,
                f"Confirmed physical cross-connect & link up for sub={sub_id}",
                request.client.host if request.client else "",
            )
            return {
                "ok": True,
                "job_id": job_id,
                "status": "completed",
                "delivery": delivery,
                "quality_check": qc,
            }
        finally:
            conn.close()

    @r.post("/admin/commerce/provisioning/{job_id}/complete-manual")
    def complete_manual_provisioning_job(
        job_id: int,
        body: CompleteManualJobBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        """Complete a manual NOC job (`manual_transit`, `manual_decommission`, `manual_suspend_review`)."""
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            row = conn.execute("SELECT * FROM provisioning_jobs WHERE id=?", (job_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Provisioning job not found.")
            job = dict(row)
            if job["status"] == "completed":
                return {"ok": True, "idempotent_replay": True, "job_id": job_id, "status": "completed"}

            now_iso = _utc_iso()
            delivery = None
            if body.delivered and job["job_type"] == "manual_transit" and job.get("subscription_id"):
                order = None
                if job.get("order_id"):
                    orow = conn.execute("SELECT * FROM orders WHERE id=?", (int(job["order_id"]),)).fetchone()
                    if orow:
                        order = dict(orow)
                delivery = _stamp_delivery_and_trial_clock(conn, int(job["subscription_id"]), {}, order=order, delivered_at_iso=now_iso)

            exec_log = _jloads(job["execution_log_json"], [])
            if not isinstance(exec_log, list):
                exec_log = [exec_log]
            exec_log.append(
                {
                    "event": "manual_completed",
                    "completed_by": admin.get("email", "admin"),
                    "completed_at": now_iso,
                    "note": body.note,
                    "delivery": delivery,
                }
            )
            conn.execute(
                "UPDATE provisioning_jobs SET status='completed', execution_log_json=?, updated_at=? WHERE id=?",
                (_jdumps(exec_log), now_iso, job_id),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "complete_manual_provisioning",
                "provisioning_job",
                job_id,
                f"job_type={job['job_type']} note={body.note}",
                request.client.host if request.client else "",
            )
            return {"ok": True, "job_id": job_id, "status": "completed", "delivery": delivery}
        finally:
            conn.close()

    @r.get("/commerce/subscriptions/{sub_id}/peering-instructions")
    def get_peering_instructions(
        sub_id: int,
        tenant_id: int = Query(default=1),
        user=Depends(require_user),
    ):
        """Secure member connection card: VLAN ID, assigned IPv4/IPv6, address-family RS IPs, MTU, BGP communities, vendor configs."""
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            ctx = _load_subscription_context(conn, sub_id, tenant_id)
            _assert_subscription_access(conn, user, ctx)
            return {"ok": True, "peering_instructions": _build_peering_instructions(conn, ctx)}
        except ValueError as ve:
            raise HTTPException(404, str(ve))
        finally:
            conn.close()

    @r.post("/admin/commerce/quality-checks/subscriptions/{sub_id}/run")
    def admin_run_quality_check(
        sub_id: int,
        body: RunQualityCheckBody,
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            return run_quality_checks_for_subscription(
                conn,
                subscription_id=sub_id,
                tenant_id=body.tenant_id,
                trigger=body.trigger,
                telemetry_override=body.telemetry_override,
            )
        except ValueError as ve:
            raise HTTPException(404, str(ve))
        finally:
            conn.close()

    @r.get("/commerce/subscriptions/{sub_id}/quality-checks")
    def list_subscription_quality_checks(
        sub_id: int,
        tenant_id: int = Query(default=1),
        limit: int = Query(default=20, ge=1, le=100),
        user=Depends(require_user),
    ):
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            ctx = _load_subscription_context(conn, sub_id, tenant_id)
            _assert_subscription_access(conn, user, ctx)
            rows = conn.execute(
                "SELECT * FROM quality_test_runs WHERE tenant_id=? AND subscription_id=? ORDER BY id DESC LIMIT ?",
                (tenant_id, sub_id, limit),
            ).fetchall()
            items = []
            for row in rows:
                d = dict(row)
                d["overall_passed"] = bool(d["overall_passed"])
                d["ipv4_passed"] = bool(d["ipv4_passed"])
                d["ipv6_passed"] = bool(d["ipv6_passed"])
                d["checks"] = _jloads(d.pop("checks_json", "{}"), {})
                d["thresholds"] = _jloads(d.pop("thresholds_json", "{}"), {})
                items.append(d)
            return {"ok": True, "subscription_id": sub_id, "checks": items}
        except ValueError as ve:
            raise HTTPException(404, str(ve))
        finally:
            conn.close()

    @r.get("/admin/commerce/quality-thresholds")
    def list_quality_thresholds(
        tenant_id: int = Query(default=1),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            rows = [
                dict(x)
                for x in conn.execute(
                    "SELECT * FROM quality_thresholds WHERE tenant_id=? ORDER BY pop_id ASC, package_id ASC",
                    (tenant_id,),
                ).fetchall()
            ]
            return {"ok": True, "thresholds": rows, "undefined_label": NOT_CONFIGURED_LABEL}
        finally:
            conn.close()

    @r.put("/admin/commerce/quality-thresholds")
    def upsert_quality_threshold(
        body: QualityThresholdUpsertBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            ensure_provisioning_schema(conn)
            now_iso = _utc_iso()
            b2i = lambda v: (None if v is None else (1 if v else 0))
            conn.execute(
                """INSERT INTO quality_thresholds (
                       tenant_id, pop_id, package_id, mtu_min, max_latency_ms, max_loss_pct,
                       expect_ipv4, expect_ipv6, expect_bgp_v4, expect_bgp_v6,
                       member_announces_routes, updated_at
                   ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                   ON CONFLICT(tenant_id, pop_id, package_id) DO UPDATE SET
                       mtu_min=excluded.mtu_min,
                       max_latency_ms=excluded.max_latency_ms,
                       max_loss_pct=excluded.max_loss_pct,
                       expect_ipv4=excluded.expect_ipv4,
                       expect_ipv6=excluded.expect_ipv6,
                       expect_bgp_v4=excluded.expect_bgp_v4,
                       expect_bgp_v6=excluded.expect_bgp_v6,
                       member_announces_routes=excluded.member_announces_routes,
                       updated_at=excluded.updated_at""",
                (
                    body.tenant_id,
                    body.pop_id.strip() or "*",
                    body.package_id.strip() or "*",
                    body.mtu_min,
                    body.max_latency_ms,
                    body.max_loss_pct,
                    b2i(body.expect_ipv4),
                    b2i(body.expect_ipv6),
                    b2i(body.expect_bgp_v4),
                    b2i(body.expect_bgp_v6),
                    b2i(body.member_announces_routes),
                    now_iso,
                ),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "upsert_quality_threshold",
                "quality_thresholds",
                f"{body.tenant_id}:{body.pop_id}:{body.package_id}",
                "Updated PoP/package quality threshold configuration",
                request.client.host if request.client else "",
            )
            return {
                "ok": True,
                "resolved": _resolve_thresholds(conn, body.tenant_id, body.pop_id, body.package_id),
            }
        finally:
            conn.close()

    return r
