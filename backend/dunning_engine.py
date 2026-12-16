#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Stage 4 — Idempotent +7d Suspend / +30d Cancel Dunning & Lifecycle Engine.

Integrates natively with `commerce_core.py` unified tables in `openix.db`:
- `merchant_tenants` (`timezone`, `pre_notice_days_json`, `suspend_days_after_due`, `cancel_days_after_due`)
- `service_subscriptions` (`is_shared_resource`, `manually_managed`, `service_status`, `suspended_at`, `cancelled_at`)
- `invoices` (`status`, `due_at`, `deferred_until`, `deferred_by`, `deferral_reason`)
- `payments` (`payment_status`)
- `inventory_reservations` (`order_id`, `status`)
- `dunning_events` (`UNIQUE(tenant_id, invoice_id, stage, dry_run)`, `status`, `detail_json`)
- `provisioning_jobs` (NOC manual review / manual decommission tasks with `status='waiting_manual'`)

Safety Guarantees:
1. Default OFF (`dunning_auto_enabled = False`). Automated runs are blocked unless explicitly enabled
   (Dry-Run preview is always available to admins).
2. Disputed payment freeze (`invoices.status == 'disputed'`) & authorized deferral (`deferred_until > now`)
   NEVER suspend or cancel services.
3. Strict idempotency via `dunning_events(UNIQUE(tenant_id, invoice_id, stage, dry_run))` so re-running
   the scheduler 10 times executes every stage AT MOST ONCE.
4. Pre-suspend single-service blast-radius check verifies `is_shared_resource == 0`, `manually_managed == 0`,
   and isolated single-member VLAN target — shared/unsafe resources NEVER auto-suspend and escalate to NOC.
5. Suspension preserves VLAN, IPv4, IPv6, and port assignments; verified payment while `suspended` restores
   the exact same preserved resources and triggers IPv4/IPv6 quality re-tests.
6. +30d cancellation checks in-flight payments (`initiated`, `pending_3ds`, `authorized`), ONLY auto-deprovisions
   exclusively owned member `ix_vlan` objects, NEVER auto-deletes shared/manual objects / `ix_port` / `ip_transit`
   (opens NOC manual decommission job instead), NEVER deletes invoices or payments (immutable ledger), and
   late payments after `cancelled` NEVER auto-reopen the old port.
"""
from __future__ import annotations

import datetime
import json
import sqlite3
from typing import Any, Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field

from commerce_core import ensure_commerce_schema
from database import get_conn, get_settings_dict, record_audit, set_setting
from ix_provisioning import (
    deprovision_service_via_adapter,
    ensure_provisioning_schema,
    reactivate_service_via_adapter,
    run_quality_checks_for_subscription,
    suspend_service_via_adapter,
)
from notifier import emit_notification


DEFAULT_PRE_NOTICE_DAYS = [7, 3, 1]
DEFAULT_SUSPEND_DAYS = 7
DEFAULT_CANCEL_DAYS = 30
INFLIGHT_PAYMENT_STATUSES = ("initiated", "pending_3ds", "authorized")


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


def _resolve_tz(tz_name: str) -> datetime.tzinfo:
    name = (tz_name or "UTC").strip() or "UTC"
    try:
        return ZoneInfo(name)
    except Exception:
        return datetime.timezone.utc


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


# ---------------------------------------------------------------------------
# Schema Initialization (Idempotent, Shared with commerce_core.py)
# ---------------------------------------------------------------------------
def ensure_dunning_schema(conn: Optional[sqlite3.Connection] = None) -> None:
    """Ensure unified commerce tables + per-tenant dunning toggle table exist."""
    own = conn is None
    if own:
        conn = get_conn()
    try:
        ensure_commerce_schema(conn)
        if not own:
            has_tbl = conn.execute(
                "SELECT 1 FROM sqlite_master WHERE type='table' AND name='dunning_tenant_flags'"
            ).fetchone()
            if has_tbl:
                return
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS dunning_tenant_flags (
                tenant_id INTEGER PRIMARY KEY,
                dunning_auto_enabled INTEGER NOT NULL DEFAULT 0,
                updated_by TEXT NOT NULL DEFAULT '',
                updated_at TEXT NOT NULL
            );
            """
        )
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES ('dunning_auto_enabled', 'false')"
        )
        if own:
            conn.commit()
    finally:
        if own:
            conn.close()


# ---------------------------------------------------------------------------
# Policy Loader (Synced Directly with `merchant_tenants` + Default-OFF Toggle)
# ---------------------------------------------------------------------------
def get_dunning_policy(conn: sqlite3.Connection, tenant_id: int) -> dict[str, Any]:
    ensure_dunning_schema(conn)
    trow = conn.execute("SELECT * FROM merchant_tenants WHERE id=?", (tenant_id,)).fetchone()
    tz_name = "UTC"
    pre_days = list(DEFAULT_PRE_NOTICE_DAYS)
    suspend_days = DEFAULT_SUSPEND_DAYS
    cancel_days = DEFAULT_CANCEL_DAYS
    updated_at = ""

    if trow:
        td = dict(trow)
        tz_name = (td.get("timezone") or "UTC").strip()
        raw_pre = _jloads(td.get("pre_notice_days_json"), DEFAULT_PRE_NOTICE_DAYS)
        cleaned_pre = sorted({int(x) for x in raw_pre if int(x) > 0}, reverse=True)
        if cleaned_pre:
            pre_days = cleaned_pre
        suspend_days = max(1, int(td.get("suspend_days_after_due") or DEFAULT_SUSPEND_DAYS))
        cancel_days = max(2, int(td.get("cancel_days_after_due") or DEFAULT_CANCEL_DAYS))
        updated_at = td.get("updated_at") or ""

    frow = conn.execute("SELECT * FROM dunning_tenant_flags WHERE tenant_id=?", (tenant_id,)).fetchone()
    if frow:
        auto_enabled = bool(int(frow["dunning_auto_enabled"]))
        updated_by = frow["updated_by"] or ""
        updated_at = frow["updated_at"] or updated_at
    else:
        settings = get_settings_dict(conn)
        auto_enabled = bool(settings.get("dunning_auto_enabled", False))
        updated_by = ""

    return {
        "tenant_id": tenant_id,
        "dunning_auto_enabled": auto_enabled,
        "timezone": tz_name,
        "pre_notice_days": pre_days,
        "suspend_days_after_due": suspend_days,
        "cancel_days_after_due": cancel_days,
        "updated_by": updated_by,
        "updated_at": updated_at,
    }


