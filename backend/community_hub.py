#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Community Hub: Discover Feed, Company Posts (Duyuru/Bilgilendirme),
SEO Single-Post URLs, Member Friendships, and Instagram-Style 24h Stories.

Media supports PNG, JPG, WEBP, GIF, MP4, and WEBM with strict magic-byte checks,
safe isolated storage under DATA_DIR/community_media, and HTTP Range serving.
"""
from __future__ import annotations

import datetime
import json
import mimetypes
import re
import secrets
from pathlib import Path
from typing import Any, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from pydantic import BaseModel, Field

from agentic_seo import invalidate_seo_cache
from database import DATA_DIR, get_conn, record_audit
from notifier import emit_notification

COMMUNITY_MEDIA_DIR = DATA_DIR / "community_media"
COMMUNITY_MEDIA_TYPES = {
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".jpeg": "image/jpeg",
    ".webp": "image/webp",
    ".gif": "image/gif",
    ".mp4": "video/mp4",
    ".webm": "video/webm",
}
IMAGE_EXTS = {
    "image/png": ("png", "image"),
    "image/jpeg": ("jpg", "image"),
    "image/webp": ("webp", "image"),
    "image/gif": ("gif", "gif"),
    "video/mp4": ("mp4", "video"),
    "video/webm": ("webm", "video"),
}


def _now_utc() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _now_str() -> str:
    return _now_utc().strftime("%Y-%m-%d %H:%M:%S")


def _iso_now() -> str:
    return _now_utc().isoformat()


def _slugify(text: str, max_len: int = 48) -> str:
    tr_map = str.maketrans("çğıöşüÇĞİÖŞÜ", "cgiosuCGIOSU")
    s = (text or "").translate(tr_map).lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:max_len].strip("-") or "post"


def ensure_community_schema() -> None:
    COMMUNITY_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
    conn = get_conn()
    try:
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_posts (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                slug TEXT NOT NULL UNIQUE,
                card_type TEXT NOT NULL DEFAULT 'announcement',
                title TEXT NOT NULL,
                body TEXT NOT NULL,
                visibility TEXT NOT NULL DEFAULT 'discover',
                media_url TEXT DEFAULT '',
                media_type TEXT DEFAULT '',
                media_mime TEXT DEFAULT '',
                media_filename TEXT DEFAULT '',
                likes_count INTEGER DEFAULT 0,
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_community_posts_vis ON community_posts(visibility, created_at DESC)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_community_posts_user ON community_posts(user_id, created_at DESC)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_friendships (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                requester_id INTEGER NOT NULL,
                addressee_id INTEGER NOT NULL,
                status TEXT NOT NULL DEFAULT 'pending',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                updated_at TEXT DEFAULT CURRENT_TIMESTAMP,
                UNIQUE(requester_id, addressee_id)
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_community_friends_req ON community_friendships(requester_id, status)")
        conn.execute("CREATE INDEX IF NOT EXISTS idx_community_friends_add ON community_friendships(addressee_id, status)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_stories (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                caption TEXT DEFAULT '',
                media_url TEXT DEFAULT '',
                media_type TEXT DEFAULT '',
                media_mime TEXT DEFAULT '',
                media_filename TEXT DEFAULT '',
                bg_gradient TEXT DEFAULT 'from-emerald-700 via-teal-800 to-slate-900',
                created_at TEXT DEFAULT CURRENT_TIMESTAMP,
                expires_at TEXT NOT NULL
            )"""
        )
        conn.execute("CREATE INDEX IF NOT EXISTS idx_community_stories_exp ON community_stories(expires_at, user_id)")
        conn.execute(
            """CREATE TABLE IF NOT EXISTS community_story_views (
                story_id INTEGER NOT NULL,
                viewer_id INTEGER NOT NULL,
                viewed_at TEXT DEFAULT CURRENT_TIMESTAMP,
                PRIMARY KEY (story_id, viewer_id)
            )"""
        )
        conn.commit()
    finally:
        conn.close()


def _validate_magic(ext: str, content: bytes) -> bool:
    if ext == "png":
        return content.startswith(b"\x89PNG")
    if ext == "jpg":
        return content.startswith(b"\xff\xd8")
    if ext == "webp":
        return len(content) >= 12 and content[:4] == b"RIFF" and content[8:12] == b"WEBP"
    if ext == "gif":
        return content.startswith(b"GIF87a") or content.startswith(b"GIF89a")
    if ext == "mp4":
        return b"ftyp" in content[:32]
    if ext == "webm":
        return content.startswith(b"\x1aE\xdf\xa3")
    return False


