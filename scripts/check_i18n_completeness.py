#!/usr/bin/env python3
"""Automated CI completeness & UTF-8 integrity checker for OpenIX 30 European locales.

Validates every locale JSON file in frontend/public/locales/ against canonical en.json:
  1. All 30 expected European locale files exist.
  2. Every file is valid BOM-free UTF-8 JSON with a dict root and dict `_phrases`.
  3. Zero missing top-level dot-keys compared to en.json.
  4. Zero missing `_phrases` keys compared to en.json.
  5. Zero empty / whitespace-only string values (top-level or `_phrases`).
  6. Zero UTF-8 mojibake or replacement-character artifacts.

Exits with code 0 ONLY if 100% of locales pass all checks; otherwise exits with code 1.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Dict, List, Tuple

EXPECTED_LOCALES: Tuple[str, ...] = (
    "bg", "bs", "cs", "da", "de", "el", "en", "es", "et", "fi",
    "fr", "hr", "hu", "is", "it", "lt", "lv", "mt", "nl", "no",
    "pl", "pt", "ro", "sk", "sl", "sq", "sr", "sv", "tr", "uk",
)

# Pure-ASCII \uXXXX escapes so this script never self-triggers mojibake scanners.
MOJIBAKE_TOKENS: Tuple[str, ...] = (
    "\u00c3\u00a7",        # c-cedilla
    "\u00c3\u0087",        # C-cedilla
    "\u00c3\u00b6",        # o-umlaut
    "\u00c3\u0096",        # O-umlaut
    "\u00c3\u00bc",        # u-umlaut
    "\u00c3\u009c",        # U-umlaut
    "\u00c3\u00a4",        # a-umlaut
    "\u00c3\u0084",        # A-umlaut
    "\u00c3\u00a9",        # e-acute
    "\u00c3\u00a8",        # e-grave
    "\u00c3\u00aa",        # e-circumflex
    "\u00c3\u00a1",        # a-acute
    "\u00c3\u00a0",        # a-grave
    "\u00c3\u00a2",        # a-circumflex
    "\u00c3\u00ad",        # i-acute
    "\u00c3\u00ae",        # i-circumflex
    "\u00c3\u00b3",        # o-acute
    "\u00c3\u00ba",        # u-acute
    "\u00c3\u00bb",        # u-circumflex
    "\u00c3\u00b1",        # n-tilde
    "\u00c3\u009f",        # eszett
    "\u00c4\u009f",        # g-breve (latin1)
    "\u00c4\u0178",        # g-breve (cp1252)
    "\u00c4\u009e",        # G-breve
    "\u00c4\u00b1",        # dotless i
    "\u00c4\u00b0",        # I-dot
    "\u00c5\u009f",        # s-cedilla (latin1)
    "\u00c5\u0178",        # s-cedilla (cp1252)
    "\u00c5\u009e",        # S-cedilla
    "\u00e2\u20ac\u201d",  # em dash
    "\u00e2\u20ac\u201c",  # en dash
    "\u00e2\u20ac\u02dc",  # lsquo
    "\u00e2\u20ac\u2122",  # rsquo
    "\u00e2\u20ac\u0153",  # ldquo
    "\u00e2\u20ac\u009d",  # rdquo
    "\u00e2\u20ac\u00a2",  # bullet
    "\u00e2\u20ac\u00a6",  # ellipsis
    "\u00c2\u00b7",        # middle dot
    "\u00c2\u00a0",        # nbsp mojibake
    "\u00ef\u00bb\u00bf",  # stray BOM as text
    "\ufffd",              # replacement character
)

MOJIBAKE_RE = re.compile("|".join(re.escape(tok) for tok in MOJIBAKE_TOKENS))


def load_locale_file(path: Path) -> Tuple[dict | None, List[str], int]:
    """Load a locale JSON file, returning (data, errors, mojibake_count)."""
    errors: List[str] = []
    if not path.exists():
        return None, [f"missing file: {path.name}"], 0

    try:
        raw = path.read_bytes()
    except OSError as exc:
        return None, [f"read error: {exc}"], 0

    if raw.startswith(b"\xef\xbb\xbf"):
        errors.append("UTF-8 BOM detected (must be BOM-free)")
        raw_body = raw[3:]
    else:
        raw_body = raw

    try:
        text = raw_body.decode("utf-8")
    except UnicodeDecodeError as exc:
        return None, errors + [f"invalid UTF-8: {exc}"], 0

    mojibake_hits = len(MOJIBAKE_RE.findall(text))
    if mojibake_hits:
        errors.append(f"{mojibake_hits} mojibake pattern(s) detected")

    try:
        data = json.loads(text)
    except json.JSONDecodeError as exc:
        return None, errors + [f"invalid JSON: {exc}"], mojibake_hits

    if not isinstance(data, dict):
        return None, errors + ["root JSON value must be an object"], mojibake_hits

    if "_phrases" not in data or not isinstance(data["_phrases"], dict):
        errors.append("missing or invalid `_phrases` object")

    return data, errors, mojibake_hits


def check_locales(locales_dir: Path, verbose: bool = False) -> int:
    en_path = locales_dir / "en.json"
    en_data, en_errors, en_moji = load_locale_file(en_path)
    if en_data is None or en_errors:
        print(f"[FATAL] Canonical en.json failed validation: {'; '.join(en_errors)}", file=sys.stderr)
        return 1

    canonical_top = {k for k in en_data.keys() if k != "_phrases"}
    canonical_phrases = set(en_data.get("_phrases", {}).keys())

    # Validate en.json empty strings as well
    en_empty = [
        k for k in canonical_top
        if not isinstance(en_data.get(k), str) or not en_data[k].strip()
    ] + [
        f"_phrases.{k}" for k in canonical_phrases
        if not isinstance(en_data["_phrases"].get(k), str) or not en_data["_phrases"][k].strip()
    ]

    discovered = sorted(p.stem for p in locales_dir.glob("*.json"))
    all_codes = sorted(set(EXPECTED_LOCALES) | set(discovered))

    header = (
        f"{'Locale':<8} {'Top':>6} {'Phrases':>8} {'MissTop':>8} "
        f"{'MissPhr':>8} {'Empty':>6} {'UTF8/BOM':>9} {'Mojibake':>9} {'Status':<8}"
    )
    sep = "-" * len(header)
    print(f"OpenIX i18n Completeness Check — {locales_dir}")
    print(f"Canonical en.json: {len(canonical_top)} top-level keys, {len(canonical_phrases)} _phrases keys")
    print(sep)
    print(header)
    print(sep)

    total_failures = 0
    details: Dict[str, List[str]] = {}

    for code in all_codes:
        fpath = locales_dir / f"{code}.json"
        if code == "en":
            data, errs, moji = en_data, list(en_errors), en_moji
        else:
            data, errs, moji = load_locale_file(fpath)

        if data is None:
            total_failures += 1
            details[code] = errs
            print(
                f"{code:<8} {'-':>6} {'-':>8} {'-':>8} {'-':>8} {'-':>6} "
                f"{'FAIL':>9} {moji:>9} {'FAIL':<8}"
            )
            continue

        top_keys = {k for k in data.keys() if k != "_phrases"}
        phrases_dict = data.get("_phrases") if isinstance(data.get("_phrases"), dict) else {}
        phrase_keys = set(phrases_dict.keys())

        miss_top = sorted(canonical_top - top_keys)
        miss_phr = sorted(canonical_phrases - phrase_keys)

        empty_keys: List[str] = []
        for k in sorted(top_keys):
            val = data.get(k)
            if not isinstance(val, str) or not val.strip():
                empty_keys.append(k)
        for k in sorted(phrase_keys):
            val = phrases_dict.get(k)
            if not isinstance(val, str) or not val.strip():
                empty_keys.append(f"_phrases.{k}")

        utf8_bom_ok = not any("BOM" in e or "UTF-8" in e or "JSON" in e for e in errs)
        passed = (
            not errs
            and len(miss_top) == 0
            and len(miss_phr) == 0
            and len(empty_keys) == 0
            and moji == 0
        )

        if not passed:
            total_failures += 1
            issues = list(errs)
            if miss_top:
                issues.append(f"missing top-level ({len(miss_top)}): {miss_top[:10]}")
            if miss_phr:
                issues.append(f"missing _phrases ({len(miss_phr)}): {miss_phr[:10]}")
            if empty_keys:
                issues.append(f"empty values ({len(empty_keys)}): {empty_keys[:10]}")
            details[code] = issues

        status = "PASS" if passed else "FAIL"
        utf8_label = "OK" if utf8_bom_ok else "ERR"
        print(
            f"{code:<8} {len(top_keys):>6} {len(phrase_keys):>8} {len(miss_top):>8} "
            f"{len(miss_phr):>8} {len(empty_keys):>6} {utf8_label:>9} {moji:>9} {status:<8}"
        )

    print(sep)

    missing_expected = sorted(set(EXPECTED_LOCALES) - set(discovered))
    if missing_expected:
        total_failures += len(missing_expected)
        print(f"[FAIL] Missing expected locale files: {', '.join(missing_expected)}")

    if details:
        print("\nFailure Details:")
        for code, issues in sorted(details.items()):
            print(f"  [{code}]")
            for issue in issues:
                print(f"    - {issue}")
        if verbose:
            for code in sorted(details.keys()):
                fpath = locales_dir / f"{code}.json"
                if fpath.exists():
                    d = json.loads(fpath.read_text(encoding="utf-8"))
                    mp = sorted(canonical_phrases - set(d.get("_phrases", {}).keys()))
                    if mp:
                        print(f"\n  All missing _phrases for {code} ({len(mp)}):")
                        for k in mp:
                            print(f"    - {k}")

    passed_count = len(all_codes) - len(details)
    print(
        f"\nSummary: {passed_count}/{len(all_codes)} locales PASSED | "
        f"Expected European locales: {len(EXPECTED_LOCALES)} | "
        f"Canonical keys/locale: {len(canonical_top)} top + {len(canonical_phrases)} _phrases"
    )
    return 0 if total_failures == 0 else 1


def main() -> int:
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8", errors="replace")
    if hasattr(sys.stderr, "reconfigure"):
        sys.stderr.reconfigure(encoding="utf-8", errors="replace")

    default_dir = Path(__file__).resolve().parent.parent / "frontend" / "public" / "locales"
    parser = argparse.ArgumentParser(
        description="CI checker for OpenIX 30-language i18n completeness, UTF-8 BOM-free encoding, and mojibake."
    )
    parser.add_argument(
        "--locales-dir",
        type=Path,
        default=default_dir,
        help=f"Path to locales directory (default: {default_dir})",
    )
    parser.add_argument(
        "--verbose",
        "-v",
        action="store_true",
        help="Print full lists of missing keys for failing locales.",
    )
    args = parser.parse_args()
    return check_locales(args.locales_dir, verbose=args.verbose)


if __name__ == "__main__":
    raise SystemExit(main())