# ---------------------------------------------------------------------------
# Safety Checks: Blast Radius (+7d) & In-Flight Payment / Decommission (+30d)
# ---------------------------------------------------------------------------
def _lookup_invoice_buyer_email(conn: sqlite3.Connection, invoice_id: int) -> str:
    if not invoice_id:
        return ""
    try:
        r = conn.execute("SELECT buyer_snapshot_json, user_id FROM invoices WHERE id=?", (int(invoice_id),)).fetchone()
        if not r:
            return ""
        snap = _jloads(r["buyer_snapshot_json"], {})
        if isinstance(snap, dict):
            em = str(snap.get("email") or "").strip()
            if "@" in em:
                return em
        if r["user_id"]:
            u = conn.execute("SELECT email FROM users WHERE id=?", (int(r["user_id"]),)).fetchone()
            if u and u["email"] and "@" in str(u["email"]):
                return str(u["email"]).strip()
    except Exception:
        pass
    return ""


def _load_subscription_for_invoice(conn: sqlite3.Connection, inv: dict[str, Any]) -> Optional[dict[str, Any]]:
    sub_id = inv.get("subscription_id")
    if sub_id:
        row = conn.execute("SELECT * FROM service_subscriptions WHERE id=?", (int(sub_id),)).fetchone()
        if row:
            return dict(row)
    if inv.get("order_id"):
        row = conn.execute(
            "SELECT * FROM service_subscriptions WHERE order_id=? ORDER BY id DESC LIMIT 1",
            (int(inv["order_id"]),),
        ).fetchone()
        if row:
            return dict(row)
    return None


def _check_single_service_blast_radius(
    conn: sqlite3.Connection,
    sub: Optional[dict[str, Any]],
) -> dict[str, Any]:
    """Pre-Suspend Single-Service Blast-Radius Safety Check:
    Verifies:
    - `is_shared_resource == 0` and `manually_managed == 0`
    - Target is ONLY an isolated single-member `ix_vlan` (never shared trunk,
      another member's port, physical switch uplink, or global BGP config).
    - No other active subscription shares the same `(switch_id, switch_port, vlan_id)`.
    """
    if not sub:
        return {
            "safe": False,
            "is_shared_resource": True,
            "reason": "Subscription record missing; cannot verify isolated single-member blast radius.",
        }

    if bool(int(sub.get("is_shared_resource") or 0)):
        return {
            "safe": False,
            "is_shared_resource": True,
            "reason": "Subscription has is_shared_resource=1; automated suspend is prohibited.",
        }

    if bool(int(sub.get("manually_managed") or 0)):
        return {
            "safe": False,
            "is_shared_resource": False,
            "reason": "Subscription has manually_managed=1; requires manual NOC review.",
        }

    product_type = str(sub.get("product_type") or "ix_port").strip().lower()
    if product_type not in ("ix_vlan", "capacity_upgrade"):
        return {
            "safe": False,
            "is_shared_resource": False,
            "reason": f"Product type '{product_type}' is not an isolated single-member VLAN; requires manual NOC review.",
        }

    access_type = str(sub.get("access_type") or "").strip().lower()
    if access_type in ("shared_trunk", "switch_uplink", "global_bgp", "transit_hand_off"):
        return {
            "safe": False,
            "is_shared_resource": True,
            "reason": f"Access type '{access_type}' exceeds single-member VLAN blast radius.",
        }

    sub_id = int(sub["id"])
    vlan_id = sub.get("vlan_id")
    switch_port = (sub.get("switch_port") or "").strip()
    switch_id = sub.get("switch_id")

    # Verify no OTHER active/suspended subscription shares the exact same (switch_id, switch_port, vlan_id)
    if vlan_id and switch_port:
        if switch_id:
            other = conn.execute(
                """SELECT COUNT(*) AS c FROM service_subscriptions
                   WHERE id!=? AND switch_id=? AND switch_port=? AND vlan_id=?
                     AND service_status NOT IN ('cancelled', 'terminated')""",
                (sub_id, switch_id, switch_port, vlan_id),
            ).fetchone()
        else:
            other = conn.execute(
                """SELECT COUNT(*) AS c FROM service_subscriptions
                   WHERE id!=? AND switch_port=? AND vlan_id=?
                     AND service_status NOT IN ('cancelled', 'terminated')""",
                (sub_id, switch_port, vlan_id),
            ).fetchone()
        if other and int(other["c"]) > 0:
            return {
                "safe": False,
                "is_shared_resource": True,
                "reason": f"VLAN {vlan_id} on {switch_port} is referenced by {other['c']} other active subscription(s); auto-suspend blocked.",
            }

    return {
        "safe": True,
        "is_shared_resource": False,
        "target_scope": "single_member_isolated_vlan",
        "subscription_id": sub_id,
        "vlan_id": vlan_id,
        "switch_port": switch_port,
        "reason": "Verified isolated single-member VLAN with is_shared_resource=0 and manually_managed=0.",
    }


def _has_inflight_payment(conn: sqlite3.Connection, invoice_id: int) -> Optional[dict[str, Any]]:
    placeholders = ",".join("?" for _ in INFLIGHT_PAYMENT_STATUSES)
    row = conn.execute(
        f"SELECT id, payment_status, created_at FROM payments WHERE invoice_id=? AND payment_status IN ({placeholders}) ORDER BY id DESC LIMIT 1",
        [invoice_id, *INFLIGHT_PAYMENT_STATUSES],
    ).fetchone()
    return dict(row) if row else None


