#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX Cryptographic PDF Digital Signature Engine (ISO 32000-2 / ETSI PAdES).

Standards & Legal Frameworks Supported:
- EU eIDAS: Regulation (EU) No 910/2014 & Regulation (EU) 2024/1183 (eIDAS 2.0) across
  all 27 EU Member States + EEA (IS, LI, NO) + UK (UK eIDAS) + Switzerland (ZertES).
- Türkiye 5070: 5070 Sayılı Elektronik İmza Kanunu, TBK Madde 14–15, BTK ESHS
  (Elektronik Sertifika Hizmet Sağlayıcıları) Nitelikli Elektronik Sertifika (NES / e-İmza).
- International: UNCITRAL Model Law on Electronic Signatures (MLES) & ESIGN/UETA.

Security & PKI Guarantees:
- ZERO bundled certificates, private keys, or signature images in source code or repo.
- All instance PKI material resides strictly in `DATA_DIR / "pki"` with `0600` permissions.
- All PKCS#12 passphrases are encrypted at rest via `payment_providers.encrypt_secrets`
  (PBKDF2-HMAC-SHA256 + SHA-256 CTR + HMAC-SHA256 Encrypt-then-MAC).
- Member-supplied one-time `.p12`/`.pfx` files and passphrases are processed strictly in RAM
  and NEVER written to persistent storage or logs.
- Real ISO 32000-2 `/ByteRange` + `/SubFilter /ETSI.CAdES.detached` PAdES signing & cryptographic
  tamper verification powered by pyHanko + cryptography.
