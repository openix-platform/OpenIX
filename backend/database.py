#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Real production SQLite database layer for OpenIX — ZERO fake/demo seed data."""
import datetime
import json
import os
import sqlite3
from pathlib import Path
from typing import Any

DATA_DIR = Path(os.environ.get("OPENIX_DATA_DIR", str(Path(__file__).resolve().parent / "data")))
DATA_DIR.mkdir(parents=True, exist_ok=True)
DB_PATH = DATA_DIR / "openix.db"


def get_conn() -> sqlite3.Connection:
    conn = sqlite3.connect(str(DB_PATH), timeout=15.0, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute("PRAGMA busy_timeout=15000;")
    conn.execute("PRAGMA synchronous=NORMAL;")
    conn.execute("PRAGMA foreign_keys=ON;")
    return conn


def init_db() -> None:
    conn = get_conn()
    conn.execute("PRAGMA journal_mode=WAL;")
    cur = conn.cursor()
    cur.executescript(
        """
        CREATE TABLE IF NOT EXISTS settings (
            key TEXT PRIMARY KEY,
            value TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS users (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            email TEXT UNIQUE NOT NULL,
            username TEXT NOT NULL DEFAULT '',
            full_name TEXT NOT NULL,
            role TEXT NOT NULL DEFAULT 'admin',
            password_hash TEXT NOT NULL,
            auth_provider TEXT NOT NULL DEFAULT 'local',
            peeringdb_sub TEXT DEFAULT NULL,
            peeringdb_asns TEXT NOT NULL DEFAULT '[]',
            totp_secret TEXT NOT NULL DEFAULT '',
            totp_enabled INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS switches (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT UNIQUE NOT NULL,
            hostname TEXT NOT NULL,
            vendor TEXT NOT NULL,
            model TEXT NOT NULL DEFAULT '',
            facility TEXT NOT NULL DEFAULT '',
            mgmt_ip TEXT NOT NULL,
            poll_type TEXT NOT NULL DEFAULT 'mikrotik_ssh',
            snmp_community TEXT NOT NULL DEFAULT 'public',
            snmp_port INTEGER NOT NULL DEFAULT 161,
            api_username TEXT NOT NULL DEFAULT '',
            api_password TEXT NOT NULL DEFAULT '',
            api_port INTEGER NOT NULL DEFAULT 22,
            total_ports INTEGER NOT NULL DEFAULT 32,
            status TEXT NOT NULL DEFAULT 'pending',
            last_poll_at TEXT DEFAULT NULL,
            last_error TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS members (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            asn INTEGER UNIQUE NOT NULL,
            name TEXT NOT NULL,
            shortname TEXT NOT NULL,
            org_type TEXT NOT NULL DEFAULT 'ISP',
            peering_policy TEXT NOT NULL DEFAULT 'Open',
            ipv4 TEXT NOT NULL DEFAULT '',
            ipv6 TEXT NOT NULL DEFAULT '',
            mac_address TEXT NOT NULL DEFAULT '',
            switch_id INTEGER DEFAULT NULL,
            port_name TEXT NOT NULL DEFAULT '',
            port_speed_mbps INTEGER NOT NULL DEFAULT 10000,
            rs_client INTEGER NOT NULL DEFAULT 1,
            rpki_status TEXT NOT NULL DEFAULT 'unknown',
            irr_as_set TEXT NOT NULL DEFAULT '',
            max_prefix_v4 INTEGER NOT NULL DEFAULT 500,
            max_prefix_v6 INTEGER NOT NULL DEFAULT 100,
            prefixes_v4 INTEGER NOT NULL DEFAULT 0,
            prefixes_v6 INTEGER NOT NULL DEFAULT 0,
            bgp_state TEXT NOT NULL DEFAULT 'Unknown',
            optical_rx_dbm REAL DEFAULT NULL,
            optical_tx_dbm REAL DEFAULT NULL,
            peeringdb_id INTEGER DEFAULT NULL,
            website TEXT NOT NULL DEFAULT '',
            noc_email TEXT NOT NULL DEFAULT '',
            is_manrs_member INTEGER NOT NULL DEFAULT 0,
            is_euroix_member INTEGER NOT NULL DEFAULT 0,
            router_vendor TEXT NOT NULL DEFAULT '',
            router_model TEXT NOT NULL DEFAULT '',
            country TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'active',
            joined_at TEXT NOT NULL,
            FOREIGN KEY (switch_id) REFERENCES switches(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS traffic_samples (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ts TEXT NOT NULL,
            switch_id INTEGER NOT NULL,
            member_id INTEGER DEFAULT NULL,
            port_name TEXT NOT NULL,
            in_octets INTEGER NOT NULL DEFAULT 0,
            out_octets INTEGER NOT NULL DEFAULT 0,
            in_bps REAL NOT NULL DEFAULT 0,
            out_bps REAL NOT NULL DEFAULT 0,
            oper_status TEXT NOT NULL DEFAULT 'up',
            FOREIGN KEY (switch_id) REFERENCES switches(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_traffic_ts ON traffic_samples(ts);
        CREATE INDEX IF NOT EXISTS idx_traffic_sw_port ON traffic_samples(switch_id, port_name, ts);
        CREATE INDEX IF NOT EXISTS idx_traffic_member ON traffic_samples(member_id, ts);

        CREATE TABLE IF NOT EXISTS patch_panels (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            facility TEXT NOT NULL,
            cabinet TEXT NOT NULL,
            panel_name TEXT NOT NULL,
            port_label TEXT NOT NULL,
            fiber_type TEXT NOT NULL DEFAULT 'SMF-LC',
            member_id INTEGER DEFAULT NULL,
            switch_port TEXT NOT NULL DEFAULT '',
            loa_ref TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'connected',
            updated_at TEXT NOT NULL,
            FOREIGN KEY (member_id) REFERENCES members(id) ON DELETE SET NULL
        );

        CREATE TABLE IF NOT EXISTS peering_requests (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER DEFAULT 0,
            requester_asn INTEGER NOT NULL,
            target_asn INTEGER NOT NULL,
            requester_name TEXT NOT NULL,
            target_name TEXT NOT NULL,
            contact_email TEXT NOT NULL,
            note TEXT NOT NULL DEFAULT '',
            status TEXT NOT NULL DEFAULT 'pending',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS notifications (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            category TEXT NOT NULL DEFAULT 'system',
            severity TEXT NOT NULL DEFAULT 'info',
            title TEXT NOT NULL,
            message TEXT NOT NULL,
            meta_json TEXT NOT NULL DEFAULT '{}',
            is_read INTEGER NOT NULL DEFAULT 0,
            email_sent INTEGER NOT NULL DEFAULT 0,
            webhook_sent INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_notif_created ON notifications(created_at DESC);

        CREATE TABLE IF NOT EXISTS password_resets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            email TEXT NOT NULL,
            code TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS announcements (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            title TEXT NOT NULL,
            body TEXT NOT NULL,
            severity TEXT NOT NULL DEFAULT 'info',
            target_pages TEXT NOT NULL DEFAULT '["all"]',
            is_active INTEGER NOT NULL DEFAULT 1,
            created_by TEXT NOT NULL DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS tickets (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            user_email TEXT NOT NULL,
            user_name TEXT NOT NULL,
            asn INTEGER DEFAULT NULL,
            category TEXT NOT NULL DEFAULT 'BGP / Peering',
            subject TEXT NOT NULL,
            priority TEXT NOT NULL DEFAULT 'normal',
            status TEXT NOT NULL DEFAULT 'open',
            created_at TEXT NOT NULL,
            updated_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS ticket_messages (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            ticket_id INTEGER NOT NULL,
            sender_id INTEGER NOT NULL,
            sender_name TEXT NOT NULL,
            sender_role TEXT NOT NULL DEFAULT 'member',
            body TEXT NOT NULL,
            created_at TEXT NOT NULL,
            FOREIGN KEY (ticket_id) REFERENCES tickets(id) ON DELETE CASCADE
        );
        CREATE INDEX IF NOT EXISTS idx_ticket_msgs ON ticket_messages(ticket_id, id);

        CREATE TABLE IF NOT EXISTS api_keys (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            name TEXT NOT NULL,
            key_prefix TEXT NOT NULL,
            key_hash TEXT UNIQUE NOT NULL,
            scopes TEXT NOT NULL DEFAULT 'read',
            last_used_at TEXT DEFAULT NULL,
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS facilities (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            shortname TEXT DEFAULT '',
            address TEXT DEFAULT '',
            city TEXT DEFAULT '',
            country TEXT DEFAULT '',
            peeringdb_fac_id INTEGER DEFAULT 0,
            racks_count INTEGER DEFAULT 1,
            noc_contact TEXT DEFAULT '',
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS vlans (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            name TEXT NOT NULL,
            vlan_tag INTEGER NOT NULL DEFAULT 100,
            ipv4_prefix TEXT DEFAULT '',
            ipv6_prefix TEXT DEFAULT '',
            is_private INTEGER NOT NULL DEFAULT 0,
            notes TEXT DEFAULT '',
            created_at TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS email_2fa_codes (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            user_id INTEGER NOT NULL,
            code_hash TEXT NOT NULL,
            expires_at TEXT NOT NULL,
            used INTEGER NOT NULL DEFAULT 0,
            created_at TEXT DEFAULT CURRENT_TIMESTAMP
        );

        CREATE TABLE IF NOT EXISTS audit_logs (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            actor_email TEXT NOT NULL,
            actor_role TEXT DEFAULT 'admin',
            action TEXT NOT NULL,
            target_type TEXT DEFAULT '',
            target_id TEXT DEFAULT '',
            summary TEXT DEFAULT '',
            ip_address TEXT DEFAULT '',
            created_at TEXT NOT NULL
        );
        CREATE INDEX IF NOT EXISTS idx_audit_created ON audit_logs(created_at DESC);
        """
    )

    # Safe column migrations for existing SQLite databases
    existing_user_cols = {r["name"] for r in conn.execute("PRAGMA table_info(users)").fetchall()}
    migrations = [
        ("auth_provider", "ALTER TABLE users ADD COLUMN auth_provider TEXT NOT NULL DEFAULT 'local'"),
        ("peeringdb_sub", "ALTER TABLE users ADD COLUMN peeringdb_sub TEXT DEFAULT NULL"),
        ("peeringdb_asns", "ALTER TABLE users ADD COLUMN peeringdb_asns TEXT NOT NULL DEFAULT '[]'"),
        ("totp_secret", "ALTER TABLE users ADD COLUMN totp_secret TEXT NOT NULL DEFAULT ''"),
        ("totp_enabled", "ALTER TABLE users ADD COLUMN totp_enabled INTEGER NOT NULL DEFAULT 0"),
        ("avatar_url", "ALTER TABLE users ADD COLUMN avatar_url TEXT NOT NULL DEFAULT ''"),
        ("company_name", "ALTER TABLE users ADD COLUMN company_name TEXT NOT NULL DEFAULT ''"),
        ("company_logo_url", "ALTER TABLE users ADD COLUMN company_logo_url TEXT NOT NULL DEFAULT ''"),
        ("noc_phone", "ALTER TABLE users ADD COLUMN noc_phone TEXT NOT NULL DEFAULT ''"),
        ("active_asn", "ALTER TABLE users ADD COLUMN active_asn INTEGER DEFAULT NULL"),
        ("notify_prefs_json", "ALTER TABLE users ADD COLUMN notify_prefs_json TEXT NOT NULL DEFAULT '{\"email\":true,\"tickets\":true,\"announcements\":true,\"sound\":true}'"),
        ("permissions_json", "ALTER TABLE users ADD COLUMN permissions_json TEXT NOT NULL DEFAULT '{}'"),
        ("username", "ALTER TABLE users ADD COLUMN username TEXT DEFAULT ''"),
        ("email_2fa_enabled", "ALTER TABLE users ADD COLUMN email_2fa_enabled INTEGER NOT NULL DEFAULT 0"),
        ("profile_website", "ALTER TABLE users ADD COLUMN profile_website TEXT NOT NULL DEFAULT ''"),
        ("as_set", "ALTER TABLE users ADD COLUMN as_set TEXT NOT NULL DEFAULT ''"),
        ("public_profile_enabled", "ALTER TABLE users ADD COLUMN public_profile_enabled INTEGER NOT NULL DEFAULT 0"),
        ("public_slug", "ALTER TABLE users ADD COLUMN public_slug TEXT NOT NULL DEFAULT ''"),
    ]
    for col, sql in migrations:
        if col not in existing_user_cols:
            conn.execute(sql)

    try:
        conn.execute("CREATE INDEX IF NOT EXISTS idx_users_username ON users(LOWER(username))")
    except Exception:
        pass

    # Auto-backfill canonical as{asn} username for existing users with active_asn > 0 without duplicate conflicts
    try:
        taken_usernames = {
            str(r["uname"]).strip().lower()
            for r in conn.execute(
                "SELECT LOWER(TRIM(username)) AS uname FROM users WHERE username IS NOT NULL AND TRIM(username) != ''"
            ).fetchall()
        }
        backfill_rows = conn.execute(
            "SELECT id, active_asn FROM users WHERE (username IS NULL OR TRIM(username) = '') AND active_asn IS NOT NULL AND active_asn > 0 ORDER BY id ASC"
        ).fetchall()
        for brow in backfill_rows:
            base = f"as{int(brow['active_asn'])}"
            cand = base
            suffix = 2
            while cand in taken_usernames:
                cand = f"{base}_{suffix}"
                suffix += 1
            conn.execute("UPDATE users SET username=? WHERE id=?", (cand, brow["id"]))
            taken_usernames.add(cand)
    except Exception:
        pass

    try:
        existing_pr_cols = {r["name"] for r in conn.execute("PRAGMA table_info(peering_requests)").fetchall()}
        if "user_id" not in existing_pr_cols:
            conn.execute("ALTER TABLE peering_requests ADD COLUMN user_id INTEGER DEFAULT 0")
    except Exception:
        pass

    try:
        existing_member_cols = {r["name"] for r in conn.execute("PRAGMA table_info(members)").fetchall()}
        member_migrations = [
            ("is_manrs_member", "ALTER TABLE members ADD COLUMN is_manrs_member INTEGER NOT NULL DEFAULT 0"),
            ("is_euroix_member", "ALTER TABLE members ADD COLUMN is_euroix_member INTEGER NOT NULL DEFAULT 0"),
            ("router_vendor", "ALTER TABLE members ADD COLUMN router_vendor TEXT NOT NULL DEFAULT ''"),
            ("router_model", "ALTER TABLE members ADD COLUMN router_model TEXT NOT NULL DEFAULT ''"),
            ("country", "ALTER TABLE members ADD COLUMN country TEXT NOT NULL DEFAULT ''"),
        ]
        for col, sql in member_migrations:
            if col not in existing_member_cols:
                conn.execute(sql)
    except Exception:
        pass

    try:
        existing_ts_cols = {r["name"] for r in conn.execute("PRAGMA table_info(traffic_samples)").fetchall()}
        for col, sql in (
            ("in_pps", "ALTER TABLE traffic_samples ADD COLUMN in_pps REAL NOT NULL DEFAULT 0"),
            ("out_pps", "ALTER TABLE traffic_samples ADD COLUMN out_pps REAL NOT NULL DEFAULT 0"),
            ("in_errors", "ALTER TABLE traffic_samples ADD COLUMN in_errors REAL NOT NULL DEFAULT 0"),
            ("out_errors", "ALTER TABLE traffic_samples ADD COLUMN out_errors REAL NOT NULL DEFAULT 0"),
        ):
            if col not in existing_ts_cols:
                conn.execute(sql)
    except Exception:
        pass

    # Ensure v5.1.0 default settings exist (only if absent)
    default_v51_settings = {
        "active_member_only_login": False,
        "as112_enabled": False,
        "as112_ipv4": "",
        "as112_ipv6": "",
    }
    for skey, sval in default_v51_settings.items():
        conn.execute(
            "INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)",
            (skey, json.dumps(sval, ensure_ascii=False)),
        )

    conn.commit()
    conn.close()


def record_audit(
    conn: sqlite3.Connection,
    actor_email: str,
    actor_role: str,
    action: str,
    target_type: str = "",
    target_id: Any = "",
    summary: str = "",
    ip_address: str = "",
) -> None:
    """Safely records an administrative/operational audit log entry."""
    try:
        now = datetime.datetime.now(datetime.timezone.utc).isoformat()
        conn.execute(
            """INSERT INTO audit_logs (actor_email, actor_role, action, target_type, target_id, summary, ip_address, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?)""",
            (
                str(actor_email or "system")[:160],
                str(actor_role or "admin")[:40],
                str(action or "")[:100],
                str(target_type or "")[:60],
                str(target_id if target_id is not None else "")[:80],
                str(summary or "")[:500],
                str(ip_address or "")[:64],
                now,
            ),
        )
        conn.commit()
    except Exception:
        pass


def get_settings_dict(conn: sqlite3.Connection) -> dict[str, Any]:
    rows = conn.execute("SELECT key, value FROM settings").fetchall()
    out: dict[str, Any] = {}
    for r in rows:
        try:
            out[r["key"]] = json.loads(r["value"])
        except Exception:
            out[r["key"]] = r["value"]
    return out


def set_setting(conn: sqlite3.Connection, key: str, value: Any) -> None:
    conn.execute(
        "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",
        (key, json.dumps(value, ensure_ascii=False)),
    )


def get_setup_state(conn: sqlite3.Connection) -> dict[str, Any]:
    """Single source of truth for initial setup & administrator account state."""
    row = conn.execute("SELECT COUNT(*) AS c FROM users WHERE role IN ('admin', 'superadmin')").fetchone()
    admin_cnt = int(row["c"]) if row else 0
    s = get_settings_dict(conn)
    setup_flag = bool(s.get("setup_completed"))
    return {
        "has_admin": admin_cnt > 0,
        "admin_count": admin_cnt,
        "setup_completed": setup_flag and admin_cnt > 0,
        "setup_flag": setup_flag,
    }