def _create_noc_manual_job(
    conn: sqlite3.Connection,
    tenant_id: int,
    invoice_id: int,
    sub: Optional[dict[str, Any]],
    job_type: str,
    idempotency_key: str,
    work_order: dict[str, Any],
) -> int:
    ensure_provisioning_schema(conn)
    existing = conn.execute(
        "SELECT id FROM provisioning_jobs WHERE idempotency_key=?",
        (idempotency_key,),
    ).fetchone()
    if existing:
        return int(existing["id"])

    now_iso = _utc_iso()
    sub_id = sub["id"] if sub else None
    order_id = sub.get("order_id") if sub else None
    cur = conn.execute(
        """INSERT INTO provisioning_jobs (
               tenant_id, order_id, subscription_id, job_type, status, attempt_count,
               idempotency_key, preflight_json, config_diff, rollback_plan_json,
               execution_log_json, adapter_mode, error_detail, created_at, updated_at
           ) VALUES (?, ?, ?, ?, 'waiting_manual', 1, ?, '{}', '', '{}', ?, 'simulated', '', ?, ?)""",
        (tenant_id, order_id, sub_id, job_type, idempotency_key, _jdumps([work_order]), now_iso, now_iso),
    )
    return int(cur.lastrowid)


def _create_noc_review_ticket(
    conn: sqlite3.Connection,
    subject: str,
    body: str,
    asn: Optional[int] = None,
) -> Optional[int]:
    existing = conn.execute(
        "SELECT id FROM tickets WHERE subject=? AND status IN ('open','in_progress','waiting') LIMIT 1",
        (subject,),
    ).fetchone()
    if existing:
        return int(existing["id"])
    now_iso = _utc_iso()
    ur = conn.execute("SELECT id FROM users ORDER BY id ASC LIMIT 1").fetchone()
    uid = int(ur["id"]) if ur else 0
    cur = conn.execute(
        """INSERT INTO tickets (user_id, user_email, user_name, asn, category, subject, priority, status, created_at, updated_at)
           VALUES (?, 'noc@openix.local', 'OpenIX Dunning Engine', ?, 'Billing / NOC Safety', ?, 'high', 'open', ?, ?)""",
        (uid, asn, subject, now_iso, now_iso),
    )
    tid = int(cur.lastrowid)
    conn.execute(
        """INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at)
           VALUES (?, ?, 'OpenIX Dunning Engine', 'system', ?, ?)""",
        (tid, uid, body, now_iso),
    )
    return tid