"""
from __future__ import annotations

import asyncio
import base64
import concurrent.futures
import datetime
import hashlib
import hmac
import html as _h
import io
import json
import logging
import os
import re
import secrets
import unicodedata
from pathlib import Path
from typing import Any, Callable, Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, Request, UploadFile
from pydantic import BaseModel, Field

from database import DATA_DIR, get_conn, get_settings_dict, record_audit, set_setting
from notifier import emit_notification, send_mail_with_settings
from payment_providers import decrypt_secrets, encrypt_secrets

logger = logging.getLogger("openix.digital_signature")
# Suppress noisy expected PathBuildingError tracebacks from pyHanko during offline validation of self-signed seals
logging.getLogger("pyhanko.sign.validation.generic_cms").setLevel(logging.CRITICAL)

# ---------------------------------------------------------------------------
# Legal Frameworks, Country Map & EU QTSP / Türkiye BTK ESHS Catalog
# ---------------------------------------------------------------------------

LEGAL_FRAMEWORKS: dict[str, dict[str, Any]] = {
    "EU-eIDAS": {
        "code": "EU-eIDAS",
        "name": "EU eIDAS (Regulation (EU) No 910/2014)",
        "short_name": "EU eIDAS",
        "region": "European Union / EEA / UK / Switzerland",
        "statute": "Regulation (EU) No 910/2014 (eIDAS) & Regulation (EU) 2024/1183 (eIDAS 2.0); UK eIDAS; Swiss ZertES",
        "technical_standard": "ETSI EN 319 142-1 (PAdES) / ISO 32000-2",
        "signature_levels": ["SES", "AdES", "AdES-QC", "QES"],
        "description": (
            "Cross-border legally recognized electronic signatures across all 27 EU Member States, "
            "EEA (IS, LI, NO), United Kingdom, and Switzerland. Supports Advanced Electronic Signatures "
            "(AdES / PAdES-B) sealed by the Exchange and Qualified Electronic Signatures (QES) from EU QTSPs."
        ),
        "consent_statement": (
            "I acknowledge and agree to execute this Interconnection Agreement electronically under "
            "Regulation (EU) No 910/2014 (eIDAS), confirming that I am authorized to bind the Participant "
            "organization and that this cryptographic PAdES record carries full legal effect."
        ),
    },
    "TR-5070": {
        "code": "TR-5070",
        "name": "Türkiye 5070 Sayılı Elektronik İmza Kanunu / BTK ESHS",
        "short_name": "TR 5070 / BTK ESHS",
        "region": "Türkiye (Republic of Türkiye)",
        "statute": "5070 Sayılı Elektronik İmza Kanunu, 6098 Sayılı TBK Madde 14–15, BTK ESHS Yönetmeliği",
        "technical_standard": "ETSI EN 319 142-1 (PAdES) / ISO 32000-2 / BTK NES",
        "signature_levels": ["AdES", "NES (QES / e-İmza)"],
        "description": (
            "Türkiye 5070 Sayılı Elektronik İmza Kanunu ve TBK Madde 14–15 uyumlu elektronik imza çerçevesi. "
            "BTK yetkili ESHS (e-Tuğra, E-Güven, TürkTrust, Kamu SM / TÜBİTAK, E-İmzaTR) Nitelikli Elektronik "
            "Sertifikaları (NES) ile harici USB e-İmza veya PKCS#12 PAdES imzalama ve doğrulama desteği sunar."
        ),
        "consent_statement": (
            "5070 Sayılı Elektronik İmza Kanunu ve 6098 Sayılı Türk Borçlar Kanunu Madde 14–15 kapsamında "
            "yetkili temsilci sıfatıyla bu Ara Bağlantı Sözleşmesini elektronik ortamda onayladığımı ve "
            "kriptografik PAdES bütünlük kaydının bağlayıcılığını kabul ederim."
        ),
    },
    "INTL-UNCITRAL": {
        "code": "INTL-UNCITRAL",
        "name": "International Commercial Electronic Signature (UNCITRAL MLES)",
        "short_name": "UNCITRAL / Global",
        "region": "Global / Cross-Border",
        "statute": "UNCITRAL Model Law on Electronic Signatures (2001), US ESIGN Act / UETA",
        "technical_standard": "ISO 32000-2 / ETSI EN 319 142-1 (PAdES)",
        "signature_levels": ["SES", "AdES", "X.509 PAdES"],
        "description": (
            "Globally recognized cryptographic PDF signature standard compatible with Adobe Acrobat, "
            "UNCITRAL Model Law on Electronic Signatures, and international telecommunications peering contracts."
        ),
        "consent_statement": (
            "I agree to execute this Interconnection Agreement electronically under applicable international "
            "electronic signature law (UNCITRAL MLES / ESIGN), confirming my authority to bind the Participant."
        ),
    },
}

EU_EEA_UK_CH_COUNTRIES: list[dict[str, str]] = [
    {"code": "AT", "name": "Austria", "framework": "EU-eIDAS"},
    {"code": "BE", "name": "Belgium", "framework": "EU-eIDAS"},
    {"code": "BG", "name": "Bulgaria", "framework": "EU-eIDAS"},
    {"code": "HR", "name": "Croatia", "framework": "EU-eIDAS"},
    {"code": "CY", "name": "Cyprus", "framework": "EU-eIDAS"},
    {"code": "CZ", "name": "Czechia", "framework": "EU-eIDAS"},
    {"code": "DK", "name": "Denmark", "framework": "EU-eIDAS"},
    {"code": "EE", "name": "Estonia", "framework": "EU-eIDAS"},
    {"code": "FI", "name": "Finland", "framework": "EU-eIDAS"},
    {"code": "FR", "name": "France", "framework": "EU-eIDAS"},
    {"code": "DE", "name": "Germany", "framework": "EU-eIDAS"},
    {"code": "GR", "name": "Greece", "framework": "EU-eIDAS"},
    {"code": "HU", "name": "Hungary", "framework": "EU-eIDAS"},
    {"code": "IE", "name": "Ireland", "framework": "EU-eIDAS"},
    {"code": "IT", "name": "Italy", "framework": "EU-eIDAS"},
    {"code": "LV", "name": "Latvia", "framework": "EU-eIDAS"},
    {"code": "LT", "name": "Lithuania", "framework": "EU-eIDAS"},
    {"code": "LU", "name": "Luxembourg", "framework": "EU-eIDAS"},
    {"code": "MT", "name": "Malta", "framework": "EU-eIDAS"},
    {"code": "NL", "name": "Netherlands", "framework": "EU-eIDAS"},
    {"code": "PL", "name": "Poland", "framework": "EU-eIDAS"},
    {"code": "PT", "name": "Portugal", "framework": "EU-eIDAS"},
    {"code": "RO", "name": "Romania", "framework": "EU-eIDAS"},
    {"code": "SK", "name": "Slovakia", "framework": "EU-eIDAS"},
    {"code": "SI", "name": "Slovenia", "framework": "EU-eIDAS"},
    {"code": "ES", "name": "Spain", "framework": "EU-eIDAS"},
    {"code": "SE", "name": "Sweden", "framework": "EU-eIDAS"},
    {"code": "IS", "name": "Iceland (EEA)", "framework": "EU-eIDAS"},
    {"code": "LI", "name": "Liechtenstein (EEA)", "framework": "EU-eIDAS"},
    {"code": "NO", "name": "Norway (EEA)", "framework": "EU-eIDAS"},
    {"code": "GB", "name": "United Kingdom (UK eIDAS)", "framework": "EU-eIDAS"},
    {"code": "CH", "name": "Switzerland (ZertES)", "framework": "EU-eIDAS"},
]

OTHER_COUNTRIES: list[dict[str, str]] = [
    {"code": "TR", "name": "Türkiye", "framework": "TR-5070"},
    {"code": "US", "name": "United States", "framework": "INTL-UNCITRAL"},
    {"code": "CA", "name": "Canada", "framework": "INTL-UNCITRAL"},
    {"code": "AE", "name": "United Arab Emirates", "framework": "INTL-UNCITRAL"},
    {"code": "SG", "name": "Singapore", "framework": "INTL-UNCITRAL"},
    {"code": "JP", "name": "Japan", "framework": "INTL-UNCITRAL"},
    {"code": "AU", "name": "Australia", "framework": "INTL-UNCITRAL"},
    {"code": "BR", "name": "Brazil", "framework": "INTL-UNCITRAL"},
    {"code": "ZA", "name": "South Africa", "framework": "INTL-UNCITRAL"},
    {"code": "INTL", "name": "Other / International", "framework": "INTL-UNCITRAL"},
]

SUPPORTED_COUNTRIES: list[dict[str, str]] = EU_EEA_UK_CH_COUNTRIES + OTHER_COUNTRIES
COUNTRY_FRAMEWORK_MAP: dict[str, str] = {c["code"]: c["framework"] for c in SUPPORTED_COUNTRIES}

RECOGNIZED_TSPS: list[dict[str, Any]] = [
    # Türkiye BTK ESHS (5070 Sayılı Kanun)
    {"id": "tr-etugra", "name": "e-Tuğra", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["e-tugra", "etugra", "e-tuğra", "ebg bilisim"]},
    {"id": "tr-eguven", "name": "E-Güven", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["e-guven", "eguven", "e-güven", "elektronik bilgi guvenligi"]},
    {"id": "tr-turktrust", "name": "TürkTrust", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["turktrust", "türktrust"]},
    {"id": "tr-kamusm", "name": "Kamu SM", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["kamu sm", "kamusm", "kamu sertifikasyon merkezi"]},
    {"id": "tr-tubitak", "name": "TÜBİTAK", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["tubitak", "tübitak", "bilgem", "uekae"]},
    {"id": "tr-eimzatr", "name": "E-İmzaTR", "country": "TR", "framework": "TR-5070", "accreditation": "BTK ESHS (5070)", "patterns": ["e-imzatr", "eimzatr", "e-imza tr", "e-imza bilgi guvenligi"]},
    # Germany
    {"id": "de-dtrust", "name": "D-Trust", "country": "DE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["d-trust", "dtrust"]},
    {"id": "de-bundesdruckerei", "name": "Bundesdruckerei", "country": "DE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["bundesdruckerei"]},
    {"id": "de-telekom", "name": "Deutsche Telekom", "country": "DE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["deutsche telekom", "t-telesec", "telekom security"]},
    # Netherlands / Global EU QTSPs
    {"id": "nl-pkioverheid", "name": "PKIoverheid", "country": "NL", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["pkioverheid", "staat der nederlanden"]},
    {"id": "nl-quovadis", "name": "QuoVadis", "country": "NL", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["quovadis", "quo vadis"]},
    {"id": "eu-digicert", "name": "DigiCert", "country": "NL", "framework": "EU-eIDAS", "accreditation": "EU QTSP / AATL", "patterns": ["digicert"]},
    {"id": "be-globalsign", "name": "GlobalSign", "country": "BE", "framework": "EU-eIDAS", "accreditation": "EU QTSP / AATL", "patterns": ["globalsign"]},
    # Italy
    {"id": "it-infocert", "name": "InfoCert", "country": "IT", "framework": "EU-eIDAS", "accreditation": "EU QTSP (AgID / eIDAS)", "patterns": ["infocert"]},
    {"id": "it-arubapec", "name": "ArubaPEC", "country": "IT", "framework": "EU-eIDAS", "accreditation": "EU QTSP (AgID / eIDAS)", "patterns": ["arubapec", "aruba pec"]},
    {"id": "it-namirial", "name": "Namirial", "country": "IT", "framework": "EU-eIDAS", "accreditation": "EU QTSP (AgID / eIDAS)", "patterns": ["namirial"]},
    # Spain
    {"id": "es-fnmt", "name": "FNMT", "country": "ES", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["fnmt", "fabrica nacional de moneda y timbre", "fnmt-rcm"]},
    {"id": "es-camerfirma", "name": "Camerfirma", "country": "ES", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["camerfirma"]},
    # France
    {"id": "fr-certigna", "name": "Certigna", "country": "FR", "framework": "EU-eIDAS", "accreditation": "EU QTSP (ANSSI / eIDAS)", "patterns": ["certigna", "dhimyotis"]},
    {"id": "fr-universign", "name": "Universign", "country": "FR", "framework": "EU-eIDAS", "accreditation": "EU QTSP (ANSSI / eIDAS)", "patterns": ["universign", "cryptolog"]},
    {"id": "fr-yousign", "name": "Yousign", "country": "FR", "framework": "EU-eIDAS", "accreditation": "EU QTSP (ANSSI / eIDAS)", "patterns": ["yousign"]},
    # Switzerland
    {"id": "ch-swisssign", "name": "SwissSign", "country": "CH", "framework": "EU-eIDAS", "accreditation": "ZertES / eIDAS QTSP", "patterns": ["swisssign"]},
    {"id": "ch-swisscom", "name": "Swisscom", "country": "CH", "framework": "EU-eIDAS", "accreditation": "ZertES / eIDAS QTSP", "patterns": ["swisscom"]},
    # Poland
    {"id": "pl-certum", "name": "Certum", "country": "PL", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["certum", "asseco data systems"]},
    {"id": "pl-kir", "name": "KIR", "country": "PL", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["krajowa izba rozliczeniowa", "szafir", "kir s.a."]},
    # Baltics
    {"id": "ee-skid", "name": "SK ID Solutions", "country": "EE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["sk id solutions", "sertifitseerimiskeskus"]},
    {"id": "ee-smartid", "name": "Smart-ID", "country": "EE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["smart-id", "smartid"]},
    # Austria / Bulgaria / Luxembourg
    {"id": "at-atrust", "name": "A-Trust", "country": "AT", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["a-trust", "atrust"]},
    {"id": "bg-evrotrust", "name": "Evrotrust", "country": "BG", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["evrotrust"]},
    {"id": "lu-luxtrust", "name": "LuxTrust", "country": "LU", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["luxtrust"]},
    # Nordics & Benelux
    {"id": "se-bankid", "name": "BankID", "country": "SE", "framework": "EU-eIDAS", "accreditation": "Nordic eID / eIDAS", "patterns": ["bankid"]},
    {"id": "no-buypass", "name": "Buypass", "country": "NO", "framework": "EU-eIDAS", "accreditation": "EEA QTSP (eIDAS)", "patterns": ["buypass"]},
    {"id": "dk-mitid", "name": "MitID", "country": "DK", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["mitid", "nemid", "danid"]},
    {"id": "be-itsme", "name": "itsme", "country": "BE", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["itsme", "belgian mobile id"]},
    # Central / Eastern / Southern Europe
    {"id": "cz-postsignum", "name": "PostSignum", "country": "CZ", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["postsignum", "ceska posta"]},
    {"id": "hr-fina", "name": "FINA", "country": "HR", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["fina rdc", "financijska agencija"]},
    {"id": "ro-certsign", "name": "certSIGN", "country": "RO", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["certsign"]},
    {"id": "hu-microsec", "name": "Microsec", "country": "HU", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["microsec", "e-szigno"]},
    {"id": "gr-harica", "name": "Harica", "country": "GR", "framework": "EU-eIDAS", "accreditation": "EU QTSP (eIDAS)", "patterns": ["harica", "hellenic academic and research institutions"]},
]


def _normalize_match_text(text: str) -> str:
    """Fold Unicode & Turkish-specific letters into lowercase ASCII for reliable TSP matching."""
    if not text:
        return ""
    # Explicit Turkish dotted/dotless I & common diacritic replacements before NFKD
    tr_map = str.maketrans({
        "İ": "i", "I": "i", "ı": "i",
        "Ğ": "g", "ğ": "g",
        "Ş": "s", "ş": "s",
        "Ü": "u", "ü": "u",
        "Ö": "o", "ö": "o",
        "Ç": "c", "ç": "c",
    })
    folded = text.translate(tr_map).lower()
    norm = unicodedata.normalize("NFKD", folded)
    return "".join(ch for ch in norm if not unicodedata.combining(ch))


def match_recognized_tsp(
    issuer_cn: str = "",
    issuer_org: str = "",
    subject_cn: str = "",
    subject_org: str = "",
) -> Optional[dict[str, str]]:
    """Match X.509 issuer/subject attributes against EU QTSPs and Türkiye BTK ESHS CAs."""
    haystack = _normalize_match_text(f"{issuer_cn} | {issuer_org}")
    fallback = _normalize_match_text(f"{subject_cn} | {subject_org}")
    for tsp in RECOGNIZED_TSPS:
        for pat in tsp["patterns"]:
            np = _normalize_match_text(pat)
            if np and (np in haystack or (not haystack.strip(" |") and np in fallback)):
                return {
                    "id": tsp["id"],
                    "name": tsp["name"],
                    "country": tsp["country"],
                    "framework": tsp["framework"],
                    "accreditation": tsp["accreditation"],
                }
    # Also check subject if issuer didn't match (e.g., TSP root/issuing cert itself)
    if fallback:
        for tsp in RECOGNIZED_TSPS:
            for pat in tsp["patterns"]:
                np = _normalize_match_text(pat)
                if np and np in fallback:
                    return {
                        "id": tsp["id"],
                        "name": tsp["name"],
                        "country": tsp["country"],
                        "framework": tsp["framework"],
                        "accreditation": tsp["accreditation"],
                    }
    return None


# ---------------------------------------------------------------------------
# PKI Storage & Helpers (Strict DATA_DIR / "pki", chmod 0600)
# ---------------------------------------------------------------------------

def _pki_dir() -> Path:
    p = DATA_DIR / "pki"
    p.mkdir(parents=True, exist_ok=True)
    try:
        os.chmod(p, 0o700)
    except OSError:
        pass
    return p


def _operator_p12_path() -> Path:
    return _pki_dir() / "operator_signing.p12"


def _instance_seal_p12_path() -> Path:
    return _pki_dir() / "instance_seal.p12"


def _write_secure_file(target: Path, data: bytes) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    tmp = target.with_suffix(target.suffix + f".{secrets.token_hex(4)}.tmp")
    tmp.write_bytes(data)
    try:
        os.chmod(tmp, 0o600)
    except OSError:
        pass
    tmp.replace(target)
    try:
        os.chmod(target, 0o600)
    except OSError:
        pass


def has_operator_p12() -> bool:
    return _operator_p12_path().is_file()


def has_instance_seal_p12() -> bool:
    return _instance_seal_p12_path().is_file()


def _encrypt_passphrase(passphrase: str) -> str:
    return encrypt_secrets({
        "passphrase": passphrase or "",
        "has_passphrase": "1" if passphrase else "0",
    })


def _decrypt_passphrase(enc_blob: str) -> str:
    if not enc_blob:
        return ""
    try:
        d = decrypt_secrets(str(enc_blob))
        return str(d.get("passphrase", ""))
    except Exception:
        return ""


def _utc_now_dt() -> datetime.datetime:
    return datetime.datetime.now(datetime.timezone.utc)


def _utc_now_iso() -> str:
    return _utc_now_dt().strftime("%Y-%m-%dT%H:%M:%SZ")


def _client_ip(request: Optional[Request]) -> str:
    if request is None:
        return ""
    xff = (request.headers.get("x-forwarded-for") or "").split(",")[0].strip()
    if xff:
        return xff[:64]
    xri = (request.headers.get("x-real-ip") or "").strip()
    if xri:
        return xri[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return ""


def _run_sync_in_thread_if_loop(fn: Callable[..., Any], *args: Any, **kwargs: Any) -> Any:
    """Safely execute synchronous pyHanko calls even when invoked inside an active asyncio loop."""
    try:
        asyncio.get_running_loop()
        in_loop = True
    except RuntimeError:
        in_loop = False
    if not in_loop:
        return fn(*args, **kwargs)
    with concurrent.futures.ThreadPoolExecutor(max_workers=1) as pool:
        fut = pool.submit(fn, *args, **kwargs)
        return fut.result()


def _is_pyhanko_available() -> bool:
    try:
        import pyhanko.sign.signers  # noqa: F401
        return True
    except Exception:
        return False


# ---------------------------------------------------------------------------
# Database Schema & Default Settings
# ---------------------------------------------------------------------------

def ensure_digital_signature_schema() -> None:
    conn = get_conn()
    try:
        conn.executescript(
            """
            CREATE TABLE IF NOT EXISTS digital_signature_records (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                signature_uid TEXT UNIQUE NOT NULL,
                submission_id INTEGER DEFAULT NULL,
                user_id INTEGER NOT NULL DEFAULT 0,
                asn INTEGER NOT NULL DEFAULT 0,
                legal_framework TEXT NOT NULL DEFAULT 'EU-eIDAS',
                country_code TEXT NOT NULL DEFAULT '',
                signing_method TEXT NOT NULL DEFAULT 'browser_pades',
                signer_name TEXT NOT NULL DEFAULT '',
                signer_title TEXT NOT NULL DEFAULT '',
                signer_email TEXT NOT NULL DEFAULT '',
                signer_org TEXT NOT NULL DEFAULT '',
                signer_ip TEXT NOT NULL DEFAULT '',
                signer_user_agent TEXT NOT NULL DEFAULT '',
                consent_accepted INTEGER NOT NULL DEFAULT 0,
                otp_verified INTEGER NOT NULL DEFAULT 0,
                document_sha256 TEXT NOT NULL DEFAULT '',
                pades_signed INTEGER NOT NULL DEFAULT 0,
                cert_subject TEXT NOT NULL DEFAULT '',
                cert_issuer TEXT NOT NULL DEFAULT '',
                cert_serial TEXT NOT NULL DEFAULT '',
                cert_fingerprint_sha256 TEXT NOT NULL DEFAULT '',
                recognized_tsp TEXT NOT NULL DEFAULT '',
                assurance_level TEXT NOT NULL DEFAULT '',
                verification_json TEXT NOT NULL DEFAULT '{}',
                executed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_dsig_records_uid ON digital_signature_records(signature_uid);
            CREATE INDEX IF NOT EXISTS idx_dsig_records_sha ON digital_signature_records(document_sha256);
            CREATE INDEX IF NOT EXISTS idx_dsig_records_asn ON digital_signature_records(asn);

            CREATE TABLE IF NOT EXISTS digital_signature_otps (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                user_id INTEGER NOT NULL,
                asn INTEGER NOT NULL,
                email TEXT NOT NULL DEFAULT '',
                salt TEXT NOT NULL,
                code_hash TEXT NOT NULL,
                attempts INTEGER NOT NULL DEFAULT 0,
                max_attempts INTEGER NOT NULL DEFAULT 5,
                used INTEGER NOT NULL DEFAULT 0,
                expires_at TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
            );

            CREATE INDEX IF NOT EXISTS idx_dsig_otps_user_asn ON digital_signature_otps(user_id, asn);
            """
        )

        # Ensure extra columns exist on contract_submissions
        sub_cols = {r["name"] for r in conn.execute("PRAGMA table_info(contract_submissions)").fetchall()}
        if sub_cols:
            for col, spec in (
                ("signing_method", "TEXT NOT NULL DEFAULT 'wet_pdf'"),
                ("legal_framework", "TEXT NOT NULL DEFAULT ''"),
                ("signature_uid", "TEXT NOT NULL DEFAULT ''"),
                ("document_sha256", "TEXT NOT NULL DEFAULT ''"),
                ("digital_sig_meta_json", "TEXT NOT NULL DEFAULT '{}'"),
            ):
                if col not in sub_cols:
                    conn.execute(f"ALTER TABLE contract_submissions ADD COLUMN {col} {spec}")

        existing = {r["key"] for r in conn.execute("SELECT key FROM settings").fetchall()}
        defaults = {
            "digital_signature_enabled": True,
            "digital_signature_default_framework": "EU-eIDAS",
            "digital_signature_require_otp": False,
            "digital_signature_seal_pdfs": True,
            "digital_signature_tsa_url": "",
            "digital_signature_p12_pass_enc": "",
            "digital_signature_instance_pass_enc": "",
        }
        for k, v in defaults.items():
            if k not in existing:
                conn.execute("INSERT OR IGNORE INTO settings (key, value) VALUES (?, ?)", (k, json.dumps(v)))
        conn.commit()
    finally:
        conn.close()


# ---------------------------------------------------------------------------
# Real PKCS#12 (.p12 / .pfx) Inspection & Instance Document Sealing CA
# ---------------------------------------------------------------------------

def _x509_attr(name, oid) -> str:
    try:
        attrs = name.get_attributes_for_oid(oid)
        if attrs:
            return str(attrs[0].value or "").strip()
    except Exception:
        pass
    return ""


def _cert_time_utc(cert, attr_utc: str, attr_legacy: str) -> datetime.datetime:
    dt = getattr(cert, attr_utc, None)
    if dt is not None:
        if dt.tzinfo is None:
            return dt.replace(tzinfo=datetime.timezone.utc)
        return dt.astimezone(datetime.timezone.utc)
    dt_leg = getattr(cert, attr_legacy)
    if dt_leg.tzinfo is None:
        return dt_leg.replace(tzinfo=datetime.timezone.utc)
    return dt_leg.astimezone(datetime.timezone.utc)


def _extract_x509_metadata(cert, extra_chain_count: int = 0) -> dict[str, Any]:
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes
    from cryptography.x509.oid import NameOID

    subject_cn = _x509_attr(cert.subject, NameOID.COMMON_NAME)
    subject_org = _x509_attr(cert.subject, NameOID.ORGANIZATION_NAME)
    subject_country = _x509_attr(cert.subject, NameOID.COUNTRY_NAME)
    subject_email = _x509_attr(cert.subject, NameOID.EMAIL_ADDRESS)
    if not subject_email:
        try:
            san = cert.extensions.get_extension_for_class(x509.SubjectAlternativeName).value
            emails = san.get_values_for_type(x509.RFC822Name)
            if emails:
                subject_email = str(emails[0]).strip()
        except Exception:
            pass

    issuer_cn = _x509_attr(cert.issuer, NameOID.COMMON_NAME)
    issuer_org = _x509_attr(cert.issuer, NameOID.ORGANIZATION_NAME)
    issuer_country = _x509_attr(cert.issuer, NameOID.COUNTRY_NAME)

    valid_from_dt = _cert_time_utc(cert, "not_valid_before_utc", "not_valid_before")
    valid_until_dt = _cert_time_utc(cert, "not_valid_after_utc", "not_valid_after")
    now_dt = _utc_now_dt()
    is_expired = now_dt > valid_until_dt or now_dt < valid_from_dt

    serial_hex = format(cert.serial_number, "X")
    fp_hex = cert.fingerprint(hashes.SHA256()).hex().upper()
    recognized_tsp = match_recognized_tsp(issuer_cn, issuer_org, subject_cn, subject_org)

    key_size = 0
    key_type = ""
    try:
        pub = cert.public_key()
        key_type = type(pub).__name__.replace("PublicKey", "").lstrip("_")
        key_size = int(getattr(pub, "key_size", 0) or 0)
    except Exception:
        pass

    return {
        "subject_cn": subject_cn,
        "subject_org": subject_org,
        "subject_country": subject_country,
        "subject_email": subject_email,
        "issuer_cn": issuer_cn,
        "issuer_org": issuer_org,
        "issuer_country": issuer_country,
        "serial_hex": serial_hex,
        "fingerprint_sha256": fp_hex,
        "valid_from": valid_from_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "valid_until": valid_until_dt.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "is_expired": is_expired,
        "chain_length": 1 + int(extra_chain_count),
        "key_type": key_type,
        "key_bits": key_size,
        "recognized_tsp": recognized_tsp,
    }


def _load_p12_key_and_certs(p12_bytes: bytes, passphrase: str = ""):
    """Load private key, leaf cert, and CA chain from PKCS#12 bytes cleanly."""
    from cryptography.hazmat.primitives.serialization import pkcs12

    if not p12_bytes:
        raise HTTPException(400, "PKCS#12 (.p12 / .pfx) file is empty.")

    candidates: list[Optional[bytes]]
    if passphrase:
        candidates = [passphrase.encode("utf-8")]
    else:
        candidates = [b"", None]

    last_err: Optional[Exception] = None
    for pwd in candidates:
        try:
            key, cert, cas = pkcs12.load_key_and_certificates(p12_bytes, pwd)
            if key is None or cert is None:
                raise HTTPException(
                    400,
                    "PKCS#12 bundle must contain both a signing private key and an X.509 certificate.",
                )
            return key, cert, list(cas or [])
        except HTTPException:
            raise
        except ValueError as exc:
            last_err = exc
        except Exception as exc:
            last_err = exc
    raise HTTPException(
        400,
        f"Invalid PKCS#12 (.p12/.pfx) certificate or incorrect passphrase ({str(last_err)[:140] if last_err else 'parse error'}).",
    )


def inspect_pkcs12(p12_bytes: bytes, passphrase: str = "") -> dict[str, Any]:
    """Parse and inspect a PKCS#12 (.p12/.pfx) certificate bundle without persisting anything."""
    _, cert, cas = _load_p12_key_and_certs(p12_bytes, passphrase)
    return _extract_x509_metadata(cert, extra_chain_count=len(cas))


def _generate_instance_seal_p12(s: dict[str, Any]) -> tuple[Path, str]:
    """Generate a clean, instance-local RSA-2048 X.509v3 Document Sealing PKCS#12 bundle."""
    from cryptography import x509
    from cryptography.hazmat.primitives import hashes, serialization
    from cryptography.hazmat.primitives.asymmetric import rsa
    from cryptography.hazmat.primitives.serialization import pkcs12
    from cryptography.x509.oid import NameOID

    ixp_short = str(s.get("ixp_shortname") or "OpenIX").strip()[:48] or "OpenIX"
    ixp_legal = str(s.get("ixp_legal_name") or s.get("ixp_name") or ixp_short).strip()[:96] or ixp_short
    noc_email = str(s.get("noc_email") or "").strip()
    country_raw = str(s.get("country") or "").strip().upper()

    private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
    name_attrs = [
        x509.NameAttribute(NameOID.COMMON_NAME, f"{ixp_short} Document Sealing CA"),
        x509.NameAttribute(NameOID.ORGANIZATION_NAME, ixp_legal),
    ]
    if len(country_raw) == 2 and country_raw.isalpha():
        name_attrs.append(x509.NameAttribute(NameOID.COUNTRY_NAME, country_raw))
    if "@" in noc_email and len(noc_email) <= 96:
        name_attrs.append(x509.NameAttribute(NameOID.EMAIL_ADDRESS, noc_email))

    subject = issuer = x509.Name(name_attrs)
    now_dt = _utc_now_dt()
    builder = (
        x509.CertificateBuilder()
        .subject_name(subject)
        .issuer_name(issuer)
        .public_key(private_key.public_key())
        .serial_number(x509.random_serial_number())
        .not_valid_before(now_dt - datetime.timedelta(minutes=5))
        .not_valid_after(now_dt + datetime.timedelta(days=3650))
        .add_extension(x509.BasicConstraints(ca=False, path_length=None), critical=True)
        .add_extension(
            x509.KeyUsage(
                digital_signature=True,
                content_commitment=True,
                key_encipherment=False,
                data_encipherment=False,
                key_agreement=False,
                key_cert_sign=False,
                crl_sign=False,
                encipher_only=False,
                decipher_only=False,
            ),
            critical=True,
        )
        .add_extension(x509.SubjectKeyIdentifier.from_public_key(private_key.public_key()), critical=False)
        .add_extension(x509.AuthorityKeyIdentifier.from_issuer_public_key(private_key.public_key()), critical=False)
    )
    cert = builder.sign(private_key=private_key, algorithm=hashes.SHA256())

    passphrase = secrets.token_urlsafe(24)
    p12_data = pkcs12.serialize_key_and_certificates(
        name=f"{ixp_short}-document-seal".encode("utf-8"),
        key=private_key,
        cert=cert,
        cas=None,
        encryption_algorithm=serialization.BestAvailableEncryption(passphrase.encode("utf-8")),
    )

    seal_path = _instance_seal_p12_path()
    _write_secure_file(seal_path, p12_data)

    enc_pass = _encrypt_passphrase(passphrase)
    s["digital_signature_instance_pass_enc"] = enc_pass
    conn = get_conn()
    try:
        set_setting(conn, "digital_signature_instance_pass_enc", enc_pass)
        conn.commit()
    finally:
        conn.close()

    return seal_path, passphrase


def get_or_create_instance_sealing_p12(s: dict[str, Any]) -> tuple[Path, str]:
    """Return Operator PKCS#12 if uploaded, else return or generate instance-local sealing PKCS#12."""
    op_path = _operator_p12_path()
    if op_path.is_file():
        op_pass = _decrypt_passphrase(str(s.get("digital_signature_p12_pass_enc") or ""))
        try:
            _load_p12_key_and_certs(op_path.read_bytes(), op_pass)
            return op_path, op_pass
        except Exception as exc:
            logger.warning("Operator P12 exists but could not be opened; falling back to instance seal: %s", exc)

    seal_path = _instance_seal_p12_path()
    if seal_path.is_file():
        inst_pass = _decrypt_passphrase(str(s.get("digital_signature_instance_pass_enc") or ""))
        try:
            _load_p12_key_and_certs(seal_path.read_bytes(), inst_pass)
            return seal_path, inst_pass
        except Exception:
            logger.warning("Instance sealing P12 unreadable or rotated vault key; regenerating.")

    return _generate_instance_seal_p12(s)


# ---------------------------------------------------------------------------
# Real ISO 32000-2 / ETSI PAdES Cryptographic Signing & Verification
# ---------------------------------------------------------------------------

def _build_in_memory_signer(p12_bytes: bytes, passphrase: str = ""):
    """Construct a pyHanko SimpleSigner strictly in RAM from PKCS#12 bytes (never touches disk)."""
    from asn1crypto import keys as asn1_keys
    from asn1crypto import x509 as asn1_x509
    from cryptography.hazmat.primitives import serialization
    from pyhanko.sign.signers import SimpleSigner
    from pyhanko_certvalidator.registry import SimpleCertificateStore

    key, cert, cas = _load_p12_key_and_certs(p12_bytes, passphrase)
    cert_der = cert.public_bytes(serialization.Encoding.DER)
    key_der = key.private_bytes(
        encoding=serialization.Encoding.DER,
        format=serialization.PrivateFormat.PKCS8,
        encryption_algorithm=serialization.NoEncryption(),
    )
    asn1_cert = asn1_x509.Certificate.load(cert_der)
    asn1_key = asn1_keys.PrivateKeyInfo.load(key_der)

    registry = SimpleCertificateStore()
    for ca_cert in cas:
        try:
            ca_der = ca_cert.public_bytes(serialization.Encoding.DER)
            registry.register(asn1_x509.Certificate.load(ca_der))
        except Exception:
            pass

    return SimpleSigner(signing_cert=asn1_cert, signing_key=asn1_key, cert_registry=registry)


def _unique_sig_field_name(pdf_bytes: bytes, preferred_name: str) -> str:
    """Avoid signature field name collisions when signing a PDF that already has signatures."""
    clean = re.sub(r"[^A-Za-z0-9_.-]+", "_", preferred_name or "OpenIX_Signature")[:60] or "OpenIX_Signature"
    try:
        from pyhanko.pdf_utils.reader import PdfFileReader

        reader = PdfFileReader(io.BytesIO(pdf_bytes), strict=False)
        existing = {str(sig.field_name or "") for sig in reader.embedded_signatures}
        if clean not in existing:
            return clean
        for idx in range(2, 100):
            cand = f"{clean}_{idx}"
            if cand not in existing:
                return cand
    except Exception:
        pass
    return f"{clean}_{secrets.token_hex(3)}"


def _sign_pdf_pades_sync(
    pdf_bytes: bytes,
    p12_path: Optional[Path] = None,
    p12_bytes: Optional[bytes] = None,
    passphrase: str = "",
    field_name: str = "OpenIX_Signature",
    reason: str = "",
    location: str = "",
    contact_info: str = "",
    tsa_url: str = "",
) -> bytes:
    from pyhanko.pdf_utils.incremental_writer import IncrementalPdfFileWriter
    from pyhanko.sign.fields import SigSeedSubFilter
    from pyhanko.sign.signers import PdfSignatureMetadata, PdfSigner, SimpleSigner

    if p12_bytes is not None:
        signer = _build_in_memory_signer(p12_bytes, passphrase)
    elif p12_path is not None:
        pwd_bytes = passphrase.encode("utf-8") if passphrase else None
        try:
            signer = SimpleSigner.load_pkcs12(pfx_file=str(p12_path), passphrase=pwd_bytes)
        except Exception:
            # Fallback to in-memory loader (handles empty b"" vs None passphrase differences cleanly)
            signer = _build_in_memory_signer(p12_path.read_bytes(), passphrase)
    else:
        raise ValueError("Either p12_path or p12_bytes must be supplied to sign_pdf_pades.")

    if signer is None:
        raise RuntimeError("Failed to initialize PKCS#12 cryptographic signer.")

    final_field_name = _unique_sig_field_name(pdf_bytes, field_name)
    meta = PdfSignatureMetadata(
        field_name=final_field_name,
        md_algorithm="sha256",
        subfilter=SigSeedSubFilter.PADES,
        reason=(reason or "OpenIX Interconnection Agreement Cryptographic Seal")[:250],
        location=(location or "Internet Exchange Portal")[:120],
        contact_info=(contact_info or "")[:120] or None,
        use_pades_lta=False,
    )

    clean_tsa = (tsa_url or "").strip()
    if clean_tsa and clean_tsa.lower().startswith(("http://", "https://")):
        try:
            from pyhanko.sign.timestamps import HTTPTimeStamper

            timestamper = HTTPTimeStamper(clean_tsa, timeout=6)
            writer = IncrementalPdfFileWriter(io.BytesIO(pdf_bytes), strict=False)
            pdf_signer = PdfSigner(signature_meta=meta, signer=signer, timestamper=timestamper)
            out = io.BytesIO()
            pdf_signer.sign_pdf(writer, output=out)
            return out.getvalue()
        except Exception as exc:
            logger.warning("RFC 3161 TSA (%s) unreachable or failed (%s); gracefully falling back to PAdES-B-B.", clean_tsa, exc)

    writer = IncrementalPdfFileWriter(io.BytesIO(pdf_bytes), strict=False)
    pdf_signer = PdfSigner(signature_meta=meta, signer=signer)
    out = io.BytesIO()
    pdf_signer.sign_pdf(writer, output=out)
    return out.getvalue()


def sign_pdf_pades(
    pdf_bytes: bytes,
    *,
    p12_path: Optional[Path] = None,
    p12_bytes: Optional[bytes] = None,
    passphrase: str = "",
    field_name: str = "OpenIX_Signature",
    reason: str = "",
    location: str = "",
    contact_info: str = "",
    tsa_url: str = "",
) -> bytes:
    """Apply a real ISO 32000-2 / ETSI EN 319 142-1 PAdES detached cryptographic signature."""
    return _run_sync_in_thread_if_loop(
        _sign_pdf_pades_sync,
        pdf_bytes,
        p12_path,
        p12_bytes,
        passphrase,
        field_name,
        reason,
        location,
        contact_info,
        tsa_url,
    )


def seal_pdf_with_operator_if_configured(
    pdf_bytes: bytes,
    s: dict[str, Any],
    *,
    reason: str = "Exchange Operator Document Seal",
    location: str = "",
) -> bytes:
    """Optionally apply Operator PAdES seal to preview/download PDFs if Operator .p12 is configured."""
    if not bool(s.get("digital_signature_seal_pdfs", True)):
        return pdf_bytes
    if not has_operator_p12():
        return pdf_bytes
    try:
        op_path = _operator_p12_path()
        op_pass = _decrypt_passphrase(str(s.get("digital_signature_p12_pass_enc") or ""))
        loc = location or ", ".join(x for x in [str(s.get("city") or "").strip(), str(s.get("country") or "").strip()] if x) or "IXP Operator"
        return sign_pdf_pades(
            pdf_bytes,
            p12_path=op_path,
            passphrase=op_pass,
            field_name="OpenIX_Operator_Seal",
            reason=reason,
            location=loc,
            contact_info=str(s.get("noc_email") or "").strip(),
            tsa_url=str(s.get("digital_signature_tsa_url") or "").strip(),
        )
    except Exception as exc:
        logger.warning("Operator PAdES sealing skipped due to error: %s", exc)
        return pdf_bytes


def _classify_assurance_level(
    intact: bool,
    recognized_tsp: Optional[dict[str, str]],
    signer_cn: str,
    issuer_cn: str,
    has_timestamp: bool,
) -> str:
    if not intact:
        return "INVALID / TAMPERED"
    suffix = "-T" if has_timestamp else "-B"
    if recognized_tsp:
        if recognized_tsp.get("framework") == "TR-5070":
            return f"NES / QES (TR 5070 BTK ESHS — {recognized_tsp['name']})"
        if recognized_tsp.get("framework") == "EU-eIDAS":
            return f"QES / AdES (EU eIDAS QTSP — {recognized_tsp['name']})"
        return f"AdES{suffix} ({recognized_tsp['name']})"
    if "Document Sealing CA" in (signer_cn or "") or (signer_cn and signer_cn == issuer_cn):
        return f"AdES{suffix} (Instance Document Seal)"
    return f"AdES{suffix} (X.509 PAdES)"


def _verify_pdf_signatures_sync(pdf_bytes: bytes) -> dict[str, Any]:
    from cryptography import x509
    from pyhanko.pdf_utils.reader import PdfFileReader
    from pyhanko.sign.validation import validate_pdf_signature
    from pyhanko.sign.validation.status import SignatureCoverageLevel
    from pyhanko_certvalidator import ValidationContext

    doc_sha256 = hashlib.sha256(pdf_bytes).hexdigest()
    signatures: list[dict[str, Any]] = []

    try:
        reader = PdfFileReader(io.BytesIO(pdf_bytes), strict=False)
        embedded_sigs = list(reader.embedded_signatures)
    except Exception as exc:
        return {
            "has_digital_signatures": False,
            "signature_count": 0,
            "all_intact": False,
            "document_sha256": doc_sha256,
            "signatures": [],
            "parse_warning": str(exc)[:200],
        }

    for idx, emb_sig in enumerate(embedded_sigs):
        field_name = str(getattr(emb_sig, "field_name", "") or f"Signature_{idx + 1}")
        subfilter = ""
        try:
            sf_obj = emb_sig.sig_object.get("/SubFilter")
            if sf_obj is not None:
                subfilter = str(sf_obj)
        except Exception:
            pass

        # Extract X.509 metadata from embedded signer cert
        cert_meta: dict[str, Any] = {
            "subject_cn": "",
            "subject_org": "",
            "subject_email": "",
            "subject_country": "",
            "issuer_cn": "",
            "issuer_org": "",
            "serial_hex": "",
            "fingerprint_sha256": "",
            "valid_from": "",
            "valid_until": "",
            "recognized_tsp": None,
        }
        try:
            signer_cert_asn1 = emb_sig.signer_cert
            if signer_cert_asn1 is not None:
                crypto_cert = x509.load_der_x509_certificate(signer_cert_asn1.dump())
                cert_meta = _extract_x509_metadata(crypto_cert)
        except Exception:
            pass

        intact = False
        covers_whole = False
        signing_time = ""
        has_timestamp = False
        validation_error = ""

        try:
            # Offline cryptographic validation (allow_fetching=False prevents hanging on air-gapped IXPs)
            vc = ValidationContext(allow_fetching=False)
            status = validate_pdf_signature(emb_sig, signer_validation_context=vc, skip_diff=True)
            # status.intact verifies ByteRange digest AND CMS cryptographic signature mathematically
            intact = bool(getattr(status, "intact", False)) and bool(getattr(status, "valid", False))
            cov = getattr(status, "coverage", None)
            covers_whole = cov in (SignatureCoverageLevel.ENTIRE_FILE, SignatureCoverageLevel.ENTIRE_REVISION)
            ts_val = getattr(status, "timestamp_validity", None)
            has_timestamp = bool(ts_val is not None and getattr(ts_val, "intact", False) and getattr(ts_val, "valid", False))
            rep_dt = getattr(status, "signer_reported_dt", None)
            if rep_dt is not None:
                if rep_dt.tzinfo is None:
                    rep_dt = rep_dt.replace(tzinfo=datetime.timezone.utc)
                signing_time = rep_dt.astimezone(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
        except Exception as exc:
            # Cryptographic tamper or malformed CMS signature lands here -> intact remains False
            intact = False
            validation_error = str(exc)[:200]

        if not signing_time:
            try:
                m_val = emb_sig.sig_object.get("/M")
                if m_val:
                    signing_time = str(m_val)
            except Exception:
                pass

        recognized_tsp = cert_meta.get("recognized_tsp")
        assurance_level = _classify_assurance_level(
            intact=intact,
            recognized_tsp=recognized_tsp,
            signer_cn=cert_meta.get("subject_cn", ""),
            issuer_cn=cert_meta.get("issuer_cn", ""),
            has_timestamp=has_timestamp,
        )

        entry: dict[str, Any] = {
            "field_name": field_name,
            "signer_cn": cert_meta.get("subject_cn", ""),
            "signer_org": cert_meta.get("subject_org", ""),
            "signer_email": cert_meta.get("subject_email", ""),
            "signer_country": cert_meta.get("subject_country", ""),
            "issuer_cn": cert_meta.get("issuer_cn", ""),
            "issuer_org": cert_meta.get("issuer_org", ""),
            "serial_hex": cert_meta.get("serial_hex", ""),
            "fingerprint_sha256": cert_meta.get("fingerprint_sha256", ""),
            "valid_from": cert_meta.get("valid_from", ""),
            "valid_until": cert_meta.get("valid_until", ""),
            "signing_time": signing_time,
            "subfilter": subfilter,
            "intact": intact,
            "covers_whole_document": covers_whole,
            "has_timestamp": has_timestamp,
            "recognized_tsp": recognized_tsp,
            "assurance_level": assurance_level,
        }
        if validation_error:
            entry["validation_error"] = validation_error
        signatures.append(entry)

    return {
        "has_digital_signatures": len(signatures) > 0,
        "signature_count": len(signatures),
        "all_intact": len(signatures) > 0 and all(sig["intact"] for sig in signatures),
        "document_sha256": doc_sha256,
        "signatures": signatures,
    }


def verify_pdf_signatures(pdf_bytes: bytes) -> dict[str, Any]:
    """Cryptographically inspect & verify every embedded PDF digital signature (ByteRange + CMS)."""
    return _run_sync_in_thread_if_loop(_verify_pdf_signatures_sync, pdf_bytes)


# ---------------------------------------------------------------------------
# Signature PNG Decoder & Annex B Certificate Builder
# ---------------------------------------------------------------------------

def _decode_signature_data_url(data_url: str) -> bytes:
    """Decode & validate a base64 PNG data URL from HTML5 canvas or upload."""
    raw_str = (data_url or "").strip()
    if not raw_str:
        raise HTTPException(400, "Signature image data is required.")
    if "," in raw_str and raw_str.lower().startswith("data:"):
        header, b64_part = raw_str.split(",", 1)
        if "image/png" not in header.lower():
            raise HTTPException(400, "Signature image must be a PNG data URL (image/png).")
    else:
        b64_part = raw_str
    try:
        content = base64.b64decode(b64_part, validate=True)
    except Exception:
        raise HTTPException(400, "Invalid base64 signature image payload.")
    if not content or len(content) > 2 * 1024 * 1024:
        raise HTTPException(400, "Signature image must be between 1 byte and 2 MB.")
    if not content.startswith(b"\x89PNG\r\n\x1a\n"):
        raise HTTPException(400, "Decoded signature data is not a valid PNG image.")
    try:
        from PIL import Image as PILImage

        with PILImage.open(io.BytesIO(content)) as im:
            im.verify()
    except ImportError:
        pass
    except Exception:
        raise HTTPException(400, "Corrupted PNG signature image.")
    return content


def _build_qr_drawing_local(payload: str, size_pt: float):
    """Build a crisp vector QR Code ReportLab Drawing."""
    try:
        import qrcode
        from reportlab.graphics.shapes import Drawing, Rect
        from reportlab.lib import colors

        qr = qrcode.QRCode(
            version=None,
            error_correction=qrcode.constants.ERROR_CORRECT_M,
            box_size=1,
            border=2,
        )
        qr.add_data(payload)
        qr.make(fit=True)
        matrix = qr.get_matrix()
        n = len(matrix)
        if n <= 0:
            return None
        cell = size_pt / float(n)
        d = Drawing(size_pt, size_pt)
        d.add(Rect(0, 0, size_pt, size_pt, fillColor=colors.white, strokeColor=colors.HexColor("#cbd5e1"), strokeWidth=0.5))
        dark = colors.HexColor("#0f172a")
        for r_idx, row in enumerate(matrix):
            y = size_pt - (r_idx + 1) * cell
            for c_idx, val in enumerate(row):
                if val:
                    d.add(Rect(c_idx * cell, y, cell, cell, fillColor=dark, strokeColor=None, strokeWidth=0))
        return d
    except Exception:
        return None


def build_annex_b_flowables(
    annex_b_info: dict[str, Any],
    *,
    font_reg: str,
    font_bold: str,
    font_ital: str,
    style_mode: str = "theme",
) -> list[Any]:
    """Render Annex B — Digital Signature & Integrity Certificate Page as ReportLab flowables."""
    from reportlab.lib import colors
    from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Image as RLImage
    from reportlab.platypus import PageBreak, Paragraph, Spacer, Table, TableStyle

    accent = colors.HexColor("#059669" if style_mode == "theme" else "#1e293b")
    dark = colors.HexColor("#0f172a")
    muted = colors.HexColor("#475569")
    border_col = colors.HexColor("#cbd5e1")
    bg_tint = colors.HexColor("#f8fafc")
    badge_bg = colors.HexColor("#ecfdf5")

    styles = getSampleStyleSheet()
    st_title = ParagraphStyle("AnxBTitle", parent=styles["Title"], fontName=font_bold, fontSize=15.5, leading=19.5, textColor=dark, alignment=0, spaceAfter=3)
    st_sub = ParagraphStyle("AnxBSub", parent=styles["Normal"], fontName=font_ital, fontSize=9.5, leading=13, textColor=muted, spaceAfter=10)
    st_h = ParagraphStyle("AnxBH", parent=styles["Heading2"], fontName=font_bold, fontSize=10.5, leading=14, textColor=accent if style_mode == "theme" else dark, spaceBefore=8, spaceAfter=4)
    st_body = ParagraphStyle("AnxBBody", parent=styles["Normal"], fontName=font_reg, fontSize=8.5, leading=12.5, textColor=dark, spaceAfter=5)
    st_ck = ParagraphStyle("AnxBCK", parent=styles["Normal"], fontName=font_bold, fontSize=8.3, leading=11.5, textColor=dark)
    st_cv = ParagraphStyle("AnxBCV", parent=styles["Normal"], fontName=font_reg, fontSize=8.3, leading=11.5, textColor=dark)
    st_typed = ParagraphStyle("AnxBTyped", parent=styles["Normal"], fontName=font_ital, fontSize=17, leading=21, textColor=dark, alignment=0)
    st_qr_cap = ParagraphStyle("AnxBQRCap", parent=styles["Normal"], fontName=font_reg, fontSize=7.2, leading=9.5, textColor=muted, alignment=1)

    fw_code = str(annex_b_info.get("legal_framework") or "EU-eIDAS")
    fw = LEGAL_FRAMEWORKS.get(fw_code, LEGAL_FRAMEWORKS["EU-eIDAS"])
    sig_uid = str(annex_b_info.get("signature_uid") or "")
    country_code = str(annex_b_info.get("country_code") or "").upper() or "N/A"
    signer_name = str(annex_b_info.get("signer_name") or "")
    signer_title = str(annex_b_info.get("signer_title") or "")
    signer_email = str(annex_b_info.get("signer_email") or "")
    signer_org = str(annex_b_info.get("signer_org") or "")
    asn = annex_b_info.get("asn") or ""
    executed_at = str(annex_b_info.get("executed_at") or _utc_now_iso())
    signer_ip = str(annex_b_info.get("signer_ip") or "Recorded")
    otp_verified = bool(annex_b_info.get("otp_verified"))
    signing_method = str(annex_b_info.get("signing_method") or "browser_pades")
    verification_url = str(annex_b_info.get("verification_url") or "")
    cert_info = annex_b_info.get("cert_info") or {}

    method_labels = {
        "browser_pades": "Portal Digital Signature + ISO 32000-2 PAdES Cryptographic Seal",
        "member_p12": "Participant X.509 PKCS#12 Cryptographic PAdES Signature",
        "external_pades": "External Qualified / PAdES Digital Signature",
    }

    story: list[Any] = [
        PageBreak(),
        Paragraph("ANNEX B. DIGITAL SIGNATURE &amp; INTEGRITY CERTIFICATE", st_title),
        Paragraph(
            _h.escape(f"{fw['name']} — {fw['technical_standard']}"),
            st_sub,
        ),
        Paragraph("B.1. Electronic Execution &amp; Audit Record", st_h),
    ]

    meta_rows = [
        [Paragraph("Execution UID", st_ck), Paragraph(f"<b>{_h.escape(sig_uid)}</b>", st_cv)],
        [Paragraph("Legal Framework", st_ck), Paragraph(_h.escape(f"{fw['code']} — {fw['name']}"), st_cv)],
        [Paragraph("Governing Statute", st_ck), Paragraph(_h.escape(fw["statute"]), st_cv)],
        [Paragraph("Country / Jurisdiction", st_ck), Paragraph(_h.escape(country_code), st_cv)],
        [Paragraph("Signing Method", st_ck), Paragraph(_h.escape(method_labels.get(signing_method, signing_method)), st_cv)],
        [Paragraph("Authorized Signer", st_ck), Paragraph(_h.escape(f"{signer_name} ({signer_title})" if signer_title else signer_name), st_cv)],
        [Paragraph("Organization / ASN", st_ck), Paragraph(_h.escape(f"{signer_org} — AS{asn}"), st_cv)],
        [Paragraph("Signer Email", st_ck), Paragraph(_h.escape(signer_email or "On File"), st_cv)],
        [Paragraph("Executed Timestamp (UTC)", st_ck), Paragraph(_h.escape(executed_at), st_cv)],
        [Paragraph("Signer Network IP", st_ck), Paragraph(_h.escape(signer_ip), st_cv)],
        [
            Paragraph("Email OTP Verification", st_ck),
            Paragraph(
                "<b>VERIFIED</b> (6-digit SHA-256 single-use OTP)" if otp_verified else "Not required by exchange policy",
                st_cv,
            ),
        ],
        [
            Paragraph("Cryptographic Integrity", st_ck),
            Paragraph(
                "Signed with ISO 32000-2 /ByteRange &amp; ETSI.CAdES.detached (SHA-256). "
                "Any post-signing modification invalidates the embedded cryptographic signature.",
                st_cv,
            ),
        ],
    ]

    if cert_info:
        subj = cert_info.get("subject_cn") or cert_info.get("subject_org") or ""
        iss = cert_info.get("issuer_cn") or cert_info.get("issuer_org") or ""
        ser = cert_info.get("serial_hex") or ""
        tsp = (cert_info.get("recognized_tsp") or {}).get("name") or ""
        cert_summary = f"Subject: {subj} | Issuer: {iss}" + (f" | Serial: {ser}" if ser else "") + (f" | TSP: {tsp}" if tsp else "")
        meta_rows.append([Paragraph("X.509 Signing Certificate", st_ck), Paragraph(_h.escape(cert_summary), st_cv)])

    t_meta = Table(meta_rows, colWidths=[56 * mm, 114 * mm])
    t_meta.setStyle(TableStyle([
        ("GRID", (0, 0), (-1, -1), 0.5, border_col),
        ("BOX", (0, 0), (-1, -1), 0.8, dark),
        ("BACKGROUND", (0, 0), (0, -1), bg_tint),
        ("BACKGROUND", (0, 0), (-1, 0), badge_bg),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("TOPPADDING", (0, 0), (-1, -1), 4.5),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4.5),
        ("LEFTPADDING", (0, 0), (-1, -1), 6),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(t_meta)
    story.append(Spacer(1, 6 * mm))

    story.append(Paragraph("B.2. Signer Visual Representation &amp; Verification QR", st_h))

    # Left card: visual signature (PNG bytes OR typed signature OR certificate seal statement)
    left_parts: list[Any] = [Paragraph("<b>Participant Electronic Signature</b>", st_ck), Spacer(1, 2 * mm)]
    sig_png_bytes: Optional[bytes] = annex_b_info.get("signature_png_bytes")
    typed_sig: str = str(annex_b_info.get("typed_signature") or "").strip()

    if sig_png_bytes:
        try:
            img = RLImage(io.BytesIO(sig_png_bytes), width=55 * mm, height=18 * mm, kind="proportional")
            img.hAlign = "LEFT"
            left_parts.append(img)
        except Exception:
            left_parts.append(Paragraph(_h.escape(signer_name), st_typed))
    elif typed_sig:
        left_parts.append(Paragraph(f"<i>{_h.escape(typed_sig)}</i>", st_typed))
    else:
        left_parts.append(
            Paragraph(
                f"<i>Digitally signed via X.509 PKCS#12 certificate by {_h.escape(signer_name or signer_org)}</i>",
                st_body,
            )
        )

    left_parts.append(Spacer(1, 2 * mm))
    left_parts.append(
        Paragraph(
            f"<b>Consent Statement:</b> {_h.escape(fw['consent_statement'])}",
            ParagraphStyle("AnxBConsent", parent=st_body, fontSize=7.8, leading=10.8, textColor=muted),
        )
    )

    # Right card: Verification QR Code
    qr_target = verification_url or f"OPENIX-DSIG|{sig_uid}|AS{asn}|{fw_code}|{executed_at}"
    qr_drawing = _build_qr_drawing_local(qr_target, size_pt=28 * mm)
    if qr_drawing is not None:
        right_cell: Any = Table(
            [
                [qr_drawing],
                [Paragraph(f"<b>Verify Authenticity</b><br/>{_h.escape(sig_uid)}", st_qr_cap)],
            ],
            colWidths=[44 * mm],
        )
        right_cell.setStyle(TableStyle([
            ("ALIGN", (0, 0), (-1, -1), "CENTER"),
            ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
            ("TOPPADDING", (0, 0), (-1, -1), 2),
            ("BOTTOMPADDING", (0, 0), (-1, -1), 2),
        ]))
    else:
        right_cell = Paragraph(f"<b>Verification UID</b><br/>{_h.escape(sig_uid)}", st_qr_cap)

    card_tbl = Table([[left_parts, right_cell]], colWidths=[122 * mm, 48 * mm])
    card_tbl.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (1, 0), (1, 0), "CENTER"),
        ("BOX", (0, 0), (-1, -1), 0.6, border_col),
        ("BACKGROUND", (0, 0), (-1, -1), bg_tint),
        ("TOPPADDING", (0, 0), (-1, -1), 7),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 7),
        ("LEFTPADDING", (0, 0), (-1, -1), 8),
        ("RIGHTPADDING", (0, 0), (-1, -1), 6),
    ]))
    story.append(card_tbl)

    if verification_url:
        story.append(Spacer(1, 3 * mm))
        story.append(
            Paragraph(
                f"<b>Public Verification Endpoint:</b> {_h.escape(verification_url)}",
                ParagraphStyle("AnxBUrl", parent=st_body, fontSize=7.8, textColor=muted),
            )
        )

    return story


