## Summary

<!-- Describe what this pull request changes and why. -->

- **Related Issue / RFC:** Closes #

## Type of Change

- [ ] Bug fix (non-breaking change fixing an issue)
- [ ] New feature (non-breaking change adding functionality)
- [ ] Routing / BGP / Switch driver change (BIRD 2, FRR, MikroTik, Arista EOS)
- [ ] Security or compliance hardening (RPKI, RFC 7999 RTBH, Euro-IX IX-F, MANRS)
- [ ] i18n / Translation update
- [ ] Documentation or CI/governance update

## Verification Checklist

- [ ] **Backend compile & unit tests pass:** `python -W error -m compileall -q backend` and `pytest -v tests/` pass cleanly.
- [ ] **30-locale i18n completeness verified:** `python scripts/check_i18n_completeness.py` reports full key parity across all 30 locales (if UI text or locales changed).
- [ ] **UTF-8 encoding & zero mojibake verified:** All edited source, markdown, and locale files are clean UTF-8 (no BOM, no mojibake corruption).
- [ ] **Zero secrets, credentials, or signatures committed:** No API keys, JWT secrets, private Peering LAN IPs, customer data, or uploaded operator/ISP signature files are included (use RFC 5398 ASNs `64512–65534` and RFC 5737 / RFC 3849 documentation prefixes only).
- [ ] **License compliance:** All contributions are compatible with `GPL-3.0-or-later`.