# ---------------------------------------------------------------------------
# Public API 1: evaluate_dunning_plan
# ---------------------------------------------------------------------------
def evaluate_dunning_plan(
    conn: sqlite3.Connection,
    tenant_id: int,
    now_utc: Optional[datetime.datetime | str] = None,
    dry_run: bool = True,
) -> dict[str, Any]:
    """Compute exact dunning actions for open/overdue invoices of `tenant_id` at `now_utc`.
    Respects operator timezone (`ZoneInfo`), disputed freeze, authorized deferral,
    blast-radius check, in-flight payment check, and existing live `dunning_events` idempotency.
    """
    ensure_dunning_schema(conn)
    policy = get_dunning_policy(conn, tenant_id)
    now_dt = _parse_utc(now_utc) or _utc_now()
    tz = _resolve_tz(policy["timezone"])
    now_local_date = now_dt.astimezone(tz).date()

    rows = conn.execute(
        "SELECT * FROM invoices WHERE tenant_id=? ORDER BY id ASC",
        (tenant_id,),
    ).fetchall()

    plan_items: list[dict[str, Any]] = []
    counts = {
        "total_evaluated": 0,
        "actionable": 0,
        "frozen_disputed": 0,
        "deferred": 0,
        "already_executed": 0,
        "blocked": 0,
    }

    for r in rows:
        inv = dict(r)
        inv_id = int(inv["id"])
        status = str(inv.get("status") or "").strip().lower()
        if status in ("paid", "void", "refunded", "draft"):
            continue
        if int(inv.get("total_minor") or 0) <= 0:
            continue

        counts["total_evaluated"] += 1
        sub = _load_subscription_for_invoice(conn, inv)
        if sub and str(sub.get("billing_cycle") or "").strip().lower() == "lifetime_free":
            continue
        sub_id = int(sub["id"]) if sub else inv.get("subscription_id")
        sub_status = str(sub.get("service_status") or "unknown").strip().lower() if sub else "none"

        due_dt = _parse_utc(inv.get("due_at"))
        if not due_dt:
            continue
        due_local_date = due_dt.astimezone(tz).date()
        days_past_due = (now_local_date - due_local_date).days

        # Exception 1: Disputed or explicitly dunning-frozen invoice -> NEVER suspends or cancels!
        if status == "disputed" or int(inv.get("dunning_frozen") or 0) == 1:
            counts["frozen_disputed"] += 1
            plan_items.append(
                {
                    "invoice_id": inv_id,
                    "invoice_number": inv.get("invoice_number") or "",
                    "subscription_id": sub_id,
                    "invoice_status": status,
                    "service_status": sub_status,
                    "due_local_date": due_local_date.isoformat(),
                    "days_past_due": days_past_due,
                    "stage": "disputed_frozen",
                    "action": "freeze_disputed",
                    "eligible": False,
                    "reason": "Invoice is disputed or dunning-frozen; suspension and cancellation are strictly frozen.",
                }
            )
            continue

        # Exception 2: Authorized deferral (`invoices.deferred_until > now`)
        deferred_dt = _parse_utc(inv.get("deferred_until"))
        if deferred_dt and deferred_dt > now_dt:
            counts["deferred"] += 1
            plan_items.append(
                {
                    "invoice_id": inv_id,
                    "invoice_number": inv.get("invoice_number") or "",
                    "subscription_id": sub_id,
                    "invoice_status": status,
                    "service_status": sub_status,
                    "due_local_date": due_local_date.isoformat(),
                    "days_past_due": days_past_due,
                    "stage": "deferred",
                    "action": "skip_deferred",
                    "eligible": False,
                    "deferred_until": _utc_iso(deferred_dt),
                    "reason": f"Authorized deferral active until {_utc_iso(deferred_dt)} ({inv.get('deferral_reason') or 'admin deferral'}).",
                }
            )
            continue

        suspend_days = policy["suspend_days_after_due"]
        cancel_days = policy["cancel_days_after_due"]
        stage = None
        action = None

        if days_past_due < 0:
            days_until_due = -days_past_due
            if days_until_due in policy["pre_notice_days"]:
                stage = f"pre_notice_{days_until_due}d"
                action = "send_pre_notice"
        elif 0 <= days_past_due < suspend_days:
            stage = "overdue_notice"
            action = "send_overdue_notice"
        elif suspend_days <= days_past_due < cancel_days:
            stage = f"suspend_{suspend_days}d"
            action = "suspend_service"
        else:
            stage = f"cancel_{cancel_days}d"
            action = "cancel_and_deprovision"

        if not stage:
            continue

        # Idempotency guard: already executed live for this (tenant_id, invoice_id, stage)?
        already = conn.execute(
            "SELECT id, created_at, status FROM dunning_events WHERE tenant_id=? AND invoice_id=? AND stage=? AND dry_run=0",
            (tenant_id, inv_id, stage),
        ).fetchone()
        if already:
            counts["already_executed"] += 1
            plan_items.append(
                {
                    "invoice_id": inv_id,
                    "invoice_number": inv.get("invoice_number") or "",
                    "subscription_id": sub_id,
                    "invoice_status": status,
                    "service_status": sub_status,
                    "due_local_date": due_local_date.isoformat(),
                    "days_past_due": days_past_due,
                    "stage": stage,
                    "action": action,
                    "eligible": False,
                    "already_executed": True,
                    "executed_at": already["created_at"],
                    "reason": f"Idempotency guard: stage '{stage}' already executed at {already['created_at']}.",
                }
            )
            continue

        item: dict[str, Any] = {
            "invoice_id": inv_id,
            "invoice_number": inv.get("invoice_number") or "",
            "subscription_id": sub_id,
            "invoice_status": status,
            "service_status": sub_status,
            "due_local_date": due_local_date.isoformat(),
            "days_past_due": days_past_due,
            "stage": stage,
            "action": action,
            "eligible": True,
            "already_executed": False,
        }

        if action == "suspend_service":
            blast = _check_single_service_blast_radius(conn, sub)
            item["blast_radius_check"] = blast
            if sub_status in ("suspended", "cancelled"):
                item["eligible"] = False
                item["reason"] = f"Subscription is already '{sub_status}'."
            elif not blast["safe"]:
                item["action"] = "escalate_manual_suspend_review"
                item["reason"] = blast["reason"]
            else:
                item["reason"] = f"Invoice is +{days_past_due}d overdue; safe isolated suspend preserving VLAN/IP/port."

        elif action == "cancel_and_deprovision":
            inflight = _has_inflight_payment(conn, inv_id)
            if inflight:
                counts["blocked"] += 1
                item["eligible"] = False
                item["action"] = "hold_inflight_payment"
                item["inflight_payment"] = inflight
                item["reason"] = (
                    f"Cancellation held: payment #{inflight['id']} is in-flight ({inflight['payment_status']})."
                )
            elif sub_status == "cancelled":
                item["eligible"] = False
                item["reason"] = "Subscription is already cancelled."
            else:
                blast = _check_single_service_blast_radius(conn, sub)
                ptype = str((sub or {}).get("product_type") or "ix_port").strip().lower()
                item["blast_radius_check"] = blast
                if ptype == "ix_vlan" and blast["safe"]:
                    item["deprovision_mode"] = "auto_deprovision_isolated_vlan"
                    item["reason"] = f"Invoice is +{days_past_due}d overdue; exclusively owned ix_vlan will be deprovisioned & reservation released."
                else:
                    item["deprovision_mode"] = "manual_noc_decommission_task"
                    item["reason"] = (
                        f"Invoice is +{days_past_due}d overdue; {ptype} (shared/manual/physical/transit) will NOT be auto-deleted — "
                        "billing cancelled & NOC manual decommission task opened."
                    )

        if item["eligible"]:
            counts["actionable"] += 1
        plan_items.append(item)

    # Record non-mutating dry-run preview entries idempotently (dry_run=1)
    if dry_run and plan_items:
        now_iso = _utc_iso(now_dt)
        for it in plan_items:
            if it.get("stage") in ("disputed_frozen", "deferred"):
                continue
            conn.execute(
                """INSERT INTO dunning_events (
                       tenant_id, invoice_id, subscription_id, stage, dry_run,
                       status, detail_json, created_at
                   ) VALUES (?, ?, ?, ?, 1, 'planned', ?, ?)
                   ON CONFLICT(tenant_id, invoice_id, stage, dry_run) DO UPDATE SET
                       status=excluded.status,
                       detail_json=excluded.detail_json,
                       created_at=excluded.created_at""",
                (tenant_id, it["invoice_id"], it.get("subscription_id"), it["stage"], _jdumps(it), now_iso),
            )
        conn.commit()

    return {
        "ok": True,
        "tenant_id": tenant_id,
        "dry_run": dry_run,
        "as_of_utc": _utc_iso(now_dt),
        "operator_timezone": policy["timezone"],
        "operator_local_date": now_local_date.isoformat(),
        "policy": policy,
        "actions": plan_items,
        "summary": counts,
    }