# ---------------------------------------------------------------------------
# Pydantic Request Models
# ---------------------------------------------------------------------------

class SendSignatureOtpIn(BaseModel):
    asn: int = Field(..., ge=1)


class BrowserDigitalSignIn(BaseModel):
    asn: int = Field(..., ge=1)
    legal_framework: str = Field(default="")
    country_code: str = Field(default="")
    signer_name: str = Field(default="", max_length=160)
    signer_title: str = Field(default="", max_length=160)
    consent_accepted: bool = Field(...)
    signature_mode: str = Field(default="draw", pattern="^(draw|typed|uploaded_png)$")
    signature_data_url: str = Field(default="")
    typed_signature: str = Field(default="", max_length=160)
    otp_code: str = Field(default="", max_length=16)


class DigitalSignatureConfigIn(BaseModel):
    digital_signature_enabled: Optional[bool] = None
    digital_signature_default_framework: Optional[str] = None
    digital_signature_require_otp: Optional[bool] = None
    digital_signature_seal_pdfs: Optional[bool] = None
    digital_signature_tsa_url: Optional[str] = None


# ---------------------------------------------------------------------------
# Internal Helpers for Route Handlers
# ---------------------------------------------------------------------------

def _assert_asn_access(user: dict[str, Any], urow: dict[str, Any], asn: int) -> None:
    if (user.get("role") or "").lower() in ("admin", "superadmin"):
        return
    try:
        verified_asns = [int(a) for a in json.loads(urow.get("peeringdb_asns") or "[]") if int(a) > 0]
    except Exception:
        verified_asns = []
    if verified_asns and int(asn) not in verified_asns:
        raise HTTPException(403, f"AS{asn} is not verified on your account.")