def _remove_media_file(filename: str) -> None:
    if not filename:
        return
    try:
        safe = Path(filename).name
        target = COMMUNITY_MEDIA_DIR / safe
        if target.is_file():
            target.unlink()
    except Exception:
        pass


def _enrich_author(conn, user_id: int) -> dict[str, Any]:
    row = conn.execute(
        """SELECT id, full_name, company_name, avatar_url, company_logo_url,
                  active_asn, peeringdb_asns, public_slug, public_profile_enabled
           FROM users WHERE id=? LIMIT 1""",
        (int(user_id),),
    ).fetchone()
    if not row:
        return {
            "id": user_id,
            "full_name": "Network Operator",
            "company_name": "",
            "avatar_url": "",
            "company_logo_url": "",
            "active_asn": None,
            "public_slug": f"member-{user_id}",
            "public_profile_enabled": False,
            "is_manrs_member": False,
        }
    active_asn = row["active_asn"]
    if not active_asn:
        try:
            asns = json.loads(row["peeringdb_asns"] or "[]")
            active_asn = asns[0] if asns else None
        except Exception:
            active_asn = None
    is_manrs = False
    if active_asn:
        mr = conn.execute("SELECT is_manrs_member FROM members WHERE asn=? LIMIT 1", (int(active_asn),)).fetchone()
        if mr:
            is_manrs = bool(mr["is_manrs_member"])
    slug = (row["public_slug"] or "").strip() or (f"as{active_asn}" if active_asn else f"member-{row['id']}")
    return {
        "id": int(row["id"]),
        "full_name": row["full_name"] or "",
        "company_name": row["company_name"] or row["full_name"] or "",
        "avatar_url": row["avatar_url"] or "",
        "company_logo_url": row["company_logo_url"] or "",
        "active_asn": active_asn,
        "public_slug": slug,
        "public_profile_enabled": bool(row["public_profile_enabled"]),
        "is_manrs_member": is_manrs,
    }


def _serialize_post(conn, row, current_user_id: Optional[int] = None, is_admin: bool = False) -> dict[str, Any]:
    d = dict(row)
    author = _enrich_author(conn, int(d["user_id"]))
    return {
        "id": int(d["id"]),
        "user_id": int(d["user_id"]),
        "slug": d["slug"],
        "card_type": d["card_type"],
        "title": d["title"],
        "body": d["body"],
        "visibility": d["visibility"],
        "media_url": d.get("media_url") or "",
        "media_type": d.get("media_type") or "",
        "media_mime": d.get("media_mime") or "",
        "likes_count": int(d.get("likes_count") or 0),
        "created_at": d.get("created_at") or "",
        "updated_at": d.get("updated_at") or "",
        "author": author,
        "can_delete": bool(is_admin or (current_user_id is not None and int(current_user_id) == int(d["user_id"]))),
        "seo_url": f"/post/{d['slug']}",
    }


def _accepted_friend_ids(conn, user_id: int) -> set[int]:
    rows = conn.execute(
        """SELECT requester_id, addressee_id FROM community_friendships
           WHERE status='accepted' AND (requester_id=? OR addressee_id=?)""",
        (user_id, user_id),
    ).fetchall()
    out: set[int] = set()
    for r in rows:
        out.add(int(r["addressee_id"]) if int(r["requester_id"]) == user_id else int(r["requester_id"]))
    return out


def _friendship_status_between(conn, uid: int, other_id: int) -> tuple[str, Optional[int]]:
    if uid == other_id:
        return "self", None
    row = conn.execute(
        """SELECT id, requester_id, addressee_id, status FROM community_friendships
           WHERE (requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?)
           ORDER BY id DESC LIMIT 1""",
        (uid, other_id, other_id, uid),
    ).fetchone()
    if not row:
        return "none", None
    st = row["status"]
    if st == "accepted":
        return "accepted", int(row["id"])
    if st == "pending":
        return ("pending_sent" if int(row["requester_id"]) == uid else "pending_received"), int(row["id"])
    return "none", None