# ---------------------------------------------------------------------------
# Public API 2: execute_dunning_cycle
# ---------------------------------------------------------------------------
def execute_dunning_cycle(
    conn: sqlite3.Connection,
    tenant_id: int,
    now_utc: Optional[datetime.datetime | str] = None,
    dry_run: bool = False,
    force_manual_run: bool = False,
) -> dict[str, Any]:
    """Execute one idempotent dunning cycle.
    Blocked unless `dunning_auto_enabled=True` OR `force_manual_run=True` OR `dry_run=True`.
    """
    ensure_dunning_schema(conn)
    if dry_run:
        return evaluate_dunning_plan(conn, tenant_id, now_utc=now_utc, dry_run=True)

    policy = get_dunning_policy(conn, tenant_id)
    if not policy["dunning_auto_enabled"] and not force_manual_run:
        return {
            "ok": False,
            "blocked": True,
            "tenant_id": tenant_id,
            "reason": "Automated dunning is OFF by default (dunning_auto_enabled=False). Enable policy or pass force_manual_run=True.",
            "policy": policy,
            "executed": [],
        }

    plan = evaluate_dunning_plan(conn, tenant_id, now_utc=now_utc, dry_run=False)
    now_dt = _parse_utc(now_utc) or _utc_now()
    now_iso = _utc_iso(now_dt)

    executed: list[dict[str, Any]] = []
    skipped: list[dict[str, Any]] = []

    for item in plan["actions"]:
        if not item.get("eligible"):
            skipped.append(item)
            continue

        inv_id = int(item["invoice_id"])
        sub_id = item.get("subscription_id")
        stage = str(item["stage"])
        action = str(item["action"])

        # Atomic idempotency claim via UNIQUE(tenant_id, invoice_id, stage, dry_run=0)
        cur = conn.execute(
            """INSERT OR IGNORE INTO dunning_events (
                   tenant_id, invoice_id, subscription_id, stage, dry_run,
                   status, detail_json, created_at
               ) VALUES (?, ?, ?, ?, 0, 'executing', ?, ?)""",
            (tenant_id, inv_id, sub_id, stage, _jdumps(item), now_iso),
        )
        if cur.rowcount == 0:
            item["already_executed"] = True
            skipped.append(item)
            continue
        event_id = int(cur.lastrowid)

        outcome: dict[str, Any] = {
            "event_id": event_id,
            "invoice_id": inv_id,
            "subscription_id": sub_id,
            "stage": stage,
            "action": action,
            "status": "executed",
        }

        inv_row = conn.execute("SELECT * FROM invoices WHERE id=?", (inv_id,)).fetchone()
        sub = _load_subscription_for_invoice(conn, dict(inv_row)) if inv_row else None
        asn = sub.get("asn") if sub else (inv_row["asn"] if inv_row else None)

        if action == "send_pre_notice":
            emit_notification(
                conn,
                "peering",
                "info",
                f"Payment Reminder ({stage}) - Invoice #{inv_id}",
                f"Invoice #{inv_id} is due on {item['due_local_date']}. Please settle before due date to avoid interruption.",
                meta={"invoice_id": inv_id, "subscription_id": sub_id, "stage": stage},
            )
            outcome["details"] = {"notice_sent": True}

        elif action == "send_overdue_notice":
            conn.execute(
                "UPDATE invoices SET status='overdue', updated_at=? WHERE id=? AND status='open'",
                (now_iso, inv_id),
            )
            emit_notification(
                conn,
                "peering",
                "warning",
                f"Overdue Invoice Notice - Invoice #{inv_id}",
                f"Invoice #{inv_id} is +{item['days_past_due']} day(s) past due. Suspension occurs at +{policy['suspend_days_after_due']}d unless paid or deferred.",
                meta={"invoice_id": inv_id, "subscription_id": sub_id, "stage": stage},
            )
            outcome["details"] = {"notice_sent": True}

        elif action == "escalate_manual_suspend_review":
            job_id = _create_noc_manual_job(
                conn,
                tenant_id=tenant_id,
                invoice_id=inv_id,
                sub=sub,
                job_type="manual_suspend_review",
                idempotency_key=f"dunning-suspend-review:{tenant_id}:{inv_id}",
                work_order={
                    "task": "manual_noc_suspend_blast_radius_review",
                    "invoice_id": inv_id,
                    "subscription_id": sub_id,
                    "reason": item.get("reason"),
                    "blast_radius_check": item.get("blast_radius_check"),
                    "created_at": now_iso,
                },
            )
            tid = _create_noc_review_ticket(
                conn,
                subject=f"[DUNNING-REVIEW][INV-{inv_id}] Shared/Unsafe Resource Blocks Auto-Suspend",
                body=(
                    f"Invoice #{inv_id} reached +{item['days_past_due']}d overdue, but automated suspension was BLOCKED "
                    f"by the single-service blast-radius check.\nReason: {item.get('reason')}\n"
                    f"NOC Manual Job ID: #{job_id}\nSubscription ID: {sub_id}"
                ),
                asn=asn,
            )
            emit_notification(
                conn,
                "security",
                "warning",
                f"Manual NOC Suspend Review Required (Invoice #{inv_id})",
                f"Auto-suspend blocked for Subscription #{sub_id}: {item.get('reason')}",
                meta={"invoice_id": inv_id, "subscription_id": sub_id, "job_id": job_id, "ticket_id": tid},
            )
            outcome["status"] = "escalated_manual"
            outcome["details"] = {"manual_job_id": job_id, "ticket_id": tid, "auto_suspended": False}

        elif action == "suspend_service":
            # Isolated single-member VLAN suspension — PRESERVES VLAN, IPv4, IPv6, and switch_port!
            adapter_res = suspend_service_via_adapter(conn, int(sub_id), tenant_id) if sub_id else {"ok": False}
            if sub_id:
                conn.execute(
                    "UPDATE service_subscriptions SET service_status='suspended', suspended_at=?, updated_at=? WHERE id=?",
                    (now_iso, now_iso, int(sub_id)),
                )
            if sub and sub.get("order_id"):
                conn.execute(
                    "UPDATE orders SET order_status='suspended', updated_at=? WHERE id=?",
                    (now_iso, int(sub["order_id"])),
                )
            _be_str = _lookup_invoice_buyer_email(conn, inv_id)
            emit_notification(
                conn,
                "dunning",
                "warning",
                f"Service Suspended (+{policy['suspend_days_after_due']}d Overdue) - Sub #{sub_id}",
                f"Subscription #{sub_id} suspended due to unpaid Invoice #{inv_id}. VLAN, IPv4, IPv6, and port remain preserved for instant reactivation upon payment.",
                meta={"invoice_id": inv_id, "subscription_id": sub_id, "resources_preserved": True},
                extra_recipients=[_be_str] if "@" in _be_str else None,
            )
            outcome["details"] = {"adapter": adapter_res, "resources_preserved": True}

        elif action == "cancel_and_deprovision":
            deprov_mode = item.get("deprovision_mode")
            if deprov_mode == "auto_deprovision_isolated_vlan" and sub_id:
                adapter_res = deprovision_service_via_adapter(conn, int(sub_id), tenant_id)
                conn.execute(
                    "UPDATE service_subscriptions SET service_status='cancelled', cancelled_at=?, updated_at=? WHERE id=?",
                    (now_iso, now_iso, int(sub_id)),
                )
                if sub and sub.get("order_id"):
                    conn.execute(
                        "UPDATE orders SET order_status='cancelled', updated_at=? WHERE id=?",
                        (now_iso, int(sub["order_id"])),
                    )
                    # Release inventory reservations ONLY for exclusively owned ix_vlan
                    conn.execute(
                        "UPDATE inventory_reservations SET status='released', updated_at=? WHERE order_id=? AND tenant_id=? AND status IN ('active','committed')",
                        (now_iso, int(sub["order_id"]), tenant_id),
                    )
                _be2_str = _lookup_invoice_buyer_email(conn, inv_id)
                emit_notification(
                    conn,
                    "dunning",
                    "critical",
                    f"Service Cancelled & Deprovisioned (+{policy['cancel_days_after_due']}d) - Sub #{sub_id}",
                    f"Subscription #{sub_id} cancelled for unpaid Invoice #{inv_id}. Isolated ix_vlan deprovisioned and inventory released. Invoice/payment ledger preserved immutably.",
                    meta={"invoice_id": inv_id, "subscription_id": sub_id, "deprovision_mode": deprov_mode},
                    extra_recipients=[_be2_str] if "@" in _be2_str else None,
                )
                outcome["details"] = {"adapter": adapter_res, "deprovision_mode": deprov_mode, "inventory_released": True}
            else:
                # Shared / manually managed / ix_port / ip_transit -> NEVER auto-delete! Open NOC manual decommission job!
                if sub_id:
                    conn.execute(
                        "UPDATE service_subscriptions SET service_status='cancelled', cancelled_at=?, updated_at=? WHERE id=?",
                        (now_iso, now_iso, int(sub_id)),
                    )
                if sub and sub.get("order_id"):
                    conn.execute(
                        "UPDATE orders SET order_status='cancelled', updated_at=? WHERE id=?",
                        (now_iso, int(sub["order_id"])),
                    )
                job_id = _create_noc_manual_job(
                    conn,
                    tenant_id=tenant_id,
                    invoice_id=inv_id,
                    sub=sub,
                    job_type="manual_decommission",
                    idempotency_key=f"dunning-decomm:{tenant_id}:{inv_id}",
                    work_order={
                        "task": "manual_noc_decommission_after_30d_cancel",
                        "invoice_id": inv_id,
                        "subscription_id": sub_id,
                        "product_type": (sub or {}).get("product_type") or "unknown",
                        "auto_deleted": False,
                        "reason": item.get("reason"),
                        "created_at": now_iso,
                    },
                )
                emit_notification(
                    conn,
                    "peering",
                    "critical",
                    f"Manual NOC Decommission Opened (+{policy['cancel_days_after_due']}d) - Sub #{sub_id}",
                    f"Subscription #{sub_id} billing cancelled for unpaid Invoice #{inv_id}. Physical/shared/transit objects were NOT auto-deleted; NOC Job #{job_id} queued.",
                    meta={"invoice_id": inv_id, "subscription_id": sub_id, "manual_job_id": job_id},
                )
                outcome["status"] = "escalated_manual"
                outcome["details"] = {"manual_decommission_job_id": job_id, "auto_deleted": False}

        # Immutable accounting ledger: NEVER DELETE rows from invoices or payments!
        conn.execute(
            "UPDATE dunning_events SET status=?, detail_json=? WHERE id=?",
            (outcome["status"], _jdumps(outcome), event_id),
        )
        conn.commit()
        executed.append(outcome)

    return {
        "ok": True,
        "blocked": False,
        "tenant_id": tenant_id,
        "as_of_utc": _utc_iso(now_dt),
        "policy": policy,
        "executed_count": len(executed),
        "skipped_count": len(skipped),
        "executed": executed,
        "skipped": skipped,
    }