def _resolve_framework_and_country(s: dict[str, Any], legal_framework: str, country_code: str) -> tuple[str, str]:
    cc = (country_code or "").strip().upper()[:4]
    fw = (legal_framework or "").strip()
    if not fw:
        if cc and cc in COUNTRY_FRAMEWORK_MAP:
            fw = COUNTRY_FRAMEWORK_MAP[cc]
        else:
            fw = str(s.get("digital_signature_default_framework") or "EU-eIDAS")
    if fw not in LEGAL_FRAMEWORKS:
        raise HTTPException(400, f"Unsupported legal framework '{fw}'. Allowed: {', '.join(LEGAL_FRAMEWORKS.keys())}.")
    return fw, cc


def _make_signature_uid() -> str:
    return f"OIX-DSIG-{_utc_now_dt().strftime('%Y%m%d')}-{secrets.token_hex(6).upper()}"


def _mask_email(email: str) -> str:
    if "@" not in email:
        return email
    local, dom = email.split("@", 1)
    if len(local) <= 2:
        return f"{local[:1]}***@{dom}"
    return f"{local[:2]}***@{dom}"


def _verify_and_consume_otp(conn, uid: int, asn: int, otp_code: str) -> bool:
    code_clean = re.sub(r"\s+", "", otp_code or "")
    if not code_clean or not code_clean.isdigit() or len(code_clean) != 6:
        raise HTTPException(400, "OTP verification code must be a 6-digit number.")
    now_iso = _utc_now_iso()
    row = conn.execute(
        """SELECT * FROM digital_signature_otps
           WHERE user_id=? AND asn=? AND used=0
           ORDER BY id DESC LIMIT 1""",
        (uid, asn),
    ).fetchone()
    if not row:
        raise HTTPException(400, "No active OTP code found for this ASN. Please request a new verification code.")
    if str(row["expires_at"]) < now_iso:
        conn.execute("UPDATE digital_signature_otps SET used=1 WHERE id=?", (row["id"],))
        conn.commit()
        raise HTTPException(400, "OTP verification code has expired. Please request a new code.")
    attempts = int(row["attempts"] or 0)
    max_attempts = int(row["max_attempts"] or 5)
    if attempts >= max_attempts:
        conn.execute("UPDATE digital_signature_otps SET used=1 WHERE id=?", (row["id"],))
        conn.commit()
        raise HTTPException(400, "Maximum OTP verification attempts exceeded. Please request a new code.")

    expected_hash = hashlib.sha256(f"{row['salt']}:{code_clean}".encode("utf-8")).hexdigest()
    if not hmac.compare_digest(expected_hash, str(row["code_hash"])):
        conn.execute("UPDATE digital_signature_otps SET attempts=attempts+1 WHERE id=?", (row["id"],))
        conn.commit()
        remaining = max(0, max_attempts - (attempts + 1))
        raise HTTPException(400, f"Invalid OTP verification code ({remaining} attempts remaining).")

    conn.execute("UPDATE digital_signature_otps SET used=1, attempts=attempts+1 WHERE id=?", (row["id"],))
    return True