class PostCreateIn(BaseModel):
    card_type: str = Field("announcement", pattern="^(announcement|info)$")
    title: str = Field(..., min_length=2, max_length=180)
    body: str = Field(..., min_length=2, max_length=6000)
    visibility: str = Field("discover", pattern="^(discover|profile_only)$")
    media_url: str = ""
    media_type: str = ""
    media_mime: str = ""
    media_filename: str = ""


class FriendRequestIn(BaseModel):
    target_user_id: Optional[int] = None
    target_slug: Optional[str] = None


class FriendRespondIn(BaseModel):
    action: str = Field(..., pattern="^(accept|reject)$")


class StoryCreateIn(BaseModel):
    caption: str = Field("", max_length=400)
    media_url: str = ""
    media_type: str = ""
    media_mime: str = ""
    media_filename: str = ""
    bg_gradient: str = Field("from-emerald-700 via-teal-800 to-slate-900", max_length=120)


def build_community_router(require_user, optional_user, require_admin) -> APIRouter:
    ensure_community_schema()
    r = APIRouter(prefix="/api/v1/community", tags=["community"])

    # ------------------------------------------------------------------
    # Media Upload & Serving (PNG/JPG/WEBP/GIF/MP4/WEBM + HTTP Range)
    # ------------------------------------------------------------------
    @r.post("/media/upload")
    async def upload_community_media(file: UploadFile = File(...), user=Depends(require_user)):
        content = await file.read()
        ct = (file.content_type or "").lower().split(";", 1)[0].strip()
        if ct not in IMAGE_EXTS:
            raise HTTPException(400, "Supported formats: PNG, JPG, WEBP, GIF, MP4, WEBM.")
        ext, media_type = IMAGE_EXTS[ct]
        max_bytes = 25 * 1024 * 1024 if media_type == "video" else 10 * 1024 * 1024
        if not content or len(content) > max_bytes:
            raise HTTPException(400, f"File must be between 1 byte and {max_bytes // (1024 * 1024)} MB.")
        if not _validate_magic(ext, content):
            raise HTTPException(400, f"Invalid {ext.upper()} file signature.")

        uid = int(user["sub"])
        ts = int(_now_utc().timestamp())
        fname = f"cm-u{uid}-{ts}-{secrets.token_hex(5)}.{ext}"
        COMMUNITY_MEDIA_DIR.mkdir(parents=True, exist_ok=True)
        (COMMUNITY_MEDIA_DIR / fname).write_bytes(content)
        url = f"/api/v1/community/media/{fname}"
        return {
            "ok": True,
            "url": url,
            "filename": fname,
            "media_type": media_type,
            "media_mime": ct,
            "size_bytes": len(content),
        }

    @r.get("/media/{filename}")
    def serve_community_media(filename: str):
        safe = Path(filename).name
        if not safe or safe != filename or ".." in safe:
            raise HTTPException(400, "Invalid media filename.")
        target = COMMUNITY_MEDIA_DIR / safe
        if not target.is_file():
            raise HTTPException(404, "Media file not found.")
        media_type = COMMUNITY_MEDIA_TYPES.get(target.suffix.lower()) or mimetypes.guess_type(str(target))[0] or "application/octet-stream"
        return FileResponse(
            str(target),
            media_type=media_type,
            headers={
                "X-Content-Type-Options": "nosniff",
                "Cache-Control": "public, max-age=604800",
            },
        )

    # ------------------------------------------------------------------
    # Posts: Discover Feed, Profile Feed, Single SEO Post, Create, Delete
    # ------------------------------------------------------------------
    @r.get("/discover")
    def list_discover_posts(
        card_type: str = Query("", alias="type"),
        q: str = Query(""),
        limit: int = Query(30, ge=1, le=100),
        offset: int = Query(0, ge=0),
        user=Depends(require_user),
    ):
        uid = int(user["sub"])
        is_adm = user.get("role") in ("admin", "superadmin", "staff")
        conn = get_conn()
        try:
            where = ["visibility='discover'"]
            params: list[Any] = []
            if card_type in ("announcement", "info"):
                where.append("card_type=?")
                params.append(card_type)
            if q.strip():
                like = f"%{q.strip()}%"
                where.append("(title LIKE ? OR body LIKE ?)")
                params.extend([like, like])
            sql = f"SELECT * FROM community_posts WHERE {' AND '.join(where)} ORDER BY id DESC LIMIT ? OFFSET ?"
            params.extend([limit, offset])
            rows = conn.execute(sql, tuple(params)).fetchall()
            total = conn.execute(
                f"SELECT COUNT(*) AS c FROM community_posts WHERE {' AND '.join(where)}",
                tuple(params[:-2]),
            ).fetchone()["c"]
            items = [_serialize_post(conn, row, current_user_id=uid, is_admin=is_adm) for row in rows]
            return {"items": items, "total": int(total), "limit": limit, "offset": offset}
        finally:
            conn.close()

    @r.get("/profile/{slug}/posts")
    def list_profile_posts(slug: str, user=Depends(optional_user)):
        conn = get_conn()
        try:
            clean = (slug or "").strip().lower()
            urow = conn.execute(
                "SELECT id, public_profile_enabled FROM users WHERE LOWER(public_slug)=? LIMIT 1",
                (clean,),
            ).fetchone()
            if not urow and re.match(r"^(?:as)?\d+$", clean):
                asn_num = int(re.sub(r"[^0-9]", "", clean))
                urow = conn.execute(
                    "SELECT id, public_profile_enabled FROM users WHERE active_asn=? LIMIT 1",
                    (asn_num,),
                ).fetchone()
            if not urow:
                return {"items": []}

            owner_id = int(urow["id"])
            uid = int(user["sub"]) if user and user.get("sub") else None
            is_adm = bool(user and user.get("role") in ("admin", "superadmin", "staff"))
            if not urow["public_profile_enabled"] and not is_adm and uid != owner_id:
                raise HTTPException(403, "This profile is private.")

            rows = conn.execute(
                "SELECT * FROM community_posts WHERE user_id=? ORDER BY id DESC LIMIT 100",
                (owner_id,),
            ).fetchall()
            return {"items": [_serialize_post(conn, row, current_user_id=uid, is_admin=is_adm) for row in rows]}
        finally:
            conn.close()

    @r.get("/posts/{ref}")
    def get_single_post(ref: str, user=Depends(optional_user)):
        conn = get_conn()
        try:
            clean = (ref or "").strip()
            row = None
            if clean.isdigit():
                row = conn.execute("SELECT * FROM community_posts WHERE id=? LIMIT 1", (int(clean),)).fetchone()
            if not row:
                row = conn.execute("SELECT * FROM community_posts WHERE slug=? LIMIT 1", (clean,)).fetchone()
            if not row:
                raise HTTPException(404, "Post not found.")
            uid = int(user["sub"]) if user and user.get("sub") else None
            is_adm = bool(user and user.get("role") in ("admin", "superadmin", "staff"))
            return _serialize_post(conn, row, current_user_id=uid, is_admin=is_adm)
        finally:
            conn.close()

    @r.post("/posts")
    def create_post(body: PostCreateIn, request: Request, user=Depends(require_user)):
        uid = int(user["sub"])
        is_adm = user.get("role") in ("admin", "superadmin", "staff")
        media_url = (body.media_url or "").strip()
        if media_url and not media_url.startswith("/api/v1/community/media/"):
            raise HTTPException(400, "Media must be uploaded through the OpenIX media uploader.")
        conn = get_conn()
        try:
            author = _enrich_author(conn, uid)
            prefix = f"as{author['active_asn']}" if author.get("active_asn") else f"u{uid}"
            ts = int(_now_utc().timestamp())
            slug = f"{prefix}-{_slugify(body.title, 40)}-{ts}-{secrets.token_hex(2)}"
            now = _iso_now()
            cur = conn.execute(
                """INSERT INTO community_posts
                   (user_id, slug, card_type, title, body, visibility, media_url, media_type, media_mime, media_filename, created_at, updated_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    uid,
                    slug,
                    body.card_type,
                    body.title.strip(),
                    body.body.strip(),
                    body.visibility,
                    media_url,
                    (body.media_type or "").strip(),
                    (body.media_mime or "").strip(),
                    Path(body.media_filename).name if body.media_filename else "",
                    now,
                    now,
                ),
            )
            pid = cur.lastrowid
            row = conn.execute("SELECT * FROM community_posts WHERE id=?", (pid,)).fetchone()
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "community.post.create",
                "community_post",
                str(pid),
                f"Created {body.card_type} post ({body.visibility}): {body.title.strip()[:80]}",
                request.client.host if request.client else "",
            )
            conn.commit()
            invalidate_seo_cache()
            return _serialize_post(conn, row, current_user_id=uid, is_admin=is_adm)
        finally:
            conn.close()

    @r.delete("/posts/{post_id}")
    def delete_post(post_id: int, request: Request, user=Depends(require_user)):
        uid = int(user["sub"])
        is_adm = user.get("role") in ("admin", "superadmin", "staff")
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM community_posts WHERE id=?", (post_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Post not found.")
            if not is_adm and int(row["user_id"]) != uid:
                raise HTTPException(403, "You can only delete your own posts.")
            _remove_media_file(row["media_filename"] or "")
            conn.execute("DELETE FROM community_posts WHERE id=?", (post_id,))
            record_audit(
                conn,
                user.get("email", ""),
                user.get("role", "member"),
                "community.post.delete",
                "community_post",
                str(post_id),
                f"Deleted community post #{post_id}",
                request.client.host if request.client else "",
            )
            conn.commit()
            invalidate_seo_cache()
            return {"ok": True}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # Friendships (Member Companies)
    # ------------------------------------------------------------------
    @r.get("/members")
    def list_community_members(q: str = Query(""), user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            sql = """SELECT id, full_name, company_name, avatar_url, company_logo_url,
                            active_asn, peeringdb_asns, public_slug, public_profile_enabled
                     FROM users WHERE id != ? ORDER BY company_name ASC, full_name ASC LIMIT 200"""
            rows = conn.execute(sql, (uid,)).fetchall()
            out = []
            ql = q.strip().lower()
            for rrow in rows:
                a = _enrich_author(conn, int(rrow["id"]))
                if ql:
                    hay = f"{a['company_name']} {a['full_name']} AS{a['active_asn'] or ''}".lower()
                    if ql not in hay:
                        continue
                status, fid = _friendship_status_between(conn, uid, int(rrow["id"]))
                out.append({**a, "friendship_status": status, "friendship_id": fid})
            return {"items": out}
        finally:
            conn.close()

    @r.get("/friends")
    def list_friends(user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            rows = conn.execute(
                """SELECT * FROM community_friendships
                   WHERE requester_id=? OR addressee_id=? ORDER BY updated_at DESC""",
                (uid, uid),
            ).fetchall()
            accepted, incoming, outgoing = [], [], []
            for row in rows:
                rid = int(row["requester_id"])
                aid = int(row["addressee_id"])
                other_id = aid if rid == uid else rid
                item = {
                    "id": int(row["id"]),
                    "status": row["status"],
                    "created_at": row["created_at"],
                    "member": _enrich_author(conn, other_id),
                }
                if row["status"] == "accepted":
                    accepted.append(item)
                elif row["status"] == "pending":
                    if aid == uid:
                        incoming.append(item)
                    else:
                        outgoing.append(item)
            return {"accepted": accepted, "incoming": incoming, "outgoing": outgoing}
        finally:
            conn.close()

    @r.get("/friends/status/{slug}")
    def get_friend_status_by_slug(slug: str, user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            clean = (slug or "").strip().lower()
            row = conn.execute("SELECT id FROM users WHERE LOWER(public_slug)=? LIMIT 1", (clean,)).fetchone()
            if not row and re.match(r"^(?:as)?\d+$", clean):
                asn_num = int(re.sub(r"[^0-9]", "", clean))
                row = conn.execute("SELECT id FROM users WHERE active_asn=? LIMIT 1", (asn_num,)).fetchone()
            if not row:
                return {"status": "none", "friendship_id": None, "target_user_id": None}
            st, fid = _friendship_status_between(conn, uid, int(row["id"]))
            return {"status": st, "friendship_id": fid, "target_user_id": int(row["id"])}
        finally:
            conn.close()

    @r.post("/friends/request")
    def send_friend_request(body: FriendRequestIn, user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            target_id = body.target_user_id
            if not target_id and body.target_slug:
                clean = body.target_slug.strip().lower()
                trow = conn.execute("SELECT id FROM users WHERE LOWER(public_slug)=? LIMIT 1", (clean,)).fetchone()
                if not trow and re.match(r"^(?:as)?\d+$", clean):
                    asn_num = int(re.sub(r"[^0-9]", "", clean))
                    trow = conn.execute("SELECT id FROM users WHERE active_asn=? LIMIT 1", (asn_num,)).fetchone()
                if trow:
                    target_id = int(trow["id"])
            if not target_id:
                raise HTTPException(404, "Target member not found.")
            if int(target_id) == uid:
                raise HTTPException(400, "You cannot add yourself as a friend.")
            exists_u = conn.execute("SELECT id, email FROM users WHERE id=?", (int(target_id),)).fetchone()
            if not exists_u:
                raise HTTPException(404, "Target member not found.")

            cur_st, cur_id = _friendship_status_between(conn, uid, int(target_id))
            if cur_st == "accepted":
                return {"ok": True, "status": "accepted", "id": cur_id}
            if cur_st == "pending_sent":
                return {"ok": True, "status": "pending_sent", "id": cur_id}
            if cur_st == "pending_received" and cur_id:
                conn.execute("UPDATE community_friendships SET status='accepted', updated_at=? WHERE id=?", (_iso_now(), cur_id))
                conn.commit()
                return {"ok": True, "status": "accepted", "id": cur_id}

            now = _iso_now()
            conn.execute(
                "DELETE FROM community_friendships WHERE status='rejected' AND ((requester_id=? AND addressee_id=?) OR (requester_id=? AND addressee_id=?))",
                (uid, int(target_id), int(target_id), uid),
            )
            cur = conn.execute(
                "INSERT INTO community_friendships (requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)",
                (uid, int(target_id), now, now),
            )
            sender = _enrich_author(conn, uid)
            emit_notification(
                conn,
                "community",
                "info",
                f"New Friend Request from {sender['company_name']}",
                f"{sender['company_name']}" + (f" (AS{sender['active_asn']})" if sender.get("active_asn") else "") + " sent you a connection request.",
                {"user_id": int(target_id), "target_url": "/discover?tab=friends"},
            )
            conn.commit()
            return {"ok": True, "status": "pending_sent", "id": cur.lastrowid}
        finally:
            conn.close()

    @r.post("/friends/{friendship_id}/respond")
    def respond_friend_request(friendship_id: int, body: FriendRespondIn, user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM community_friendships WHERE id=?", (friendship_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Friend request not found.")
            if int(row["addressee_id"]) != uid:
                raise HTTPException(403, "Only the recipient can accept or reject this request.")
            new_status = "accepted" if body.action == "accept" else "rejected"
            conn.execute("UPDATE community_friendships SET status=?, updated_at=? WHERE id=?", (new_status, _iso_now(), friendship_id))
            if new_status == "accepted":
                accepter = _enrich_author(conn, uid)
                emit_notification(
                    conn,
                    "community",
                    "info",
                    f"{accepter['company_name']} accepted your friend request",
                    "You can now view each other's 24-hour Stories in Discover.",
                    {"user_id": int(row["requester_id"]), "target_url": "/discover"},
                )
            conn.commit()
            return {"ok": True, "status": new_status}
        finally:
            conn.close()

    @r.delete("/friends/{friendship_id}")
    def remove_friendship(friendship_id: int, user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM community_friendships WHERE id=?", (friendship_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Friendship not found.")
            if int(row["requester_id"]) != uid and int(row["addressee_id"]) != uid:
                raise HTTPException(403, "Access denied.")
            conn.execute("DELETE FROM community_friendships WHERE id=?", (friendship_id,))
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    # ------------------------------------------------------------------
    # Instagram-Style 24h Stories (Self + Accepted Friends Only)
    # ------------------------------------------------------------------
    @r.get("/stories")
    def list_stories(user=Depends(require_user)):
        uid = int(user["sub"])
        is_adm = user.get("role") in ("admin", "superadmin", "staff")
        conn = get_conn()
        try:
            friend_ids = _accepted_friend_ids(conn, uid)
            allowed_ids = friend_ids | {uid}
            placeholders = ",".join("?" for _ in allowed_ids)
            now_s = _now_str()
            rows = conn.execute(
                f"""SELECT * FROM community_stories
                    WHERE user_id IN ({placeholders}) AND expires_at > ?
                    ORDER BY created_at ASC""",
                (*sorted(allowed_ids), now_s),
            ).fetchall()

            seen_rows = conn.execute(
                "SELECT story_id FROM community_story_views WHERE viewer_id=?",
                (uid,),
            ).fetchall()
            seen_ids = {int(x["story_id"]) for x in seen_rows}

            groups: dict[int, dict[str, Any]] = {}
            for srow in rows:
                sid = int(srow["id"])
                auid = int(srow["user_id"])
                vcount = conn.execute("SELECT COUNT(*) AS c FROM community_story_views WHERE story_id=?", (sid,)).fetchone()["c"]
                if auid not in groups:
                    groups[auid] = {
                        "author": _enrich_author(conn, auid),
                        "is_self": auid == uid,
                        "has_unseen": False,
                        "stories": [],
                    }
                is_seen = sid in seen_ids
                if not is_seen and auid != uid:
                    groups[auid]["has_unseen"] = True
                groups[auid]["stories"].append({
                    "id": sid,
                    "user_id": auid,
                    "caption": srow["caption"] or "",
                    "media_url": srow["media_url"] or "",
                    "media_type": srow["media_type"] or "",
                    "media_mime": srow["media_mime"] or "",
                    "bg_gradient": srow["bg_gradient"] or "from-emerald-700 via-teal-800 to-slate-900",
                    "created_at": srow["created_at"],
                    "expires_at": srow["expires_at"],
                    "seen": is_seen,
                    "views_count": int(vcount),
                    "can_delete": bool(is_adm or auid == uid),
                })

            ordered = sorted(
                groups.values(),
                key=lambda g: (0 if g["is_self"] else (1 if g["has_unseen"] else 2), g["author"]["company_name"].lower()),
            )
            return {"groups": ordered}
        finally:
            conn.close()

    @r.post("/stories")
    def create_story(body: StoryCreateIn, user=Depends(require_user)):
        uid = int(user["sub"])
        media_url = (body.media_url or "").strip()
        if media_url and not media_url.startswith("/api/v1/community/media/"):
            raise HTTPException(400, "Story media must be uploaded through the OpenIX media uploader.")
        if not media_url and not (body.caption or "").strip():
            raise HTTPException(400, "Add an image/GIF/video or a caption for your story.")

        now_dt = _now_utc()
        created_s = now_dt.strftime("%Y-%m-%d %H:%M:%S")
        expires_s = (now_dt + datetime.timedelta(hours=24)).strftime("%Y-%m-%d %H:%M:%S")

        conn = get_conn()
        try:
            cur = conn.execute(
                """INSERT INTO community_stories
                   (user_id, caption, media_url, media_type, media_mime, media_filename, bg_gradient, created_at, expires_at)
                   VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    uid,
                    (body.caption or "").strip(),
                    media_url,
                    (body.media_type or "").strip(),
                    (body.media_mime or "").strip(),
                    Path(body.media_filename).name if body.media_filename else "",
                    (body.bg_gradient or "from-emerald-700 via-teal-800 to-slate-900").strip(),
                    created_s,
                    expires_s,
                ),
            )
            conn.commit()
            return {"ok": True, "id": cur.lastrowid, "expires_at": expires_s}
        finally:
            conn.close()

    @r.post("/stories/{story_id}/view")
    def mark_story_viewed(story_id: int, user=Depends(require_user)):
        uid = int(user["sub"])
        conn = get_conn()
        try:
            conn.execute(
                "INSERT OR IGNORE INTO community_story_views (story_id, viewer_id, viewed_at) VALUES (?, ?, ?)",
                (story_id, uid, _now_str()),
            )
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    @r.delete("/stories/{story_id}")
    def delete_story(story_id: int, user=Depends(require_user)):
        uid = int(user["sub"])
        is_adm = user.get("role") in ("admin", "superadmin", "staff")
        conn = get_conn()
        try:
            row = conn.execute("SELECT * FROM community_stories WHERE id=?", (story_id,)).fetchone()
            if not row:
                raise HTTPException(404, "Story not found.")
            if not is_adm and int(row["user_id"]) != uid:
                raise HTTPException(403, "You can only delete your own stories.")
            _remove_media_file(row["media_filename"] or "")
            conn.execute("DELETE FROM community_story_views WHERE story_id=?", (story_id,))
            conn.execute("DELETE FROM community_stories WHERE id=?", (story_id,))
            conn.commit()
            return {"ok": True}
        finally:
            conn.close()

    return r
