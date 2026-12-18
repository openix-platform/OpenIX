#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Self-Healing Automatic CVE Auto-Fixer CLI.

Production-grade standalone Python 3.10+ CLI using the Python standard library
only (zero third-party runtime dependencies). Designed to run post-install,
manually by operators, or on a weekly cron schedule.

Capabilities:
- Atomic manifest snapshotting & rollback (`backend/requirements.txt`,
  `frontend/package.json`, `frontend/package-lock.json`)
- Python CVE scanning (`pip-audit`) & clean manifest version pinning updates
- Frontend npm CVE scanning (`npm audit`) & remediation (`npm audit fix`)
- Linux OS / NGINX / OpenSSL security upgrade inspection (`apt-get -s upgrade`)
- Mandatory post-patch verification gate (backend unittest suite + frontend build)
  with automatic rollback on any test/build failure
- Persistent JSON audit report written to `DATA_DIR/cve_autofixer_status.json`
- Weekly Sunday 03:00 UTC cron installer (`/etc/cron.d/openix-cve-autofixer`)
"""
from __future__ import annotations

import argparse
import datetime
import inspect
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path
from typing import Any, Callable, Optional

MANIFEST_REL_PATHS: tuple[str, ...] = (
    "backend/requirements.txt",
    "frontend/package.json",
    "frontend/package-lock.json",
)

OS_SECURITY_PACKAGE_PREFIXES: tuple[str, ...] = (
    "nginx",
    "openssl",
    "libssl",
    "ca-certificates",
    "openssh",
    "bird",
    "python3",
    "libsqlite3",
    "sqlite3",
    "curl",
    "libcurl",
    "zlib",
    "tzdata",
)

_REQ_LINE_RE = re.compile(
    r"^(?P<indent>\s*)"
    r"(?P<name>[A-Za-z0-9][A-Za-z0-9._-]*)"
    r"(?P<extras>\[[^\]]+\])?"
    r"(?P<sp1>\s*)"
    r"(?P<op>==|>=|~=|<=|>|<)"
    r"(?P<sp2>\s*)"
    r"(?P<ver>[^\s;#]+)"
    r"(?P<rest>.*)$"
)

_APT_INST_RE = re.compile(
    r"^Inst\s+(?P<pkg>\S+)\s+"
    r"(?:\[(?P<old>[^\]]+)\]\s+)?"
    r"\((?P<new>\S+)\s+(?P<origin>[^)]*)\)"
)


def _utc_now_iso() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _normalize_pkg_name(name: str) -> str:
    return re.sub(r"[-_.]+", "-", str(name or "").strip()).lower()


def _parse_version_key(version: str) -> tuple[Any, ...]:
    """Best-effort PEP 440-compatible version comparison key using stdlib only."""
    raw = str(version or "").strip()
    if not raw:
        return ((0, 0), 0, 0)
    # Strip epoch if present (e.g., "1!2.3.4")
    epoch = 0
    if "!" in raw:
        ep_str, rest = raw.split("!", 1)
        if ep_str.isdigit():
            epoch = int(ep_str)
            raw = rest
    # Drop local version suffix (+...)
    raw = raw.split("+", 1)[0]

    # Split release vs pre/post/dev tags
    m = re.match(
        r"^(?P<release>\d+(?:\.\d+)*)"
        r"(?:(?P<pre_l>a|alpha|b|beta|c|rc)(?P<pre_n>\d*))?"
        r"(?:\.?(?P<post_l>post)(?P<post_n>\d*))?"
        r"(?:\.?(?P<dev_l>dev)(?P<dev_n>\d*))?",
        raw,
        re.IGNORECASE,
    )
    if not m:
        tokens = tuple(int(p) if p.isdigit() else p.lower() for p in re.split(r"([0-9]+)", raw) if p)
        return (epoch, (0,), 0, 0, str(tokens))

    release = tuple(int(x) for x in m.group("release").split("."))
    pre_l = (m.group("pre_l") or "").lower()
    post_l = (m.group("post_l") or "").lower()
    dev_l = (m.group("dev_l") or "").lower()

    pre_rank_map = {"a": 1, "alpha": 1, "b": 2, "beta": 2, "c": 3, "rc": 3}
    if dev_l and not pre_l and not post_l:
        stage = 0
        sub_n = int(m.group("dev_n") or 0)
    elif pre_l:
        stage = pre_rank_map.get(pre_l, 1)
        sub_n = int(m.group("pre_n") or 0)
    elif post_l:
        stage = 5
        sub_n = int(m.group("post_n") or 0)
    else:
        stage = 4  # final release > pre-release, < post-release
        sub_n = 0

    return (epoch, release, stage, sub_n)


def _select_min_safe_version(
    fix_versions: list[str],
    current_version: Optional[str] = None,
) -> Optional[str]:
    cleaned = [str(v).strip() for v in (fix_versions or []) if str(v).strip()]
    if not cleaned:
        return None
    cleaned_sorted = sorted(set(cleaned), key=_parse_version_key)
    if current_version:
        cur_key = _parse_version_key(current_version)
        upgrades = [v for v in cleaned_sorted if _parse_version_key(v) > cur_key]
        if upgrades:
            return upgrades[0]
    return cleaned_sorted[0]


def _atomic_write_bytes(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(
        prefix=f".{target.name}.",
        suffix=".tmp",
        dir=str(target.parent),
    )
    try:
        with os.fdopen(fd, "wb") as fh:
            fh.write(data)
            fh.flush()
            try:
                os.fsync(fh.fileno())
            except OSError:
                pass
        os.replace(tmp_path, target)
    except Exception:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass
        raise


def resolve_default_status_file(repo_root: Path) -> Path:
    env_dir = os.environ.get("OPENIX_DATA_DIR", "").strip()
    data_dir = Path(env_dir) if env_dir else (Path(repo_root).resolve() / "backend" / "data")
    return data_dir / "cve_autofixer_status.json"


# ---------------------------------------------------------------------------
# 1. Atomic Manifest Snapshot & Rollback
# ---------------------------------------------------------------------------

def snapshot_manifests(repo_root: Path) -> dict[str, Optional[bytes]]:
    """Capture exact byte contents of managed dependency manifests prior to edits."""
    root = Path(repo_root).resolve()
    snap: dict[str, Optional[bytes]] = {}
    for rel in MANIFEST_REL_PATHS:
        path = root / rel
        if path.is_file():
            snap[rel] = path.read_bytes()
        else:
            snap[rel] = None
    return snap


def restore_manifests(repo_root: Path, snapshot: dict[str, Optional[bytes]]) -> list[str]:
    """Atomically restore manifests from snapshot and remove newly created files."""
    root = Path(repo_root).resolve()
    restored: list[str] = []
    for rel, original_bytes in snapshot.items():
        target = root / rel
        if original_bytes is None:
            if target.exists():
                target.unlink()
                restored.append(rel)
        else:
            _atomic_write_bytes(target, original_bytes)
            restored.append(rel)
    return restored


# ---------------------------------------------------------------------------
# 2. Python CVE Scanner & Manifest Patcher (pip-audit)
# ---------------------------------------------------------------------------

def _resolve_pip_audit_cmd() -> Optional[list[str]]:
    binary = shutil.which("pip-audit")
    if binary:
        return [binary]
    try:
        probe = subprocess.run(
            [sys.executable, "-m", "pip_audit", "--version"],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        if probe.returncode == 0:
            return [sys.executable, "-m", "pip_audit"]
    except Exception:
        pass
    return None


def scan_python_cves(requirements_path: Path) -> dict[str, Any]:
    """Run `pip-audit -r <path> --format json` and parse vulnerable packages."""
    req_path = Path(requirements_path)
    base_result: dict[str, Any] = {
        "scanner": "pip-audit",
        "scanner_available": False,
        "requirements_path": str(req_path),
        "vulnerabilities": [],
        "count": 0,
        "fixable_count": 0,
        "error": None,
    }
    if not req_path.is_file():
        base_result["error"] = f"Requirements file not found: {req_path}"
        return base_result

    cmd = _resolve_pip_audit_cmd()
    if not cmd:
        base_result["error"] = "pip-audit binary is not installed"
        return base_result

    base_result["scanner_available"] = True
    try:
        proc = subprocess.run(
            cmd + ["-r", str(req_path), "--format", "json"],
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
    except Exception as exc:
        base_result["error"] = f"Failed to execute pip-audit: {exc}"
        return base_result

    raw_out = (proc.stdout or "").strip()
    if not raw_out:
        if proc.returncode != 0:
            base_result["error"] = (proc.stderr or "").strip() or f"pip-audit exited with {proc.returncode}"
        return base_result

    try:
        payload = json.loads(raw_out)
    except json.JSONDecodeError as exc:
        base_result["error"] = f"Invalid JSON from pip-audit: {exc}"
        return base_result

    deps = payload.get("dependencies", []) if isinstance(payload, dict) else (payload if isinstance(payload, list) else [])
    vulns_out: list[dict[str, Any]] = []
    for dep in deps:
        if not isinstance(dep, dict):
            continue
        dep_vulns = dep.get("vulns") or []
        if not dep_vulns:
            continue
        pkg_name = str(dep.get("name") or "").strip()
        pkg_ver = str(dep.get("version") or "").strip()
        cves: list[str] = []
        all_fixes: list[str] = []
        per_vuln_min_fixes: list[str] = []
        for v in dep_vulns:
            if not isinstance(v, dict):
                continue
            vid = str(v.get("id") or "").strip()
            if vid:
                cves.append(vid)
            for alias in (v.get("aliases") or []):
                astr = str(alias).strip()
                if astr:
                    cves.append(astr)
            fvers = [str(fv).strip() for fv in (v.get("fix_versions") or []) if str(fv).strip()]
            all_fixes.extend(fvers)
            best_for_v = _select_min_safe_version(fvers, pkg_ver)
            if best_for_v:
                per_vuln_min_fixes.append(best_for_v)

        dedup_cves = list(dict.fromkeys(cves))
        dedup_fixes = sorted(set(all_fixes), key=_parse_version_key)
        # To satisfy every CVE on this package, pick the highest minimum safe version
        min_safe = max(per_vuln_min_fixes, key=_parse_version_key) if per_vuln_min_fixes else None
        vulns_out.append(
            {
                "package": pkg_name,
                "version": pkg_ver,
                "cves": dedup_cves,
                "fix_versions": dedup_fixes,
                "min_safe_version": min_safe,
            }
        )

    base_result["vulnerabilities"] = vulns_out
    base_result["count"] = len(vulns_out)
    base_result["fixable_count"] = sum(1 for v in vulns_out if v.get("min_safe_version"))
    return base_result


def apply_python_fixes(
    requirements_path: Path,
    vulnerabilities: list[dict[str, Any]],
) -> list[dict[str, Any]]:
    """Update pinned versions in requirements.txt while preserving comments & order."""
    req_path = Path(requirements_path)
    if not req_path.is_file() or not vulnerabilities:
        return []

    target_map: dict[str, dict[str, Any]] = {}
    for vuln in vulnerabilities:
        if not isinstance(vuln, dict):
            continue
        pkg = str(vuln.get("package") or vuln.get("name") or "").strip()
        if not pkg:
            continue
        norm = _normalize_pkg_name(pkg)
        cur_ver = str(vuln.get("version") or "").strip() or None
        candidate = str(vuln.get("min_safe_version") or vuln.get("fix_version") or "").strip()
        if not candidate:
            candidate = _select_min_safe_version(vuln.get("fix_versions") or [], cur_ver) or ""
        if not candidate:
            continue

        cves_raw: list[str] = []
        if isinstance(vuln.get("cves"), list):
            cves_raw.extend(str(c).strip() for c in vuln["cves"] if str(c).strip())
        if vuln.get("id"):
            cves_raw.append(str(vuln["id"]).strip())
        if isinstance(vuln.get("aliases"), list):
            cves_raw.extend(str(a).strip() for a in vuln["aliases"] if str(a).strip())
        dedup_cves = list(dict.fromkeys(cves_raw))

        existing = target_map.get(norm)
        if not existing:
            target_map[norm] = {"to_version": candidate, "cves": dedup_cves}
        else:
            if _parse_version_key(candidate) > _parse_version_key(existing["to_version"]):
                existing["to_version"] = candidate
            existing["cves"] = list(dict.fromkeys(existing["cves"] + dedup_cves))

    if not target_map:
        return []

    raw_bytes = req_path.read_bytes()
    text = raw_bytes.decode("utf-8")
    lines = text.splitlines(keepends=True)
    new_lines: list[str] = []
    applied: list[dict[str, Any]] = []

    for line in lines:
        stripped = line.lstrip()
        if not stripped or stripped.startswith("#") or stripped.startswith("-"):
            new_lines.append(line)
            continue

        # Separate trailing line ending cleanly
        if line.endswith("\r\n"):
            body, eol = line[:-2], "\r\n"
        elif line.endswith("\n"):
            body, eol = line[:-1], "\n"
        else:
            body, eol = line, ""

        match = _REQ_LINE_RE.match(body)
        if not match:
            new_lines.append(line)
            continue

        orig_name = match.group("name")
        norm = _normalize_pkg_name(orig_name)
        fix_info = target_map.get(norm)
        if not fix_info:
            new_lines.append(line)
            continue

        old_ver = match.group("ver")
        new_ver = fix_info["to_version"]
        if old_ver == new_ver or _parse_version_key(new_ver) <= _parse_version_key(old_ver):
            new_lines.append(line)
            continue

        extras = match.group("extras") or ""
        updated_body = (
            f"{match.group('indent')}{orig_name}{extras}"
            f"{match.group('sp1')}{match.group('op')}{match.group('sp2')}"
            f"{new_ver}{match.group('rest')}"
        )
        new_lines.append(updated_body + eol)
        applied.append(
            {
                "package": orig_name,
                "from_version": old_ver,
                "to_version": new_ver,
                "cves": list(fix_info["cves"]),
            }
        )

    if applied:
        _atomic_write_bytes(req_path, "".join(new_lines).encode("utf-8"))

    return applied


# ---------------------------------------------------------------------------
# 3. Frontend npm CVE Scanner & Auto-Fixer
# ---------------------------------------------------------------------------

def _resolve_npm_bin() -> Optional[str]:
    return shutil.which("npm")


def scan_npm_cves(frontend_dir: Path) -> dict[str, Any]:
    """Run `npm audit --json` in frontend_dir and extract moderate/high/critical advisories."""
    fdir = Path(frontend_dir)
    result: dict[str, Any] = {
        "scanner": "npm audit",
        "scanner_available": False,
        "frontend_dir": str(fdir),
        "advisories": [],
        "severity_counts": {
            "critical": 0,
            "high": 0,
            "moderate": 0,
            "low": 0,
            "info": 0,
            "total": 0,
        },
        "count": 0,
        "fixable_count": 0,
        "error": None,
    }
    if not (fdir / "package.json").is_file():
        result["error"] = f"package.json not found in {fdir}"
        return result

    npm_bin = _resolve_npm_bin()
    if not npm_bin:
        result["error"] = "npm binary is not installed"
        return result

    result["scanner_available"] = True
    try:
        proc = subprocess.run(
            [npm_bin, "audit", "--json"],
            cwd=str(fdir),
            capture_output=True,
            text=True,
            timeout=180,
            check=False,
        )
    except Exception as exc:
        result["error"] = f"Failed to execute npm audit: {exc}"
        return result

    raw_out = (proc.stdout or "").strip()
    if not raw_out:
        if proc.returncode != 0:
            result["error"] = (proc.stderr or "").strip() or f"npm audit exited with {proc.returncode}"
        return result

    try:
        payload = json.loads(raw_out)
    except json.JSONDecodeError as exc:
        result["error"] = f"Invalid JSON from npm audit: {exc}"
        return result

    if isinstance(payload, dict) and payload.get("error"):
        err_obj = payload["error"]
        result["error"] = err_obj.get("summary") if isinstance(err_obj, dict) else str(err_obj)
        return result

    advisories: list[dict[str, Any]] = []
    meta_vulns = (payload.get("metadata") or {}).get("vulnerabilities") if isinstance(payload, dict) else None
    if isinstance(meta_vulns, dict):
        for sev in ("critical", "high", "moderate", "low", "info"):
            result["severity_counts"][sev] = int(meta_vulns.get(sev, 0) or 0)
        result["severity_counts"]["total"] = int(
            meta_vulns.get("total", sum(result["severity_counts"][s] for s in ("critical", "high", "moderate", "low", "info")))
        )

    # npm v7+ schema: {"vulnerabilities": {"pkg": {...}}}
    if isinstance(payload, dict) and isinstance(payload.get("vulnerabilities"), dict):
        for pkg_name, info in payload["vulnerabilities"].items():
            if not isinstance(info, dict):
                continue
            sev = str(info.get("severity") or "").lower()
            if sev not in ("moderate", "high", "critical"):
                continue
            via_titles: list[str] = []
            for item in (info.get("via") or []):
                if isinstance(item, dict):
                    label = item.get("url") or item.get("title") or item.get("name")
                    if label:
                        via_titles.append(str(label))
                elif isinstance(item, str):
                    via_titles.append(item)
            fix_avail = bool(info.get("fixAvailable"))
            advisories.append(
                {
                    "package": str(pkg_name),
                    "severity": sev,
                    "range": str(info.get("range") or ""),
                    "via": list(dict.fromkeys(via_titles)),
                    "fix_available": fix_avail,
                }
            )
    # Legacy npm v6 schema: {"advisories": {"id": {...}}}
    elif isinstance(payload, dict) and isinstance(payload.get("advisories"), dict):
        for adv_id, adv in payload["advisories"].items():
            if not isinstance(adv, dict):
                continue
            sev = str(adv.get("severity") or "").lower()
            if sev not in ("moderate", "high", "critical"):
                continue
            advisories.append(
                {
                    "id": str(adv_id),
                    "package": str(adv.get("module_name") or ""),
                    "severity": sev,
                    "title": str(adv.get("title") or ""),
                    "patched_versions": str(adv.get("patched_versions") or ""),
                    "fix_available": bool(adv.get("patched_versions") and adv.get("patched_versions") != "<0.0.0"),
                }
            )

    result["advisories"] = advisories
    result["count"] = len(advisories)
    result["fixable_count"] = sum(1 for a in advisories if a.get("fix_available"))
    return result


def apply_npm_fixes(frontend_dir: Path) -> dict[str, Any]:
    """Run `npm audit fix` cleanly in frontend_dir."""
    fdir = Path(frontend_dir)
    npm_bin = _resolve_npm_bin()
    if not npm_bin:
        return {
            "ok": False,
            "returncode": -1,
            "stdout": "",
            "stderr": "npm binary is not installed",
            "changed": False,
        }
    if not (fdir / "package.json").is_file():
        return {
            "ok": False,
            "returncode": -1,
            "stdout": "",
            "stderr": f"package.json not found in {fdir}",
            "changed": False,
        }

    before_pkg = (fdir / "package.json").read_bytes()
    lock_path = fdir / "package-lock.json"
    before_lock = lock_path.read_bytes() if lock_path.is_file() else None

    try:
        proc = subprocess.run(
            [npm_bin, "audit", "fix"],
            cwd=str(fdir),
            capture_output=True,
            text=True,
            timeout=240,
            check=False,
        )
    except Exception as exc:
        return {
            "ok": False,
            "returncode": -1,
            "stdout": "",
            "stderr": str(exc),
            "changed": False,
        }

    after_pkg = (fdir / "package.json").read_bytes() if (fdir / "package.json").is_file() else None
    after_lock = lock_path.read_bytes() if lock_path.is_file() else None
    changed = (before_pkg != after_pkg) or (before_lock != after_lock)

    return {
        "ok": proc.returncode == 0,
        "returncode": proc.returncode,
        "stdout": (proc.stdout or "").strip()[-4000:],
        "stderr": (proc.stderr or "").strip()[-4000:],
        "changed": changed,
    }


# ---------------------------------------------------------------------------
# 4. Linux OS / NGINX / OpenSSL Security Update Scanner
# ---------------------------------------------------------------------------

def scan_os_nginx_updates() -> dict[str, Any]:
    """Inspect pending OS/nginx/openssl security upgrades via `apt-get -s upgrade`."""
    if not sys.platform.startswith("linux"):
        return {
            "scanner": "apt-get",
            "supported": False,
            "skipped": True,
            "reason": f"Non-Linux host ({sys.platform})",
            "pending_packages": [],
            "security_packages": [],
            "count": 0,
            "error": None,
        }

    apt_bin = shutil.which("apt-get")
    if not apt_bin:
        return {
            "scanner": "apt-get",
            "supported": False,
            "skipped": True,
            "reason": "apt-get binary not available on this host",
            "pending_packages": [],
            "security_packages": [],
            "count": 0,
            "error": None,
        }

    env = dict(os.environ)
    env["LANG"] = "C"
    env["LC_ALL"] = "C"
    try:
        proc = subprocess.run(
            [apt_bin, "-s", "upgrade"],
            capture_output=True,
            text=True,
            timeout=120,
            env=env,
            check=False,
        )
    except Exception as exc:
        return {
            "scanner": "apt-get",
            "supported": True,
            "skipped": False,
            "reason": None,
            "pending_packages": [],
            "security_packages": [],
            "count": 0,
            "error": str(exc),
        }

    pending: list[dict[str, Any]] = []
    security_pkgs: list[dict[str, Any]] = []
    for line in (proc.stdout or "").splitlines():
        m = _APT_INST_RE.match(line.strip())
        if not m:
            continue
        pkg = m.group("pkg")
        origin = m.group("origin")
        is_sec = ("security" in origin.lower()) or any(
            pkg.lower().startswith(prefix) for prefix in OS_SECURITY_PACKAGE_PREFIXES
        )
        entry = {
            "package": pkg,
            "from_version": m.group("old") or "",
            "to_version": m.group("new"),
            "origin": origin,
            "is_security": is_sec,
        }
        pending.append(entry)
        if is_sec:
            security_pkgs.append(entry)

    return {
        "scanner": "apt-get",
        "supported": True,
        "skipped": False,
        "reason": None,
        "pending_packages": pending,
        "security_packages": security_pkgs,
        "count": len(security_pkgs),
        "total_pending": len(pending),
        "error": None if proc.returncode == 0 else ((proc.stderr or "").strip() or f"apt-get exited with {proc.returncode}"),
    }


def apply_os_security_updates(security_packages: list[dict[str, Any]]) -> dict[str, Any]:
    """Apply pending apt security updates for nginx/openssl/OS packages on Linux."""
    if not sys.platform.startswith("linux"):
        return {"ok": False, "skipped": True, "reason": f"Non-Linux host ({sys.platform})", "upgraded": []}
    apt_bin = shutil.which("apt-get")
    if not apt_bin:
        return {"ok": False, "skipped": True, "reason": "apt-get not available", "upgraded": []}

    pkg_names = [
        str(p.get("package") or "").strip()
        for p in (security_packages or [])
        if re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.+\-:]+", str(p.get("package") or "").strip())
    ]
    if not pkg_names:
        return {"ok": True, "skipped": True, "reason": "No security packages to upgrade", "upgraded": []}

    env = dict(os.environ)
    env["DEBIAN_FRONTEND"] = "noninteractive"
    try:
        proc = subprocess.run(
            [apt_bin, "-y", "--only-upgrade", "install"] + pkg_names,
            capture_output=True,
            text=True,
            timeout=300,
            env=env,
            check=False,
        )
        return {
            "ok": proc.returncode == 0,
            "skipped": False,
            "returncode": proc.returncode,
            "upgraded": pkg_names if proc.returncode == 0 else [],
            "stderr": (proc.stderr or "").strip()[-2000:],
        }
    except Exception as exc:
        return {"ok": False, "skipped": False, "error": str(exc), "upgraded": []}


# ---------------------------------------------------------------------------
# 5. Verification Gate (Backend unittest + Frontend Vite build)
# ---------------------------------------------------------------------------

def run_verification_gate(repo_root: Path, skip_frontend: bool = False) -> dict[str, Any]:
    """Run backend commerce test suite AND frontend production build."""
    root = Path(repo_root).resolve()
    errors: list[str] = []

    # Backend verification gate
    backend_ok = False
    tests_dir = root / "tests"
    if not tests_dir.is_dir():
        errors.append(f"Backend tests directory not found: {tests_dir}")
    else:
        env = dict(os.environ)
        backend_dir = str(root / "backend")
        existing_pp = env.get("PYTHONPATH", "")
        env["PYTHONPATH"] = f"{backend_dir}{os.pathsep}{existing_pp}" if existing_pp else backend_dir
        try:
            proc = subprocess.run(
                [
                    sys.executable,
                    "-m",
                    "unittest",
                    "discover",
                    "-s",
                    "tests",
                    "-p",
                    "test_commerce_full_suite.py",
                ],
                cwd=str(root),
                env=env,
                capture_output=True,
                text=True,
                timeout=300,
                check=False,
            )
            backend_ok = proc.returncode == 0
            if not backend_ok:
                err_tail = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-1500:]
                errors.append(f"Backend unittest gate failed (rc={proc.returncode}): {err_tail}")
        except Exception as exc:
            errors.append(f"Backend unittest execution error: {exc}")

    # Frontend verification gate
    frontend_ok = True
    if not skip_frontend:
        frontend_ok = False
        fdir = root / "frontend"
        npm_bin = _resolve_npm_bin()
        if not (fdir / "package.json").is_file():
            errors.append(f"Frontend package.json not found in {fdir}")
        elif not npm_bin:
            errors.append("npm binary not available for frontend build verification")
        else:
            try:
                proc = subprocess.run(
                    [npm_bin, "run", "build"],
                    cwd=str(fdir),
                    capture_output=True,
                    text=True,
                    timeout=240,
                    check=False,
                )
                frontend_ok = proc.returncode == 0
                if not frontend_ok:
                    err_tail = ((proc.stderr or "") + "\n" + (proc.stdout or "")).strip()[-1500:]
                    errors.append(f"Frontend build gate failed (rc={proc.returncode}): {err_tail}")
            except Exception as exc:
                errors.append(f"Frontend build execution error: {exc}")

    return {
        "passed": bool(backend_ok and frontend_ok),
        "backend_ok": bool(backend_ok),
        "frontend_ok": bool(frontend_ok),
        "errors": errors,
    }


def _invoke_verify_fn(
    verify_fn: Callable[..., dict[str, Any]],
    repo_root: Path,
    skip_frontend: bool,
) -> dict[str, Any]:
    """Invoke an injectable verification function flexibly across test signatures."""
    try:
        sig = inspect.signature(verify_fn)
        params = list(sig.parameters.values())
        has_var_kw = any(p.kind == inspect.Parameter.VAR_KEYWORD for p in params)
        has_var_pos = any(p.kind == inspect.Parameter.VAR_POSITIONAL for p in params)
        param_names = {p.name for p in params}
        if len(params) == 0:
            res = verify_fn()
        elif "skip_frontend" in param_names or has_var_kw:
            res = verify_fn(repo_root, skip_frontend=skip_frontend)
        elif len(params) >= 2 or has_var_pos:
            res = verify_fn(repo_root, skip_frontend)
        else:
            res = verify_fn(repo_root)
    except (TypeError, ValueError):
        res = verify_fn(repo_root)

    if isinstance(res, dict):
        return {
            "passed": bool(res.get("passed", False)),
            "backend_ok": bool(res.get("backend_ok", res.get("passed", False))),
            "frontend_ok": bool(res.get("frontend_ok", res.get("passed", False))),
            "errors": list(res.get("errors") or []),
        }
    passed = bool(res)
    return {
        "passed": passed,
        "backend_ok": passed,
        "frontend_ok": passed,
        "errors": [] if passed else ["Custom verification gate returned False"],
    }


# ---------------------------------------------------------------------------
# 6. End-to-End Self-Healing Autofix Cycle
# ---------------------------------------------------------------------------

def run_autofix_cycle(
    repo_root: Path,
    *,
    apply: bool = False,
    apply_os: bool = False,
    skip_os: bool = False,
    skip_frontend: bool = False,
    skip_tests: bool = False,
    status_file: Optional[Path] = None,
    verify_fn: Optional[Callable[..., dict[str, Any]]] = None,
) -> dict[str, Any]:
    """Run CVE scan, optionally apply fixes, verify, rollback on failure, and write status JSON."""
    root = Path(repo_root).resolve()
    target_status_file = Path(status_file) if status_file is not None else resolve_default_status_file(root)

    # 1. Always take an atomic snapshot BEFORE any file mutation
    snapshot = snapshot_manifests(root)

    # 2. Scan Python, npm, and OS/nginx
    req_path = root / "backend" / "requirements.txt"
    python_cves = scan_python_cves(req_path)

    if skip_frontend:
        npm_cves: dict[str, Any] = {
            "scanner": "npm audit",
            "scanner_available": False,
            "skipped": True,
            "frontend_dir": str(root / "frontend"),
            "advisories": [],
            "severity_counts": {"critical": 0, "high": 0, "moderate": 0, "low": 0, "info": 0, "total": 0},
            "count": 0,
            "fixable_count": 0,
            "error": None,
        }
    else:
        npm_cves = scan_npm_cves(root / "frontend")

    if skip_os:
        os_updates: dict[str, Any] = {
            "scanner": "apt-get",
            "supported": False,
            "skipped": True,
            "reason": "Skipped via --skip-os",
            "pending_packages": [],
            "security_packages": [],
            "count": 0,
            "error": None,
        }
    else:
        os_updates = scan_os_nginx_updates()

    applied_fixes: dict[str, Any] = {
        "python": [],
        "npm": None,
        "os": None,
    }
    verification: Optional[dict[str, Any]] = None
    rolled_back = False
    restored_files: list[str] = []

    py_vulns = python_cves.get("vulnerabilities") or []
    has_python_fixable = int(python_cves.get("fixable_count") or 0) > 0 or any(
        isinstance(v, dict) and bool(v.get("fix_versions") or v.get("fixed_version") or v.get("fix_version") or v.get("min_safe_version"))
        for v in py_vulns
    )
    has_npm_fixable = (not skip_frontend) and int(npm_cves.get("fixable_count") or 0) > 0
    has_os_fixable = apply_os and (not skip_os) and int(os_updates.get("count") or 0) > 0
    total_detected_cves = int(python_cves.get("count") or 0) + int(npm_cves.get("count") or 0)

    if apply and (has_python_fixable or has_npm_fixable or has_os_fixable):
        mutated_manifests = False

        if has_python_fixable:
            py_applied = apply_python_fixes(req_path, python_cves.get("vulnerabilities") or [])
            applied_fixes["python"] = py_applied
            if py_applied:
                mutated_manifests = True

        if has_npm_fixable:
            npm_res = apply_npm_fixes(root / "frontend")
            applied_fixes["npm"] = npm_res
            if npm_res.get("changed"):
                mutated_manifests = True

        if has_os_fixable:
            os_res = apply_os_security_updates(os_updates.get("security_packages") or [])
            applied_fixes["os"] = os_res

        if mutated_manifests or (has_os_fixable and (applied_fixes["os"] or {}).get("upgraded")):
            if verify_fn is not None:
                verification = _invoke_verify_fn(verify_fn, root, skip_frontend)
            elif not skip_tests:
                verification = run_verification_gate(root, skip_frontend=skip_frontend)
            else:
                verification = {
                    "passed": True,
                    "backend_ok": True,
                    "frontend_ok": True,
                    "skipped": True,
                    "errors": [],
                }

            if not verification.get("passed", False):
                restored_files = restore_manifests(root, snapshot)
                rolled_back = True
                status = "rolled_back"
            else:
                status = "patched"
        else:
            status = "advisory_only" if total_detected_cves > 0 else "clean"
    else:
        status = "advisory_only" if total_detected_cves > 0 else "clean"

    report: dict[str, Any] = {
        "last_run_at": _utc_now_iso(),
        "mode": "apply" if apply else "dry_run",
        "status": status,
        "python_cves": python_cves,
        "npm_cves": npm_cves,
        "os_updates": os_updates,
        "applied_fixes": applied_fixes,
        "verification": verification,
        "rolled_back": rolled_back,
        "restored_files": restored_files,
        "schedule": "Weekly (Sunday 03:00 UTC) + Post-Install",
        "rollback_enabled": True,
        "cli_command": "python3 scripts/openix_cve_autofixer.py --apply",
    }

    try:
        _atomic_write_bytes(
            target_status_file,
            (json.dumps(report, indent=2, ensure_ascii=False) + "\n").encode("utf-8"),
        )
    except OSError as exc:
        report["status_file_error"] = str(exc)

    return report


# ---------------------------------------------------------------------------
# 7. Weekly Cron Installer (Sunday 03:00 UTC)
# ---------------------------------------------------------------------------

def install_weekly_cron(
    repo_root: Path,
    cron_path: Path = Path("/etc/cron.d/openix-cve-autofixer"),
) -> dict[str, Any]:
    """Write a weekly Sunday 03:00 UTC cron.d entry for OpenIX CVE Auto-Fixer."""
    root = Path(repo_root).resolve()
    script_path = (root / "scripts" / "openix_cve_autofixer.py").as_posix()
    cron_target = Path(cron_path)
    command = f"/usr/bin/env python3 {script_path} --apply >> /var/log/openix-cve-autofixer.log 2>&1"
    content = (
        "# OpenIX Self-Healing CVE Auto-Fixer (Weekly Sunday 03:00 UTC)\n"
        "SHELL=/bin/bash\n"
        "PATH=/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n"
        f"0 3 * * 0 root {command}\n"
    )
    _atomic_write_bytes(cron_target, content.encode("utf-8"))
    if os.name == "posix":
        try:
            os.chmod(cron_target, 0o644)
        except OSError:
            pass

    return {
        "installed": True,
        "cron_path": str(cron_target),
        "schedule": "0 3 * * 0",
        "schedule_human": "Weekly (Sunday 03:00 UTC)",
        "command": command,
        "content": content,
    }


# ---------------------------------------------------------------------------
# 8. CLI Entrypoint
# ---------------------------------------------------------------------------

def _build_arg_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="openix_cve_autofixer",
        description="OpenIX Self-Healing Automatic CVE Auto-Fixer CLI",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Scan and report CVEs without modifying any manifests (default mode).",
    )
    parser.add_argument(
        "--apply",
        action="store_true",
        help="Apply safe Python/npm CVE fixes, run verification gate, and auto-rollback on failure.",
    )
    parser.add_argument(
        "--apply-os",
        action="store_true",
        help="Also apply Linux apt OS/nginx/openssl security upgrades (requires --apply or implies it).",
    )
    parser.add_argument(
        "--skip-os",
        action="store_true",
        help="Skip OS/nginx apt security upgrade scanning.",
    )
    parser.add_argument(
        "--skip-frontend",
        action="store_true",
        help="Skip frontend npm audit scan and frontend build gate.",
    )
    parser.add_argument(
        "--skip-tests",
        action="store_true",
        help="Skip post-patch verification gate (not recommended in production).",
    )
    parser.add_argument(
        "--install-cron",
        action="store_true",
        help="Install weekly Sunday 03:00 UTC cron job (/etc/cron.d/openix-cve-autofixer).",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        dest="output_json",
        help="Print structured JSON output to stdout.",
    )
    parser.add_argument(
        "--repo-root",
        type=Path,
        default=Path(__file__).resolve().parent.parent,
        help="Path to OpenIX repository root.",
    )
    parser.add_argument(
        "--status-file",
        type=Path,
        default=None,
        help="Path to persistent status JSON file (default: DATA_DIR/cve_autofixer_status.json).",
    )
    return parser


def main(argv: Optional[list[str]] = None) -> int:
    parser = _build_arg_parser()
    args = parser.parse_args(argv)
    repo_root = args.repo_root.resolve()

    if args.install_cron:
        cron_res = install_weekly_cron(repo_root)
        if args.output_json:
            print(json.dumps(cron_res, indent=2, ensure_ascii=False))
        else:
            print(f"[OpenIX CVE Auto-Fixer] Installed weekly cron at {cron_res['cron_path']} ({cron_res['schedule']})")
        return 0

    apply_mode = bool(args.apply or args.apply_os) and not bool(args.dry_run)
    report = run_autofix_cycle(
        repo_root,
        apply=apply_mode,
        apply_os=bool(args.apply_os),
        skip_os=bool(args.skip_os),
        skip_frontend=bool(args.skip_frontend),
        skip_tests=bool(args.skip_tests),
        status_file=args.status_file,
    )

    if args.output_json:
        print(json.dumps(report, indent=2, ensure_ascii=False))
    else:
        py_cnt = report["python_cves"].get("count", 0)
        npm_cnt = report["npm_cves"].get("count", 0)
        os_cnt = report["os_updates"].get("count", 0)
        print(
            f"[OpenIX CVE Auto-Fixer] mode={report['mode']} status={report['status']} "
            f"python_cves={py_cnt} npm_cves={npm_cnt} os_security_updates={os_cnt} "
            f"rolled_back={report['rolled_back']}"
        )

    return 1 if report.get("status") == "rolled_back" else 0


if __name__ == "__main__":
    raise SystemExit(main())