def _insert_signature_record(
    conn,
    *,
    signature_uid: str,
    submission_id: Optional[int],
    user_id: int,
    asn: int,
    legal_framework: str,
    country_code: str,
    signing_method: str,
    signer_name: str,
    signer_title: str,
    signer_email: str,
    signer_org: str,
    signer_ip: str,
    signer_user_agent: str,
    consent_accepted: bool,
    otp_verified: bool,
    document_sha256: str,
    pades_signed: bool,
    verification: dict[str, Any],
    executed_at: str,
) -> None:
    sigs = verification.get("signatures") or []
    primary_sig = sigs[-1] if sigs else {}
    cert_subj = primary_sig.get("signer_cn") or primary_sig.get("signer_org") or ""
    cert_iss = primary_sig.get("issuer_cn") or primary_sig.get("issuer_org") or ""
    cert_serial = primary_sig.get("serial_hex") or ""
    cert_fp = primary_sig.get("fingerprint_sha256") or ""
    tsp_obj = primary_sig.get("recognized_tsp") or {}
    recognized_tsp = tsp_obj.get("name") or ""
    assurance_level = primary_sig.get("assurance_level") or ""

    conn.execute(
        """INSERT INTO digital_signature_records (
               signature_uid, submission_id, user_id, asn, legal_framework, country_code,
               signing_method, signer_name, signer_title, signer_email, signer_org,
               signer_ip, signer_user_agent, consent_accepted, otp_verified,
               document_sha256, pades_signed, cert_subject, cert_issuer, cert_serial,
               cert_fingerprint_sha256, recognized_tsp, assurance_level, verification_json, executed_at
           ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)""",
        (
            signature_uid,
            submission_id,
            int(user_id),
            int(asn),
            legal_framework,
            country_code,
            signing_method,
            signer_name[:160],
            signer_title[:160],
            signer_email[:160],
            signer_org[:200],
            signer_ip[:64],
            signer_user_agent[:240],
            1 if consent_accepted else 0,
            1 if otp_verified else 0,
            document_sha256,
            1 if pades_signed else 0,
            cert_subj[:200],
            cert_iss[:200],
            cert_serial[:120],
            cert_fp[:128],
            recognized_tsp[:120],
            assurance_level[:160],
            json.dumps(verification, ensure_ascii=False),
            executed_at,
        ),
    )