# ---------------------------------------------------------------------------
# Public API 3: reactivate_suspended_service
# ---------------------------------------------------------------------------
def reactivate_suspended_service(
    conn: sqlite3.Connection,
    subscription_id: int,
    tenant_id: int,
    reason: str = "payment_verified",
    invoice_id: Optional[int] = None,
) -> dict[str, Any]:
    """Safely restore a `suspended` service with its exact preserved resources,
    trigger IPv4/IPv6 quality re-tests, and record `dunning_events(stage='reactivated')`.

    STRICT GUARD: NEVER auto-reopens a `cancelled` service!
    """
    ensure_dunning_schema(conn)
    row = conn.execute(
        "SELECT * FROM service_subscriptions WHERE id=? AND tenant_id=?",
        (subscription_id, tenant_id),
    ).fetchone()
    if not row:
        raise ValueError(f"Subscription {subscription_id} not found for tenant {tenant_id}.")

    sub = dict(row)
    svc_status = str(sub.get("service_status") or "").strip().lower()

    if svc_status == "cancelled":
        return {
            "ok": False,
            "blocked": True,
            "subscription_id": subscription_id,
            "service_status": "cancelled",
            "reason": "Late payment after cancellation NEVER auto-reopens a cancelled port/service. Issue account credit or create a new order.",
        }

    if svc_status != "suspended":
        return {
            "ok": False,
            "blocked": True,
            "subscription_id": subscription_id,
            "service_status": svc_status,
            "reason": f"Subscription #{subscription_id} is '{svc_status}', not 'suspended'.",
        }

    resolved_inv_id = int(invoice_id or 0)
    if not resolved_inv_id:
        irow = conn.execute(
            "SELECT id FROM invoices WHERE subscription_id=? ORDER BY id DESC LIMIT 1",
            (subscription_id,),
        ).fetchone()
        if not irow and sub.get("order_id"):
            irow = conn.execute(
                "SELECT id FROM invoices WHERE order_id=? ORDER BY id DESC LIMIT 1",
                (int(sub["order_id"]),),
            ).fetchone()
        if irow:
            resolved_inv_id = int(irow["id"])

    now_iso = _utc_iso()
    adapter_res = reactivate_service_via_adapter(conn, subscription_id, tenant_id)
    conn.execute(
        "UPDATE service_subscriptions SET service_status='active', suspended_at='', updated_at=? WHERE id=?",
        (now_iso, subscription_id),
    )
    if sub.get("order_id"):
        conn.execute(
            "UPDATE orders SET order_status='active', updated_at=? WHERE id=?",
            (now_iso, int(sub["order_id"])),
        )

    qc_res = None
    try:
        qc_res = run_quality_checks_for_subscription(conn, subscription_id, tenant_id, trigger="reactivation")
    except Exception as exc:
        qc_res = {"ok": False, "error": str(exc)}

    event_payload = {
        "reason": reason,
        "adapter": adapter_res,
        "quality_test_run_id": qc_res.get("quality_test_run_id") if isinstance(qc_res, dict) else None,
        "quality_passed": qc_res.get("overall_passed") if isinstance(qc_res, dict) else None,
        "preserved_resources": {
            "vlan_id": sub.get("vlan_id"),
            "ipv4_address": sub.get("ipv4_address"),
            "ipv6_address": sub.get("ipv6_address"),
            "switch_port": sub.get("switch_port"),
        },
    }
    conn.execute(
        """INSERT INTO dunning_events (
               tenant_id, invoice_id, subscription_id, stage, dry_run,
               status, detail_json, created_at
           ) VALUES (?, ?, ?, 'reactivated', 0, 'executed', ?, ?)
           ON CONFLICT(tenant_id, invoice_id, stage, dry_run) DO UPDATE SET
               status='executed',
               detail_json=excluded.detail_json,
               created_at=excluded.created_at""",
        (tenant_id, resolved_inv_id, subscription_id, _jdumps(event_payload), now_iso),
    )
    conn.commit()

    buyer_em = _lookup_invoice_buyer_email(conn, resolved_inv_id)
    emit_notification(
        conn,
        "provisioning",
        "success",
        f"Service Reactivated - Subscription #{subscription_id}",
        f"Suspended Subscription #{subscription_id} restored with preserved VLAN/IP/port ({reason}).",
        meta={"subscription_id": subscription_id, "invoice_id": resolved_inv_id, "reason": reason},
        extra_recipients=[buyer_em] if "@" in buyer_em else None,
    )
    return {
        "ok": True,
        "subscription_id": subscription_id,
        "service_status": "active",
        "invoice_id": resolved_inv_id,
        "reason": reason,
        "adapter": adapter_res,
        "preserved_resources": event_payload["preserved_resources"],
        "quality_check": qc_res,
        "reactivated_at": now_iso,
    }


