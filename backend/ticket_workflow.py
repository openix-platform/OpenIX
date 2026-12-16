#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Ticket Workflow Engine — Single Source of Truth for REST & MCP v2.

Features:
- 8 full operational workflow statuses:
    open | pending | in_progress | provisioning | awaiting_payment | awaiting_customer | resolved | closed
- Claim / Reassign / Co-Assign (multi-staff collaboration) with immutable audit log + thread system notice
- Delete Ticket (admin/staff only, deletes attachments on disk + records audit log)
- In-Ticket Commercial Actions: create real Invoice (with payment link + active payment channels + PDF link)
  or Custom Quote (with quote acceptance link) directly inside the ticket thread + branded customer email.
"""
from __future__ import annotations

import datetime
import json
import sqlite3
from decimal import Decimal, ROUND_HALF_UP
from typing import Any, Optional

from fastapi import HTTPException

from database import DATA_DIR, get_settings_dict, record_audit
from notifier import emit_notification

VALID_TICKET_STATUSES = {
    "open",
    "pending",
    "in_progress",
    "provisioning",
    "awaiting_payment",
    "awaiting_customer",
    "resolved",
    "closed",
}
TICKET_STATUS_PATTERN = "^(open|pending|in_progress|provisioning|awaiting_payment|awaiting_customer|resolved|closed)$"


def _utc_now() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_iso(dt: Optional[datetime.datetime] = None) -> str:
    return (dt or _utc_now()).isoformat()


def _jloads(raw: Any, default: Any) -> Any:
    if raw is None:
        return default
    if isinstance(raw, (dict, list)):
        return raw
    try:
        v = json.loads(str(raw))
        return v if v is not None else default
    except Exception:
        return default


def ensure_ticket_workflow_schema(conn: sqlite3.Connection) -> None:
    """Safely add assignment & multi-staff collaborator columns to tickets table if missing."""
    cols = {r["name"] for r in conn.execute("PRAGMA table_info(tickets)").fetchall()}
    if "assigned_to_id" not in cols:
        conn.execute("ALTER TABLE tickets ADD COLUMN assigned_to_id INTEGER DEFAULT NULL")
    if "assigned_to_name" not in cols:
        conn.execute("ALTER TABLE tickets ADD COLUMN assigned_to_name TEXT NOT NULL DEFAULT ''")
    if "assignees_json" not in cols:
        conn.execute("ALTER TABLE tickets ADD COLUMN assignees_json TEXT NOT NULL DEFAULT '[]'")


def enrich_ticket_row(row: sqlite3.Row | dict[str, Any]) -> dict[str, Any]:
    d = dict(row)
    d["assignees"] = _jloads(d.get("assignees_json"), [])
    d.setdefault("assigned_to_id", None)
    d.setdefault("assigned_to_name", "")
    return d


def _resolve_staff_user(conn: sqlite3.Connection, user_id: Optional[int] = None, staff_name: str = "") -> Optional[dict[str, Any]]:
    if user_id:
        r = conn.execute("SELECT id, email, full_name, role FROM users WHERE id=?", (int(user_id),)).fetchone()
        if r:
            return dict(r)
    if staff_name.strip():
        sn = staff_name.strip()
        r = conn.execute(
            "SELECT id, email, full_name, role FROM users WHERE (LOWER(full_name)=LOWER(?) OR LOWER(email)=LOWER(?) OR LOWER(username)=LOWER(?)) AND role IN ('admin','staff','superadmin') LIMIT 1",
            (sn, sn, sn),
        ).fetchone()
        if r:
            return dict(r)
    return None


def assign_ticket_core(
    conn: sqlite3.Connection,
    ticket_id: int,
    action: str,
    actor_id: int,
    actor_name: str,
    actor_email: str,
    actor_role: str = "admin",
    target_user_id: Optional[int] = None,
    target_staff_name: str = "",
    collaborator_ids: Optional[list[int]] = None,
    ip_address: str = "",
) -> dict[str, Any]:
    """Claim, reassign, add/remove collaborator, or unassign a ticket."""
    ensure_ticket_workflow_schema(conn)
    act = str(action or "claim").strip().lower()
    if act not in ("claim", "reassign", "add_collaborator", "remove_collaborator", "set_collaborators", "unassign"):
        raise HTTPException(400, "action must be claim, reassign, add_collaborator, remove_collaborator, set_collaborators, or unassign.")

    row = conn.execute("SELECT * FROM tickets WHERE id=?", (int(ticket_id),)).fetchone()
    if not row:
        raise HTTPException(404, f"Ticket #{ticket_id} not found.")
    t = enrich_ticket_row(row)
    assignees: list[dict[str, Any]] = [x for x in t["assignees"] if isinstance(x, dict)]
    primary_id = t.get("assigned_to_id")
    primary_name = t.get("assigned_to_name") or ""
    now_iso = _utc_iso()

    def _entry_for(uid: int, uname: str, uemail: str = "") -> dict[str, Any]:
        return {"id": int(uid), "name": uname, "email": uemail}

    def _ensure_in_list(entry: dict[str, Any]) -> None:
        if not any(int(x.get("id") or 0) == int(entry["id"]) and str(x.get("name") or "").lower() == str(entry["name"]).lower() for x in assignees):
            assignees.append(entry)

    note = ""
    if act == "claim":
        resolved = _resolve_staff_user(conn, target_user_id or (actor_id if actor_id > 0 else None), target_staff_name)
        uid = int(resolved["id"]) if resolved else int(actor_id or 0)
        uname = (resolved["full_name"] if resolved else (target_staff_name.strip() or actor_name)).strip() or "NOC Staff"
        uemail = resolved["email"] if resolved else actor_email
        primary_id = uid if uid > 0 else None
        primary_name = uname
        _ensure_in_list(_entry_for(uid, uname, uemail))
        note = f"Ticket claimed by {uname}."
    elif act == "reassign":
        resolved = _resolve_staff_user(conn, target_user_id, target_staff_name)
        if not resolved and not target_staff_name.strip():
            raise HTTPException(400, "target_user_id or target_staff_name is required for reassign.")
        uid = int(resolved["id"]) if resolved else 0
        uname = resolved["full_name"] if resolved else target_staff_name.strip()
        uemail = resolved["email"] if resolved else ""
        primary_id = uid if uid > 0 else None
        primary_name = uname
        _ensure_in_list(_entry_for(uid, uname, uemail))
        note = f"Ticket reassigned to {uname} by {actor_name}."
    elif act == "add_collaborator":
        resolved = _resolve_staff_user(conn, target_user_id, target_staff_name)
        if not resolved and not target_staff_name.strip():
            raise HTTPException(400, "target_user_id or target_staff_name is required for add_collaborator.")
        uid = int(resolved["id"]) if resolved else 0
        uname = resolved["full_name"] if resolved else target_staff_name.strip()
        uemail = resolved["email"] if resolved else ""
        _ensure_in_list(_entry_for(uid, uname, uemail))
        if not primary_name:
            primary_id = uid if uid > 0 else None
            primary_name = uname
        note = f"{uname} joined as co-assignee (added by {actor_name})."
    elif act == "remove_collaborator":
        rem_name = target_staff_name.strip().lower()
        assignees = [
            x for x in assignees
            if not ((target_user_id and int(x.get("id") or 0) == int(target_user_id)) or (rem_name and str(x.get("name") or "").lower() == rem_name))
        ]
        if primary_id and target_user_id and int(primary_id) == int(target_user_id):
            if assignees:
                primary_id = int(assignees[0].get("id") or 0) or None
                primary_name = str(assignees[0].get("name") or "")
            else:
                primary_id = None
                primary_name = ""
        note = f"Co-assignee removed by {actor_name}."
    elif act == "set_collaborators":
        new_list: list[dict[str, Any]] = []
        for cid in (collaborator_ids or []):
            r = _resolve_staff_user(conn, int(cid))
            if r:
                new_list.append(_entry_for(int(r["id"]), r["full_name"], r["email"]))
        assignees = new_list
        if assignees and (not primary_name or not any(str(x.get("name")) == primary_name for x in assignees)):
            primary_id = int(assignees[0]["id"])
            primary_name = assignees[0]["name"]
        elif not assignees:
            primary_id = None
            primary_name = ""
        note = f"Ticket collaborators updated ({', '.join(x['name'] for x in assignees) or 'none'}) by {actor_name}."
    elif act == "unassign":
        primary_id = None
        primary_name = ""
        assignees = []
        note = f"Ticket unassigned by {actor_name}."

    new_status = "in_progress" if act in ("claim", "reassign") and t["status"] == "open" else t["status"]
    conn.execute(
        "UPDATE tickets SET assigned_to_id=?, assigned_to_name=?, assignees_json=?, status=?, updated_at=? WHERE id=?",
        (primary_id, primary_name, json.dumps(assignees, ensure_ascii=False), new_status, now_iso, int(ticket_id)),
    )
    conn.execute(
        "INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at) VALUES (?, ?, ?, 'staff', ?, ?)",
        (int(ticket_id), int(actor_id or 0), actor_name, f"[Workflow] {note}", now_iso),
    )
    record_audit(conn, actor_email, actor_role, f"ticket.{act}", "ticket", ticket_id, note, ip_address)
    conn.commit()
    return {
        "ok": True,
        "ticket_id": int(ticket_id),
        "action": act,
        "assigned_to_id": primary_id,
        "assigned_to_name": primary_name,
        "assignees": assignees,
        "status": new_status,
        "note": note,
    }


def delete_ticket_core(
    conn: sqlite3.Connection,
    ticket_id: int,
    actor_email: str,
    actor_role: str = "admin",
    ip_address: str = "",
) -> dict[str, Any]:
    """Permanently delete a ticket, its messages, and disk attachments with immutable audit trail."""
    row = conn.execute("SELECT id, subject, asn, user_email FROM tickets WHERE id=?", (int(ticket_id),)).fetchone()
    if not row:
        raise HTTPException(404, f"Ticket #{ticket_id} not found.")

    att_dir = DATA_DIR / "ticket_attachments"
    try:
        for att in conn.execute("SELECT stored_filename FROM ticket_attachments WHERE ticket_id=?", (int(ticket_id),)).fetchall():
            fp = att_dir / str(att["stored_filename"])
            if fp.is_file():
                fp.unlink(missing_ok=True)
        conn.execute("DELETE FROM ticket_attachments WHERE ticket_id=?", (int(ticket_id),))
    except Exception:
        pass
    try:
        conn.execute("DELETE FROM ticket_messages WHERE ticket_id=?", (int(ticket_id),))
    except Exception:
        pass
    try:
        conn.execute("UPDATE quality_test_runs SET ticket_id=NULL WHERE ticket_id=?", (int(ticket_id),))
    except Exception:
        pass
    conn.execute("DELETE FROM tickets WHERE id=?", (int(ticket_id),))
    record_audit(
        conn,
        actor_email,
        actor_role,
        "ticket.delete",
        "ticket",
        ticket_id,
        f"Deleted ticket #{ticket_id} ('{row['subject']}', AS{row['asn'] or 'N/A'}, {row['user_email']})",
        ip_address,
    )
    conn.commit()
    return {"ok": True, "deleted_ticket_id": int(ticket_id), "subject": row["subject"]}


def _major_to_minor(amount_major: Any, currency: str) -> int:
    cur = (currency or "EUR").strip().upper()
    cleaned = str(amount_major or "0").strip().replace(",", ".")
    val = Decimal(cleaned)
    if cur in {"JPY", "ISK", "KRW", "VND", "CLP"}:
        return int(val.quantize(Decimal("1"), rounding=ROUND_HALF_UP))
    return int((val * Decimal("100")).quantize(Decimal("1"), rounding=ROUND_HALF_UP))


def create_ticket_commercial_action_core(
    conn: sqlite3.Connection,
    ticket_id: int,
    kind: str,
    title: str,
    currency: str,
    actor_id: int,
    actor_name: str,
    actor_email: str,
    actor_role: str = "admin",
    amount_minor: Optional[int] = None,
    amount_major: Optional[str] = None,
    tax_rate_bps: int = 0,
    due_days: int = 14,
    billing_cycle: str = "monthly",
    payment_methods: Optional[list[str]] = None,
    note: str = "",
    set_awaiting_payment: bool = True,
    tenant_id: int = 1,
    ip_address: str = "",
) -> dict[str, Any]:
    """Create a real Invoice or Custom Quote directly from inside a ticket, post payment/quote links into chat, and email participant."""
    import commerce_core

    commerce_core.ensure_commerce_schema(conn)
    ensure_ticket_workflow_schema(conn)

    k = str(kind or "invoice").strip().lower()
    if k not in ("invoice", "quote"):
        raise HTTPException(400, "kind must be 'invoice' or 'quote'.")

    trow = conn.execute("SELECT * FROM tickets WHERE id=?", (int(ticket_id),)).fetchone()
    if not trow:
        raise HTTPException(404, f"Ticket #{ticket_id} not found.")
    t = dict(trow)

    cur_code = (currency or "EUR").strip().upper()[:8]
    if amount_minor is not None and int(amount_minor) >= 0:
        net_minor = int(amount_minor)
    elif amount_major is not None and str(amount_major).strip() != "":
        net_minor = _major_to_minor(amount_major, cur_code)
    else:
        raise HTTPException(400, "amount_minor or amount_major is required.")

    tax_bps = max(0, min(int(tax_rate_bps or 0), 10000))
    tax_minor = commerce_core.compute_tax_minor(net_minor, tax_bps)
    total_minor = net_minor + tax_minor

    tenant = commerce_core.resolve_tenant(conn, tenant_id=int(tenant_id or 1))
    tid = int(tenant["id"])
    s = get_settings_dict(conn)
    portal_base = (s.get("website") or "").strip().rstrip("/") or "https://ver-ix.com"
    now_dt = _utc_now()
    now_iso = now_dt.strftime("%Y-%m-%dT%H:%M:%SZ")
    due_iso = (now_dt + datetime.timedelta(days=max(1, min(int(due_days or 14), 180)))).strftime("%Y-%m-%dT%H:%M:%SZ")

    asn = int(t.get("asn") or 0)
    member = conn.execute("SELECT id, name FROM members WHERE asn=? LIMIT 1", (asn,)).fetchone() if asn else None
    member_id = int(member["id"]) if member else None
    buyer_name = (member["name"] if member else None) or t.get("user_name") or t.get("user_email") or "Participant"
    buyer_snap = {
        "user_id": int(t["user_id"]),
        "legal_name": buyer_name,
        "asn": asn,
        "email": t.get("user_email") or "",
    }
    seller_snap = commerce_core._build_seller_snapshot(tenant)

    # Determine active payment methods for the message summary
    if payment_methods:
        methods_list = [str(m).strip() for m in payment_methods if str(m).strip()]
    else:
        methods_list = []
        try:
            for pr in conn.execute(
                "SELECT DISTINCT provider_id FROM payment_provider_configs WHERE tenant_id=? AND enabled=1",
                (tid,),
            ).fetchall():
                methods_list.append(str(pr["provider_id"]).upper())
        except Exception:
            pass
        if "BANK_WIRE" not in methods_list:
            methods_list.append("IBAN / Bank Wire")

    total_str = commerce_core.format_minor_currency(total_minor, cur_code)
    net_str = commerce_core.format_minor_currency(net_minor, cur_code)
    tax_str = commerce_core.format_minor_currency(tax_minor, cur_code)
    item_title = (title or f"IXP Service — Ticket #{ticket_id}").strip()[:180]

    if k == "invoice":
        inv_num = commerce_core.next_doc_number("INV", tid)
        cur = conn.execute(
            """INSERT INTO invoices (
                   tenant_id, invoice_number, order_id, subscription_id, user_id, member_id, asn,
                   seller_snapshot_json, buyer_snapshot_json, currency, subtotal_minor, tax_rate_bps,
                   tax_minor, total_minor, paid_minor, overpaid_minor, service_period_start,
                   service_period_end, issued_at, due_at, status, doc_classification,
                   e_document_status, e_document_ref, created_at, updated_at
               ) VALUES (?, ?, NULL, NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?, 'open', 'internal_proforma', 'not_required', '', ?, ?)""",
            (
                tid, inv_num, int(t["user_id"]), member_id, asn,
                json.dumps(seller_snap, ensure_ascii=False),
                json.dumps(buyer_snap, ensure_ascii=False),
                cur_code, net_minor, tax_bps, tax_minor, total_minor,
                now_dt.strftime("%Y-%m-%d"), (now_dt + datetime.timedelta(days=30)).strftime("%Y-%m-%d"),
                now_iso, due_iso, now_iso, now_iso,
            ),
        )
        inv_id = int(cur.lastrowid)
        conn.execute(
            """INSERT INTO invoice_lines (invoice_id, description, quantity, unit_minor, line_total_minor, tax_rate_bps)
               VALUES (?, ?, 1, ?, ?, ?)""",
            (inv_id, item_title, net_minor, net_minor, tax_bps),
        )
        pay_url = f"{portal_base}/store?tab=invoices&invoice_id={inv_id}"
        pdf_url = f"{portal_base}/api/v1/commerce/invoices/{inv_id}/pdf?tenant_id={tid}"
        msg_body = (
            f"[INVOICE ISSUED · {inv_num}]\n"
            f"Service: {item_title}\n"
            f"Net: {net_str} | Tax ({commerce_core.format_tax_rate_bps(tax_bps)}): {tax_str} | Total Due: {total_str}\n"
            f"Due Date: {due_iso[:10]}\n"
            f"Payment Channels: {', '.join(methods_list)}\n"
            f"Pay Online / View Invoice: {pay_url}\n"
            f"Invoice PDF: {pdf_url}"
            + (f"\nNote: {note.strip()}" if note.strip() else "")
        )
        new_status = "awaiting_payment" if set_awaiting_payment else t["status"]
        conn.execute(
            "INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at) VALUES (?, ?, ?, 'admin', ?, ?)",
            (int(ticket_id), int(actor_id or 0), actor_name, msg_body, now_iso),
        )
        conn.execute("UPDATE tickets SET status=?, updated_at=? WHERE id=?", (new_status, now_iso, int(ticket_id)))
        record_audit(conn, actor_email, actor_role, "ticket.invoice.create", "invoice", inv_id, f"Issued {inv_num} ({total_str}) from Ticket #{ticket_id}", ip_address)
        conn.commit()
        try:
            emit_notification(
                conn,
                "invoice",
                "info",
                f"Invoice {inv_num} Issued ({total_str}) — Ticket #{ticket_id}",
                (
                    f"1. Invoice Summary:\n"
                    f"- Invoice Number: {inv_num}\n"
                    f"- Service: {item_title}\n"
                    f"- Total Due: {total_str}\n"
                    f"- Due Date: {due_iso[:10]}\n"
                    f"- Payment Channels: {', '.join(methods_list)}\n\n"
                    f"2. Payment Link:\n"
                    f"- Portal Checkout: {pay_url}\n"
                    + (f"- Note: {note.strip()}\n" if note.strip() else "")
                ),
                {"ticket_id": int(ticket_id), "invoice_id": inv_id, "target_url": "/store"},
                extra_recipients=[t["user_email"]] if "@" in (t.get("user_email") or "") else None,
            )
        except Exception:
            pass
        return {
            "ok": True,
            "kind": "invoice",
            "ticket_id": int(ticket_id),
            "invoice_id": inv_id,
            "invoice_number": inv_num,
            "total_minor": total_minor,
            "total_formatted": total_str,
            "currency": cur_code,
            "payment_methods": methods_list,
            "portal_url": pay_url,
            "pdf_url": pdf_url,
            "ticket_status": new_status,
        }

    # Custom Quote
    qnum = commerce_core.next_doc_number("QTE", tid)
    prod = conn.execute("SELECT id FROM catalog_products WHERE tenant_id=? ORDER BY id ASC LIMIT 1", (tid,)).fetchone()
    pid = int(prod["id"]) if prod else 0
    snap = {
        "name": item_title,
        "sku": f"CUSTOM-T{ticket_id}",
        "product_type": "ix_port",
        "setup_fee_minor": 0,
        "recurring_fee_minor": net_minor,
        "tax_rate_bps": tax_bps,
        "currency": cur_code,
        "billing_cycle": billing_cycle,
        "quoted_from_ticket": int(ticket_id),
        "payment_methods": methods_list,
    }
    cur = conn.execute(
        """INSERT INTO quotes (
               tenant_id, quote_number, user_id, member_id, asn, product_id, price_version,
               snapshot_json, setup_fee_minor, recurring_fee_minor, tax_rate_bps, currency,
               billing_cycle, commitment_months, status, valid_until, notes, accepted_at,
               converted_order_id, created_at, updated_at
           ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, 0, ?, ?, ?, ?, 12, 'sent', ?, ?, '', NULL, ?, ?)""",
        (
            tid, qnum, int(t["user_id"]), member_id, asn, pid,
            json.dumps(snap, ensure_ascii=False),
            net_minor, tax_bps, cur_code, billing_cycle, due_iso,
            (note.strip() or f"Custom quote prepared from Ticket #{ticket_id}"), now_iso, now_iso,
        ),
    )
    qid = int(cur.lastrowid)
    quote_url = f"{portal_base}/store?tab=quotes&quote_id={qid}"
    msg_body = (
        f"[CUSTOM QUOTE SENT · {qnum}]\n"
        f"Offer: {item_title}\n"
        f"Quoted Rate: {net_str}/{billing_cycle} (+ Tax {commerce_core.format_tax_rate_bps(tax_bps)} = {total_str})\n"
        f"Valid Until: {due_iso[:10]}\n"
        f"Review & Accept Quote: {quote_url}"
        + (f"\nNote: {note.strip()}" if note.strip() else "")
    )
    new_status = "awaiting_customer" if t["status"] in ("open", "in_progress", "pending") else t["status"]
    conn.execute(
        "INSERT INTO ticket_messages (ticket_id, sender_id, sender_name, sender_role, body, created_at) VALUES (?, ?, ?, 'admin', ?, ?)",
        (int(ticket_id), int(actor_id or 0), actor_name, msg_body, now_iso),
    )
    conn.execute("UPDATE tickets SET status=?, updated_at=? WHERE id=?", (new_status, now_iso, int(ticket_id)))
    record_audit(conn, actor_email, actor_role, "ticket.quote.create", "quote", qid, f"Sent custom quote {qnum} ({total_str}) from Ticket #{ticket_id}", ip_address)
    conn.commit()
    try:
        emit_notification(
            conn,
            "invoice",
            "info",
            f"Custom Quote {qnum} Ready ({total_str}) — Ticket #{ticket_id}",
            (
                f"1. Custom Quote Summary:\n"
                f"- Quote Number: {qnum}\n"
                f"- Service: {item_title}\n"
                f"- Rate: {total_str} ({billing_cycle})\n"
                f"- Valid Until: {due_iso[:10]}\n\n"
                f"2. Acceptance Link:\n"
                f"- Review & Accept: {quote_url}\n"
                + (f"- Note: {note.strip()}\n" if note.strip() else "")
            ),
            {"ticket_id": int(ticket_id), "quote_id": qid, "target_url": "/store"},
            extra_recipients=[t["user_email"]] if "@" in (t.get("user_email") or "") else None,
        )
    except Exception:
        pass
    return {
        "ok": True,
        "kind": "quote",
        "ticket_id": int(ticket_id),
        "quote_id": qid,
        "quote_number": qnum,
        "total_minor": total_minor,
        "total_formatted": total_str,
        "currency": cur_code,
        "portal_url": quote_url,
        "ticket_status": new_status,
    }