def _safe_inspect_local_p12(path: Path, enc_pass: str) -> Optional[dict[str, Any]]:
    if not path.is_file():
        return None
    try:
        passphrase = _decrypt_passphrase(enc_pass)
        return inspect_pkcs12(path.read_bytes(), passphrase)
    except Exception as exc:
        return {"error": f"Certificate could not be parsed: {str(exc)[:120]}"}


# ---------------------------------------------------------------------------
# FastAPI Router Attachment
# ---------------------------------------------------------------------------

def attach_digital_signature_routes(
    r: APIRouter,
    contracts_dir: Path,
    require_user,
    require_admin,
    _build_contract_vars,
    _generate_agreement_pdf,
) -> None:
    """Attach all EU eIDAS / Türkiye 5070 PAdES Digital Signature routes onto contracts router."""
    ensure_digital_signature_schema()

    @r.get("/contracts/digital-signature/frameworks")
    def get_digital_signature_frameworks():
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            return {
                "enabled": bool(s.get("digital_signature_enabled", True)),
                "default_framework": str(s.get("digital_signature_default_framework") or "EU-eIDAS"),
                "require_otp": bool(s.get("digital_signature_require_otp", False)),
                "seal_pdfs": bool(s.get("digital_signature_seal_pdfs", True)),
                "has_tsa": bool(str(s.get("digital_signature_tsa_url") or "").strip()),
                "has_operator_p12": has_operator_p12(),
                "pyhanko_available": _is_pyhanko_available(),
                "frameworks": LEGAL_FRAMEWORKS,
                "countries": SUPPORTED_COUNTRIES,
                "country_framework_map": COUNTRY_FRAMEWORK_MAP,
                "recognized_tsps": [
                    {
                        "id": t["id"],
                        "name": t["name"],
                        "country": t["country"],
                        "framework": t["framework"],
                        "accreditation": t["accreditation"],
                    }
                    for t in RECOGNIZED_TSPS
                ],
            }
        finally:
            conn.close()

    @r.get("/contracts/verify/{signature_uid}")
    def public_verify_signature_uid(signature_uid: str):
        uid_clean = (signature_uid or "").strip()
        if not uid_clean or len(uid_clean) > 80:
            raise HTTPException(400, "Invalid signature UID.")
        conn = get_conn()
        try:
            row = conn.execute(
                "SELECT * FROM digital_signature_records WHERE signature_uid=? LIMIT 1",
                (uid_clean,),
            ).fetchone()
            if not row:
                raise HTTPException(404, "Digital signature record not found.")
            rec = dict(row)

            sub_status = ""
            file_integrity_verified: Optional[bool] = None
            if rec.get("submission_id"):
                srow = conn.execute(
                    "SELECT status, signed_pdf_filename FROM contract_submissions WHERE id=? LIMIT 1",
                    (int(rec["submission_id"]),),
                ).fetchone()
                if srow:
                    sub_status = str(srow["status"] or "")
                    fpath = contracts_dir / str(srow["signed_pdf_filename"] or "")
                    if fpath.is_file() and rec.get("document_sha256"):
                        actual_sha = hashlib.sha256(fpath.read_bytes()).hexdigest()
                        file_integrity_verified = hmac.compare_digest(actual_sha, str(rec["document_sha256"]))

            valid = bool(rec.get("document_sha256")) and (file_integrity_verified is not False)
            # Public read-only record: NEVER expose private email, IP address, or User-Agent
            return {
                "valid": valid,
                "signature_uid": rec["signature_uid"],
                "asn": int(rec["asn"]),
                "legal_framework": rec["legal_framework"],
                "country_code": rec["country_code"],
                "signing_method": rec["signing_method"],
                "signer_org": rec["signer_org"],
                "signer_name": rec["signer_name"],
                "signer_title": rec["signer_title"],
                "document_sha256": rec["document_sha256"],
                "pades_signed": bool(rec["pades_signed"]),
                "cert_subject": rec["cert_subject"],
                "cert_issuer": rec["cert_issuer"],
                "cert_serial": rec["cert_serial"],
                "recognized_tsp": rec["recognized_tsp"],
                "assurance_level": rec["assurance_level"],
                "otp_verified": bool(rec["otp_verified"]),
                "executed_at": rec["executed_at"],
                "submission_status": sub_status,
                "file_integrity_verified": file_integrity_verified,
            }
        finally:
            conn.close()

    @r.post("/contracts/verify-pdf")
    async def verify_uploaded_pdf_signatures(
        file: UploadFile = File(...),
        user=Depends(require_user),
    ):
        content = await file.read()
        if not content or len(content) > 20 * 1024 * 1024:
            raise HTTPException(400, "PDF file must be between 1 byte and 20 MB.")
        if not content.startswith(b"%PDF-"):
            raise HTTPException(400, "Uploaded file must be a valid PDF document.")

        report = verify_pdf_signatures(content)

        # Optionally correlate SHA-256 against recorded execution records
        conn = get_conn()
        try:
            row = conn.execute(
                """SELECT signature_uid, asn, legal_framework, country_code, signing_method,
                          signer_org, pades_signed, otp_verified, executed_at
                   FROM digital_signature_records
                   WHERE document_sha256=? ORDER BY id DESC LIMIT 1""",
                (report["document_sha256"],),
            ).fetchone()
            if row:
                report["matched_record"] = dict(row)
            else:
                report["matched_record"] = None
        finally:
            conn.close()

        return report

    @r.post("/contracts/digital-sign/send-otp")
    def send_digital_signature_otp(
        body: SendSignatureOtpIn,
        request: Request,
        user=Depends(require_user),
    ):
        uid = int(user["sub"])
        asn = int(body.asn)
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if not bool(s.get("digital_signature_enabled", True)):
                raise HTTPException(403, "Digital signature execution is currently disabled by the Exchange administrator.")
            urow_raw = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not urow_raw:
                raise HTTPException(404, "User account not found.")
            urow = dict(urow_raw)
            _assert_asn_access(user, urow, asn)

            email = (urow.get("email") or "").strip()
            if "@" not in email:
                raise HTTPException(400, "No valid email address is registered on your account.")

            otp_code = f"{secrets.randbelow(1000000):06d}"
            salt = secrets.token_hex(16)
            code_hash = hashlib.sha256(f"{salt}:{otp_code}".encode("utf-8")).hexdigest()
            expires_at = (_utc_now_dt() + datetime.timedelta(minutes=10)).strftime("%Y-%m-%dT%H:%M:%SZ")

            # Invalidate previous unused OTPs for this user + ASN
            conn.execute(
                "UPDATE digital_signature_otps SET used=1 WHERE user_id=? AND asn=? AND used=0",
                (uid, asn),
            )
            conn.execute(
                """INSERT INTO digital_signature_otps
                   (user_id, asn, email, salt, code_hash, attempts, max_attempts, used, expires_at, created_at)
                   VALUES (?, ?, ?, ?, ?, 0, 5, 0, ?, ?)""",
                (uid, asn, email, salt, code_hash, expires_at, _utc_now_iso()),
            )
            record_audit(
                conn,
                email,
                user.get("role", "member"),
                "contract.dsig.otp_sent",
                "contract",
                f"AS{asn}",
                f"Issued 6-digit eIDAS/5070 signing OTP for AS{asn}",
                _client_ip(request),
            )
            conn.commit()

            ixp_short = str(s.get("ixp_shortname") or "OpenIX").strip()
            subject = f"[{ixp_short}] Electronic Signature Verification Code (AS{asn})"
            body_text = (
                f"Hello {urow.get('full_name') or email},\n\n"
                f"Use the 6-digit verification code below to authorize your cryptographic digital signature "
                f"on the {ixp_short} Interconnection Agreement for AS{asn} (valid for 10 minutes):\n\n"
                f"Verification Code: {otp_code}\n\n"
                f"If you did not initiate this electronic signature request, do not share this code and notify NOC immediately."
            )

            provider = str(s.get("mail_provider") or "none").strip().lower()
            if provider == "none" or not provider:
                raise HTTPException(400, "No outbound Mail/SMTP provider is configured in Site Settings yet.")

            try:
                send_mail_with_settings(
                    s,
                    email,
                    subject,
                    body_text,
                    include_unsubscribe=False,
                    category="twofa",
                )
            except Exception as exc:
                raise HTTPException(502, f"Failed to dispatch OTP email: {str(exc)[:180]}")

            return {
                "ok": True,
                "email_masked": _mask_email(email),
                "expires_in_seconds": 600,
                "message": "6-digit signing verification code sent to your email.",
            }
        finally:
            conn.close()

    @r.post("/contracts/digital-sign")
    def execute_browser_digital_signature(
        body: BrowserDigitalSignIn,
        request: Request,
        user=Depends(require_user),
    ):
        if not body.consent_accepted:
            raise HTTPException(400, "Explicit electronic signature consent must be accepted prior to execution.")

        uid = int(user["sub"])
        asn = int(body.asn)
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if not bool(s.get("digital_signature_enabled", True)):
                raise HTTPException(403, "Digital signature execution is currently disabled by the Exchange administrator.")

            urow_raw = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not urow_raw:
                raise HTTPException(404, "User account not found.")
            urow = dict(urow_raw)
            _assert_asn_access(user, urow, asn)

            fw, cc = _resolve_framework_and_country(s, body.legal_framework, body.country_code)

            # OTP verification (enforced if required by exchange policy; verified whenever provided)
            require_otp = bool(s.get("digital_signature_require_otp", False))
            otp_verified = False
            if require_otp and not (body.otp_code or "").strip():
                raise HTTPException(400, "Email OTP verification code is required by exchange policy before signing.")
            if (body.otp_code or "").strip():
                otp_verified = _verify_and_consume_otp(conn, uid, asn, body.otp_code)

            # Resolve visual signature artifact based on mode
            sig_png_bytes: Optional[bytes] = None
            typed_sig = ""
            if body.signature_mode == "draw":
                sig_png_bytes = _decode_signature_data_url(body.signature_data_url)
            elif body.signature_mode == "typed":
                typed_sig = (body.typed_signature or body.signer_name or urow.get("legal_signatory_name") or urow.get("full_name") or "").strip()
                if not typed_sig:
                    raise HTTPException(400, "Typed signature text is required.")
            elif body.signature_mode == "uploaded_png":
                if (body.signature_data_url or "").strip():
                    sig_png_bytes = _decode_signature_data_url(body.signature_data_url)
                else:
                    mem_sig_path = DATA_DIR / "contracts" / "member_signatures" / f"u{uid}.png"
                    if not mem_sig_path.is_file():
                        raise HTTPException(400, "No participant PNG signature uploaded on your account.")
                    sig_png_bytes = mem_sig_path.read_bytes()

            mrow_raw = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (asn,)).fetchone()
            mrow = dict(mrow_raw) if mrow_raw else None
            variables = _build_contract_vars(s, urow, mrow, asn)

            signer_name = (body.signer_name or variables.get("member_signatory_name") or urow.get("full_name") or "").strip()
            signer_title = (body.signer_title or variables.get("member_signatory_title") or "Authorized Signatory").strip()
            if not signer_name:
                raise HTTPException(400, "Authorized signatory full name is required.")
            variables["member_signatory_name"] = signer_name
            variables["member_signatory_title"] = signer_title

            signer_org = variables.get("member_legal_name") or urow.get("company_name") or f"AS{asn}"
            signer_email = (urow.get("email") or "").strip()
            signer_ip = _client_ip(request)
            user_agent = (request.headers.get("user-agent") or "")[:240]
            executed_at = _utc_now_iso()
            sig_uid = _make_signature_uid()

            portal_base = str(s.get("website") or "").strip().rstrip("/")
            if not portal_base and request is not None:
                portal_base = str(request.base_url).rstrip("/")
            verification_url = f"{portal_base}/api/v1/contracts/verify/{sig_uid}" if portal_base else f"/api/v1/contracts/verify/{sig_uid}"

            annex_b_info = {
                "signature_uid": sig_uid,
                "legal_framework": fw,
                "country_code": cc,
                "signing_method": "browser_pades",
                "signer_name": signer_name,
                "signer_title": signer_title,
                "signer_email": signer_email,
                "signer_org": signer_org,
                "asn": asn,
                "executed_at": executed_at,
                "signer_ip": signer_ip,
                "otp_verified": otp_verified,
                "signature_mode": body.signature_mode,
                "signature_png_bytes": sig_png_bytes,
                "typed_signature": typed_sig,
                "verification_url": verification_url,
            }

            from contracts_engine import DEFAULT_AGREEMENT_BODY

            unsigned_pdf = _generate_agreement_pdf(
                s,
                variables,
                s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                s.get("contract_subtitle") or "Operating and Participation Rules",
                s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                s.get("contract_pdf_style") or "theme",
                member_logo_url=urow.get("company_logo_url") or "",
                member_signature_path=None,
                annex_b_info=annex_b_info,
            )

            # Cryptographically seal the entire PDF using Operator P12 (or instance-local RSA-2048 Document Seal)
            seal_p12_path, seal_p12_pass = get_or_create_instance_sealing_p12(s)
            tsa_url = str(s.get("digital_signature_tsa_url") or "").strip()
            signed_pdf = sign_pdf_pades(
                unsigned_pdf,
                p12_path=seal_p12_path,
                passphrase=seal_p12_pass,
                field_name=f"OpenIX_PAdES_{sig_uid.replace('-', '_')}",
                reason=f"Interconnection Agreement ({fw}) executed by {signer_name} for AS{asn} [{sig_uid}]",
                location=cc or str(s.get("country") or s.get("city") or "IXP Portal"),
                contact_info=signer_email or str(s.get("noc_email") or ""),
                tsa_url=tsa_url,
            )

            verification = verify_pdf_signatures(signed_pdf)
            doc_sha256 = verification["document_sha256"]
            pades_ok = bool(verification.get("has_digital_signatures") and verification.get("all_intact"))

            ts = int(_utc_now_dt().timestamp())
            fname = f"dsig-u{uid}-as{asn}-{ts}.pdf"
            (contracts_dir / fname).write_bytes(signed_pdf)

            sig_meta = {
                "signature_uid": sig_uid,
                "legal_framework": fw,
                "country_code": cc,
                "signing_method": "browser_pades",
                "signature_mode": body.signature_mode,
                "signer_name": signer_name,
                "signer_title": signer_title,
                "otp_verified": otp_verified,
                "pades_signed": pades_ok,
                "verification_url": verification_url,
                "verification": verification,
            }

            cur = conn.execute(
                """INSERT INTO contract_submissions (
                       user_id, asn, status, signed_pdf_filename,
                       member_snapshot_json, ixp_snapshot_json,
                       signing_method, legal_framework, signature_uid, document_sha256, digital_sig_meta_json
                   ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    uid,
                    asn,
                    fname,
                    json.dumps({
                        "email": signer_email,
                        "company_name": signer_org,
                        "legal_tax_id": urow.get("legal_tax_id"),
                        "signer_name": signer_name,
                        "signer_title": signer_title,
                        "method": "browser_pades",
                    }, ensure_ascii=False),
                    json.dumps({
                        "ixp_legal_name": s.get("ixp_legal_name"),
                        "ixp_shortname": s.get("ixp_shortname"),
                    }, ensure_ascii=False),
                    "browser_pades",
                    fw,
                    sig_uid,
                    doc_sha256,
                    json.dumps(sig_meta, ensure_ascii=False),
                ),
            )
            sub_id = int(cur.lastrowid)

            _insert_signature_record(
                conn,
                signature_uid=sig_uid,
                submission_id=sub_id,
                user_id=uid,
                asn=asn,
                legal_framework=fw,
                country_code=cc,
                signing_method="browser_pades",
                signer_name=signer_name,
                signer_title=signer_title,
                signer_email=signer_email,
                signer_org=signer_org,
                signer_ip=signer_ip,
                signer_user_agent=user_agent,
                consent_accepted=True,
                otp_verified=otp_verified,
                document_sha256=doc_sha256,
                pades_signed=pades_ok,
                verification=verification,
                executed_at=executed_at,
            )

            record_audit(
                conn,
                signer_email or user.get("email", ""),
                user.get("role", "member"),
                "contract.dsig.browser_pades",
                "contract",
                str(sub_id),
                f"Executed PAdES digital signature ({fw}/{cc or 'N/A'}) for AS{asn} [{sig_uid}] SHA256={doc_sha256[:16]}...",
                signer_ip,
            )
            conn.commit()

            try:
                emit_notification(
                    conn,
                    "contract",
                    "info",
                    f"Digitally Signed Agreement Received (AS{asn} · {fw})",
                    (
                        f"1. Cryptographic Digital Signature Execution:\n"
                        f"- Submission ID: #{sub_id}\n"
                        f"- Execution UID: {sig_uid}\n"
                        f"- ASN: AS{asn}\n"
                        f"- Participant: {signer_org}\n"
                        f"- Signer: {signer_name} ({signer_title})\n"
                        f"- Legal Framework: {LEGAL_FRAMEWORKS[fw]['name']}\n"
                        f"- PAdES Seal Verified: {'Yes (Intact)' if pades_ok else 'Pending'}\n"
                        f"- SHA-256: {doc_sha256}\n"
                        f"- Verification URL: {verification_url}\n\n"
                        f"Our NOC / Legal team has received your PAdES-signed agreement for review."
                    ),
                    {"submission_id": sub_id, "asn": asn, "signature_uid": sig_uid, "target_url": "/contracts"},
                    extra_recipients=[signer_email] if "@" in signer_email else None,
                )
            except Exception:
                pass

            return {
                "ok": True,
                "submission_id": sub_id,
                "status": "pending",
                "signature_uid": sig_uid,
                "document_sha256": doc_sha256,
                "pades_signed": pades_ok,
                "legal_framework": fw,
                "country_code": cc,
                "otp_verified": otp_verified,
                "verification_url": verification_url,
                "filename": fname,
                "verification": verification,
            }
        finally:
            conn.close()

    @r.post("/contracts/sign-with-p12")
    async def execute_member_p12_signature(
        request: Request,
        asn: int = Form(..., ge=1),
        legal_framework: str = Form(default=""),
        country_code: str = Form(default=""),
        passphrase: str = Form(default=""),
        signer_name: str = Form(default=""),
        signer_title: str = Form(default=""),
        consent_accepted: bool = Form(default=True),
        file: UploadFile = File(...),
        user=Depends(require_user),
    ):
        """Sign Interconnection Agreement strictly in RAM using the member's own X.509 PKCS#12 (.p12/.pfx)."""
        if not consent_accepted:
            raise HTTPException(400, "Explicit electronic signature consent is required.")

        p12_bytes = await file.read()
        if not p12_bytes or len(p12_bytes) > 2 * 1024 * 1024:
            raise HTTPException(400, "PKCS#12 (.p12 / .pfx) file must be between 1 byte and 2 MB.")

        # Parse & validate certificate strictly in memory (NEVER written to disk)
        cert_info = inspect_pkcs12(p12_bytes, passphrase)
        if cert_info.get("is_expired"):
            raise HTTPException(
                400,
                f"The provided X.509 signing certificate is expired or not yet valid "
                f"(valid {cert_info.get('valid_from')} to {cert_info.get('valid_until')}).",
            )

        uid = int(user["sub"])
        asn_int = int(asn)
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            if not bool(s.get("digital_signature_enabled", True)):
                raise HTTPException(403, "Digital signature execution is currently disabled by the Exchange administrator.")

            urow_raw = conn.execute("SELECT * FROM users WHERE id=?", (uid,)).fetchone()
            if not urow_raw:
                raise HTTPException(404, "User account not found.")
            urow = dict(urow_raw)
            _assert_asn_access(user, urow, asn_int)

            # Auto-infer framework from recognized TSP if caller left legal_framework empty
            inferred_fw = legal_framework
            if not inferred_fw and cert_info.get("recognized_tsp"):
                inferred_fw = cert_info["recognized_tsp"].get("framework") or ""
            inferred_cc = country_code or cert_info.get("subject_country") or ""
            fw, cc = _resolve_framework_and_country(s, inferred_fw, inferred_cc)

            mrow_raw = conn.execute("SELECT * FROM members WHERE asn=? LIMIT 1", (asn_int,)).fetchone()
            mrow = dict(mrow_raw) if mrow_raw else None
            variables = _build_contract_vars(s, urow, mrow, asn_int)

            eff_signer_name = (
                signer_name.strip()
                or cert_info.get("subject_cn")
                or variables.get("member_signatory_name")
                or urow.get("full_name")
                or ""
            ).strip()
            eff_signer_title = (
                signer_title.strip()
                or variables.get("member_signatory_title")
                or "Authorized Signatory"
            ).strip()
            variables["member_signatory_name"] = eff_signer_name
            variables["member_signatory_title"] = eff_signer_title

            signer_org = cert_info.get("subject_org") or variables.get("member_legal_name") or f"AS{asn_int}"
            signer_email = (urow.get("email") or cert_info.get("subject_email") or "").strip()
            signer_ip = _client_ip(request)
            user_agent = (request.headers.get("user-agent") or "")[:240]
            executed_at = _utc_now_iso()
            sig_uid = _make_signature_uid()

            portal_base = str(s.get("website") or "").strip().rstrip("/")
            if not portal_base and request is not None:
                portal_base = str(request.base_url).rstrip("/")
            verification_url = f"{portal_base}/api/v1/contracts/verify/{sig_uid}" if portal_base else f"/api/v1/contracts/verify/{sig_uid}"

            annex_b_info = {
                "signature_uid": sig_uid,
                "legal_framework": fw,
                "country_code": cc,
                "signing_method": "member_p12",
                "signer_name": eff_signer_name,
                "signer_title": eff_signer_title,
                "signer_email": signer_email,
                "signer_org": signer_org,
                "asn": asn_int,
                "executed_at": executed_at,
                "signer_ip": signer_ip,
                "otp_verified": False,
                "signature_mode": "p12",
                "cert_info": cert_info,
                "verification_url": verification_url,
            }

            from contracts_engine import DEFAULT_AGREEMENT_BODY

            unsigned_pdf = _generate_agreement_pdf(
                s,
                variables,
                s.get("contract_title") or "INTERCONNECTION AGREEMENT",
                s.get("contract_subtitle") or "Operating and Participation Rules",
                s.get("contract_body") or DEFAULT_AGREEMENT_BODY,
                s.get("contract_pdf_style") or "theme",
                member_logo_url=urow.get("company_logo_url") or "",
                member_signature_path=None,
                annex_b_info=annex_b_info,
            )

            tsa_url = str(s.get("digital_signature_tsa_url") or "").strip()
            try:
                signed_pdf = sign_pdf_pades(
                    unsigned_pdf,
                    p12_bytes=p12_bytes,
                    passphrase=passphrase,
                    field_name=f"Member_P12_{sig_uid.replace('-', '_')}",
                    reason=f"Interconnection Agreement ({fw}) signed with X.509 Certificate [{sig_uid}]",
                    location=cc or cert_info.get("subject_country") or "IXP Portal",
                    contact_info=signer_email,
                    tsa_url=tsa_url,
                )
            finally:
                # Immediately discard secret references from memory
                p12_bytes = b""
                passphrase = ""

            verification = verify_pdf_signatures(signed_pdf)
            if not (verification.get("has_digital_signatures") and verification.get("all_intact")):
                raise HTTPException(500, "Cryptographic verification of the signed PDF failed.")

            doc_sha256 = verification["document_sha256"]
            ts = int(_utc_now_dt().timestamp())
            fname = f"p12-u{uid}-as{asn_int}-{ts}.pdf"
            (contracts_dir / fname).write_bytes(signed_pdf)

            sig_meta = {
                "signature_uid": sig_uid,
                "legal_framework": fw,
                "country_code": cc,
                "signing_method": "member_p12",
                "pades_signed": True,
                "verification_url": verification_url,
                "cert_info": cert_info,
                "verification": verification,
            }

            cur = conn.execute(
                """INSERT INTO contract_submissions (
                       user_id, asn, status, signed_pdf_filename,
                       member_snapshot_json, ixp_snapshot_json,
                       signing_method, legal_framework, signature_uid, document_sha256, digital_sig_meta_json
                   ) VALUES (?, ?, 'pending', ?, ?, ?, ?, ?, ?, ?, ?)""",
                (
                    uid,
                    asn_int,
                    fname,
                    json.dumps({
                        "email": signer_email,
                        "company_name": signer_org,
                        "legal_tax_id": urow.get("legal_tax_id"),
                        "signer_name": eff_signer_name,
                        "cert_subject_cn": cert_info.get("subject_cn"),
                        "cert_issuer_cn": cert_info.get("issuer_cn"),
                        "method": "member_p12",
                    }, ensure_ascii=False),
                    json.dumps({
                        "ixp_legal_name": s.get("ixp_legal_name"),
                        "ixp_shortname": s.get("ixp_shortname"),
                    }, ensure_ascii=False),
                    "member_p12",
                    fw,
                    sig_uid,
                    doc_sha256,
                    json.dumps(sig_meta, ensure_ascii=False),
                ),
            )
            sub_id = int(cur.lastrowid)

            _insert_signature_record(
                conn,
                signature_uid=sig_uid,
                submission_id=sub_id,
                user_id=uid,
                asn=asn_int,
                legal_framework=fw,
                country_code=cc,
                signing_method="member_p12",
                signer_name=eff_signer_name,
                signer_title=eff_signer_title,
                signer_email=signer_email,
                signer_org=signer_org,
                signer_ip=signer_ip,
                signer_user_agent=user_agent,
                consent_accepted=True,
                otp_verified=False,
                document_sha256=doc_sha256,
                pades_signed=True,
                verification=verification,
                executed_at=executed_at,
            )

            record_audit(
                conn,
                signer_email or user.get("email", ""),
                user.get("role", "member"),
                "contract.dsig.member_p12",
                "contract",
                str(sub_id),
                f"Signed agreement with member X.509 PKCS#12 (CN={cert_info.get('subject_cn')}, Issuer={cert_info.get('issuer_cn')}) for AS{asn_int} [{sig_uid}]",
                signer_ip,
            )
            conn.commit()

            try:
                tsp_name = (cert_info.get("recognized_tsp") or {}).get("name") or cert_info.get("issuer_cn") or "X.509 CA"
                emit_notification(
                    conn,
                    "contract",
                    "info",
                    f"X.509 PAdES Signed Agreement Received (AS{asn_int} · {fw})",
                    (
                        f"1. Member X.509 PKCS#12 Signature Execution:\n"
                        f"- Submission ID: #{sub_id}\n"
                        f"- Execution UID: {sig_uid}\n"
                        f"- ASN: AS{asn_int}\n"
                        f"- Certificate Subject: {cert_info.get('subject_cn') or signer_org}\n"
                        f"- Certificate Issuer / TSP: {tsp_name}\n"
                        f"- Serial: {cert_info.get('serial_hex')}\n"
                        f"- Legal Framework: {LEGAL_FRAMEWORKS[fw]['name']}\n"
                        f"- SHA-256: {doc_sha256}\n"
                        f"- Verification URL: {verification_url}\n\n"
                        f"Your X.509 PAdES-signed Interconnection Agreement has been cryptographically verified and queued for review."
                    ),
                    {"submission_id": sub_id, "asn": asn_int, "signature_uid": sig_uid, "target_url": "/contracts"},
                    extra_recipients=[signer_email] if "@" in signer_email else None,
                )
            except Exception:
                pass

            return {
                "ok": True,
                "submission_id": sub_id,
                "status": "pending",
                "signature_uid": sig_uid,
                "document_sha256": doc_sha256,
                "pades_signed": True,
                "legal_framework": fw,
                "country_code": cc,
                "verification_url": verification_url,
                "filename": fname,
                "cert_info": cert_info,
                "verification": verification,
            }
        finally:
            conn.close()

    # -----------------------------------------------------------------------
    # Admin Digital Signature & Operator PKI Management
    # -----------------------------------------------------------------------

    @r.get("/admin/contracts/digital-signature/config")
    def admin_get_digital_signature_config(admin=Depends(require_admin)):
        conn = get_conn()
        try:
            s = get_settings_dict(conn)
            op_path = _operator_p12_path()
            inst_path = _instance_seal_p12_path()
            has_op = op_path.is_file()
            has_inst = inst_path.is_file()
            return {
                "config": {
                    "digital_signature_enabled": bool(s.get("digital_signature_enabled", True)),
                    "digital_signature_default_framework": str(s.get("digital_signature_default_framework") or "EU-eIDAS"),
                    "digital_signature_require_otp": bool(s.get("digital_signature_require_otp", False)),
                    "digital_signature_seal_pdfs": bool(s.get("digital_signature_seal_pdfs", True)),
                    "digital_signature_tsa_url": str(s.get("digital_signature_tsa_url") or ""),
                },
                "has_operator_p12": has_op,
                "operator_p12_info": _safe_inspect_local_p12(op_path, str(s.get("digital_signature_p12_pass_enc") or "")) if has_op else None,
                "has_instance_seal": has_inst,
                "instance_seal_info": _safe_inspect_local_p12(inst_path, str(s.get("digital_signature_instance_pass_enc") or "")) if has_inst else None,
                "pyhanko_available": _is_pyhanko_available(),
                "frameworks": LEGAL_FRAMEWORKS,
                "recognized_tsps_count": len(RECOGNIZED_TSPS),
            }
        finally:
            conn.close()

    @r.put("/admin/contracts/digital-signature/config")
    def admin_update_digital_signature_config(
        body: DigitalSignatureConfigIn,
        request: Request,
        admin=Depends(require_admin),
    ):
        updates = body.model_dump(exclude_none=True)
        if "digital_signature_default_framework" in updates:
            fw = str(updates["digital_signature_default_framework"]).strip()
            if fw not in LEGAL_FRAMEWORKS:
                raise HTTPException(400, f"Invalid default legal framework '{fw}'. Allowed: {', '.join(LEGAL_FRAMEWORKS.keys())}.")
            updates["digital_signature_default_framework"] = fw
        if "digital_signature_tsa_url" in updates:
            tsa = str(updates["digital_signature_tsa_url"]).strip()
            if tsa and not tsa.lower().startswith(("http://", "https://")):
                raise HTTPException(400, "RFC 3161 TSA URL must start with http:// or https:// (or leave empty).")
            updates["digital_signature_tsa_url"] = tsa

        conn = get_conn()
        try:
            for k, v in updates.items():
                set_setting(conn, k, v)
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "contract.dsig.config.update",
                "settings",
                "digital_signature",
                f"Updated digital signature settings ({', '.join(updates.keys())})",
                _client_ip(request),
            )
            conn.commit()
            s = get_settings_dict(conn)
            return {
                "ok": True,
                "config": {
                    "digital_signature_enabled": bool(s.get("digital_signature_enabled", True)),
                    "digital_signature_default_framework": str(s.get("digital_signature_default_framework") or "EU-eIDAS"),
                    "digital_signature_require_otp": bool(s.get("digital_signature_require_otp", False)),
                    "digital_signature_seal_pdfs": bool(s.get("digital_signature_seal_pdfs", True)),
                    "digital_signature_tsa_url": str(s.get("digital_signature_tsa_url") or ""),
                },
            }
        finally:
            conn.close()

    @r.post("/admin/contracts/digital-signature/operator-p12")
    async def admin_upload_operator_p12(
        request: Request,
        file: UploadFile = File(...),
        passphrase: str = Form(default=""),
        admin=Depends(require_admin),
    ):
        content = await file.read()
        if not content or len(content) > 2 * 1024 * 1024:
            raise HTTPException(400, "Operator PKCS#12 (.p12 / .pfx) file must be between 1 byte and 2 MB.")

        cert_info = inspect_pkcs12(content, passphrase)
        enc_pass = _encrypt_passphrase(passphrase)
        op_path = _operator_p12_path()
        _write_secure_file(op_path, content)

        conn = get_conn()
        try:
            set_setting(conn, "digital_signature_p12_pass_enc", enc_pass)
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "contract.dsig.operator_p12.upload",
                "pki",
                "operator_signing.p12",
                f"Uploaded Exchange Operator PKCS#12 certificate (CN={cert_info.get('subject_cn')}, Issuer={cert_info.get('issuer_cn')}, Serial={cert_info.get('serial_hex')})",
                _client_ip(request),
            )
            conn.commit()
        finally:
            conn.close()

        return {
            "ok": True,
            "has_operator_p12": True,
            "operator_p12_info": cert_info,
        }

    @r.delete("/admin/contracts/digital-signature/operator-p12")
    def admin_delete_operator_p12(
        request: Request,
        admin=Depends(require_admin),
    ):
        op_path = _operator_p12_path()
        removed = False
        if op_path.is_file():
            op_path.unlink()
            removed = True

        conn = get_conn()
        try:
            set_setting(conn, "digital_signature_p12_pass_enc", "")
            record_audit(
                conn,
                admin.get("email", "admin"),
                admin.get("role", "admin"),
                "contract.dsig.operator_p12.delete",
                "pki",
                "operator_signing.p12",
                "Removed Exchange Operator PKCS#12 signing certificate",
                _client_ip(request),
            )
            conn.commit()
        finally:
            conn.close()

        return {
            "ok": True,
            "removed": removed,
            "has_operator_p12": False,
        }