# ---------------------------------------------------------------------------
# Pydantic Models
# ---------------------------------------------------------------------------
class DunningPolicyUpdateBody(BaseModel):
    tenant_id: int = 1
    dunning_auto_enabled: bool = False
    timezone: str = "UTC"
    pre_notice_days: list[int] = Field(default_factory=lambda: [7, 3, 1])
    suspend_days_after_due: int = Field(default=7, ge=1, le=90)
    cancel_days_after_due: int = Field(default=30, ge=2, le=365)


class DunningRunBody(BaseModel):
    tenant_id: int = 1
    as_of_iso: Optional[str] = None
    force_manual_run: bool = False


class DunningDryRunBody(BaseModel):
    tenant_id: int = 1
    as_of_iso: Optional[str] = None


class InvoiceDeferBody(BaseModel):
    deferred_until: str
    reason: str = Field(..., min_length=3, max_length=400)


class ReactivateBody(BaseModel):
    tenant_id: int = 1
    reason: str = "payment_verified"
    invoice_id: Optional[int] = None


# ---------------------------------------------------------------------------
# Public API 4: build_dunning_router
# ---------------------------------------------------------------------------
def build_dunning_router(require_admin) -> APIRouter:
    r = APIRouter(prefix="/api/v1", tags=["commerce-dunning"])

    @r.get("/admin/commerce/dunning/policy")
    def admin_get_dunning_policy(
        tenant_id: int = Query(default=1),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            return {"ok": True, "policy": get_dunning_policy(conn, tenant_id)}
        finally:
            conn.close()

    @r.put("/admin/commerce/dunning/policy")
    def admin_put_dunning_policy(
        body: DunningPolicyUpdateBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        if body.cancel_days_after_due <= body.suspend_days_after_due:
            raise HTTPException(400, "cancel_days_after_due must be greater than suspend_days_after_due.")
        cleaned_pre = sorted({int(d) for d in body.pre_notice_days if int(d) > 0}, reverse=True)
        if not cleaned_pre:
            raise HTTPException(400, "pre_notice_days must contain at least one positive day count.")

        conn = get_conn()
        try:
            ensure_dunning_schema(conn)
            now_iso = _utc_iso()
            tz_clean = body.timezone.strip() or "UTC"
            conn.execute(
                """UPDATE merchant_tenants
                   SET timezone=?, pre_notice_days_json=?, suspend_days_after_due=?, cancel_days_after_due=?, updated_at=?
                   WHERE id=?""",
                (tz_clean, _jdumps(cleaned_pre), body.suspend_days_after_due, body.cancel_days_after_due, now_iso, body.tenant_id),
            )
            conn.execute(
                """INSERT INTO dunning_tenant_flags (tenant_id, dunning_auto_enabled, updated_by, updated_at)
                   VALUES (?, ?, ?, ?)
                   ON CONFLICT(tenant_id) DO UPDATE SET
                       dunning_auto_enabled=excluded.dunning_auto_enabled,
                       updated_by=excluded.updated_by,
                       updated_at=excluded.updated_at""",
                (body.tenant_id, 1 if body.dunning_auto_enabled else 0, admin.get("email", "admin"), now_iso),
            )
            if body.tenant_id == 1:
                set_setting(conn, "dunning_auto_enabled", bool(body.dunning_auto_enabled))
            conn.commit()
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "update_dunning_policy",
                "merchant_tenants",
                body.tenant_id,
                f"auto={body.dunning_auto_enabled} suspend=+{body.suspend_days_after_due}d cancel=+{body.cancel_days_after_due}d",
                request.client.host if request.client else "",
            )
            return {"ok": True, "policy": get_dunning_policy(conn, body.tenant_id)}
        finally:
            conn.close()

    @r.post("/admin/commerce/dunning/dry-run")
    def admin_dunning_dry_run(body: DunningDryRunBody, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            as_of = _parse_utc(body.as_of_iso) if body.as_of_iso else None
            if body.as_of_iso and not as_of:
                raise HTTPException(400, "Invalid as_of_iso timestamp.")
            return evaluate_dunning_plan(conn, body.tenant_id, now_utc=as_of, dry_run=True)
        finally:
            conn.close()

    @r.post("/admin/commerce/dunning/run")
    def admin_dunning_run(body: DunningRunBody, request: Request, admin=Depends(require_admin)):
        conn = get_conn()
        try:
            as_of = _parse_utc(body.as_of_iso) if body.as_of_iso else None
            if body.as_of_iso and not as_of:
                raise HTTPException(400, "Invalid as_of_iso timestamp.")
            res = execute_dunning_cycle(
                conn,
                body.tenant_id,
                now_utc=as_of,
                dry_run=False,
                force_manual_run=body.force_manual_run,
            )
            if res.get("blocked"):
                raise HTTPException(403, res.get("reason", "Dunning auto execution is disabled."))
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "dunning_cycle_run",
                "tenant",
                body.tenant_id,
                f"executed={res.get('executed_count')} skipped={res.get('skipped_count')} force={body.force_manual_run}",
                request.client.host if request.client else "",
            )
            return res
        finally:
            conn.close()

    @r.post("/admin/commerce/invoices/{invoice_id}/defer")
    def admin_defer_invoice(
        invoice_id: int,
        body: InvoiceDeferBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        defer_dt = _parse_utc(body.deferred_until)
        if not defer_dt:
            raise HTTPException(400, "Invalid deferred_until ISO timestamp.")
        if defer_dt <= _utc_now():
            raise HTTPException(400, "deferred_until must be in the future.")

        conn = get_conn()
        try:
            ensure_dunning_schema(conn)
            row = conn.execute("SELECT * FROM invoices WHERE id=?", (invoice_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Invoice not found.")
            inv = dict(row)
            defer_iso = _utc_iso(defer_dt)
            now_iso = _utc_iso()
            conn.execute(
                "UPDATE invoices SET deferred_until=?, deferred_by=?, deferral_reason=?, updated_at=? WHERE id=?",
                (defer_iso, admin.get("email", "admin"), body.reason.strip(), now_iso, invoice_id),
            )
            tenant_id = int(inv.get("tenant_id") or 1)
            conn.execute(
                """INSERT INTO dunning_events (
                       tenant_id, invoice_id, subscription_id, stage, dry_run,
                       status, detail_json, created_at
                   ) VALUES (?, ?, ?, 'deferred', 0, 'executed', ?, ?)
                   ON CONFLICT(tenant_id, invoice_id, stage, dry_run) DO UPDATE SET
                       detail_json=excluded.detail_json,
                       created_at=excluded.created_at""",
                (
                    tenant_id,
                    invoice_id,
                    inv.get("subscription_id"),
                    _jdumps({"deferred_until": defer_iso, "deferred_by": admin.get("email", "admin"), "reason": body.reason.strip()}),
                    now_iso,
                ),
            )
            conn.commit()
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "defer_invoice",
                "invoice",
                invoice_id,
                f"Deferred until {defer_iso}: {body.reason.strip()}",
                request.client.host if request.client else "",
            )
            return {
                "ok": True,
                "invoice_id": invoice_id,
                "deferred_until": defer_iso,
                "reason": body.reason.strip(),
                "deferred_by": admin.get("email", "admin"),
            }
        finally:
            conn.close()

    @r.get("/admin/commerce/dunning/events")
    def admin_list_dunning_events(
        tenant_id: int = Query(default=1),
        include_dry_run: bool = Query(default=False),
        limit: int = Query(default=100, ge=1, le=500),
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            ensure_dunning_schema(conn)
            if include_dry_run:
                rows = conn.execute(
                    "SELECT * FROM dunning_events WHERE tenant_id=? ORDER BY id DESC LIMIT ?",
                    (tenant_id, limit),
                ).fetchall()
            else:
                rows = conn.execute(
                    "SELECT * FROM dunning_events WHERE tenant_id=? AND dry_run=0 ORDER BY id DESC LIMIT ?",
                    (tenant_id, limit),
                ).fetchall()
            items = []
            for row in rows:
                d = dict(row)
                d["dry_run"] = bool(d["dry_run"])
                d["detail"] = _jloads(d.pop("detail_json", "{}"), {})
                items.append(d)
            return {"ok": True, "events": items}
        finally:
            conn.close()

    @r.post("/admin/commerce/subscriptions/{subscription_id}/reactivate")
    def admin_reactivate_subscription(
        subscription_id: int,
        body: ReactivateBody,
        request: Request,
        admin=Depends(require_admin),
    ):
        conn = get_conn()
        try:
            res = reactivate_suspended_service(
                conn,
                subscription_id=subscription_id,
                tenant_id=body.tenant_id,
                reason=body.reason,
                invoice_id=body.invoice_id,
            )
            if res.get("blocked"):
                raise HTTPException(409, res.get("reason", "Cannot reactivate subscription."))
            record_audit(
                conn,
                admin.get("email", "admin"),
                "admin",
                "reactivate_subscription",
                "service_subscriptions",
                subscription_id,
                f"Reactivated sub #{subscription_id} ({body.reason})",
                request.client.host if request.client else "",
            )
            return res
        except ValueError as ve:
            raise HTTPException(404, str(ve))
        finally:
            conn.close()

    return r
