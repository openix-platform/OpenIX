# OpenIX Commerce, Billing, Automated IX Delivery & MCP Bridge v2 — Test & Pre-Rollout Report

- **Branch:** `feat/commerce-billing-provisioning-mcp`
- **Starting Commit (`main` / `v5.1.0`):** `8f083b9457b7f8f75b453e160b0d29d5c853dea8`
- **Latest Dev Commit:** `28a0888`
- **Live Production (`ver-ix.com:8880`):** **UNTOUCHED** (`{"ok":true,"service":"openix","version":"5.1.0","mode":"real-production"}`) — zero production deployment, zero live payments, zero live switch/BGP changes performed.
- **Isolated Demo Container:** `openix-commerce-demo` (`127.0.0.1:8895`, isolated volume `openix_commerce_demo_data`, `adapter_mode="simulated"`).

---

## 1. Automated Backend Integration Test Suite (`tests/test_commerce_full_suite.py`)
Executed inside clean `openix:commerce-dev` Linux container against fresh per-test isolated SQLite WAL databases (`TestClient(main.app)`):

**Result: `Ran 20 tests in 16.195s — OK (20/20 PASSED)`**

| # | Test Case | Status | Verified Invariants |
| :---: | :--- | :---: | :--- |
| 1 | `test_01_default_off_flags` | **PASS** | `commerce_enabled=False`, `dunning_auto_enabled=False`, `mcp_bridge_v2_enabled=False`; gated endpoints return `403` |
| 2 | `test_02_fixed_price_60g_rate_limit_and_decimal_tax` | **PASS** | 100G physical + 60G service rate limit (`speed_display_note` clarifies non-physical optic); exact `Decimal` minor-unit math (`39999 + 8000 = 47999`) |
| 3 | `test_03_quote_version_expiry_and_immutable_order_snapshot` | **PASS** | Versioned quote, expired quote rejected (`410`), accepted order stays 100% immutable after 3× catalog price bump |
| 4 | `test_04_free_package_enforces_contract_and_inventory` | **PASS** | Free skips payment only; blocks provisioning when contract unverified; enforces stock (`409`) |
| 5 | `test_05_trial_100m_30d_no_card_one_per_asn_deferred_clock` | **PASS** | No card required; 2nd trial for same ASN rejected (`409`); `trial_ends_at` starts only after `delivered_at`; `trial_auto_upgrade_consent == 0` |
| 6 | `test_06_out_of_stock_unsupported_and_concurrent_inventory_race` | **PASS** | Out-of-stock (`409`), unsupported PoP (`400`), 2-thread concurrent race on same VLAN/IP yields `[200, 409]` with zero leaked reservations |
| 7 | `test_07_provider_country_currency_eligibility_matrix` | **PASS** | `TR` -> `iyzico` #1, `paytr` #2, blocks `stripe`/`paypal` (`403`); `DE` -> `stripe`/`paypal`/`mollie`/`adyen`, `paytr` bottom; `checkout_com`/`direct_bank_pos` hidden; UI locale never changes merchant eligibility |
| 8 | `test_08_vault_encryption_pan_reject_and_wizard_isolation` | **PASS** | PBKDF2+HMAC vault ciphertext (`v1:`), tamper raises `VaultIntegrityError`, PAN/CVV rejected (`400`), sandbox/live key prefix isolation (`422`), `tested` != `live_ready`, Finance Admin RBAC (`403`) |
| 9 | `test_09_embedded_checkout_3ds_return_not_proof_and_locale_warning` | **PASS** | Unsupported widget locale (`pl` on `iyzico`) emits explicit fallback warning to `en`; `/payments/return` leaves invoice `open` with 0 provisioning |
| 10 | `test_10_webhook_invalid_sig_wrong_amount_duplicate_and_out_of_order` | **PASS** | Invalid sig (`401`), wrong amount/currency (`reconciliation_required`), duplicate `event_id` (`duplicate=True`), out-of-order `authorized` never downgrades `captured` |
| 11 | `test_11_concurrent_dual_payment_overpayment_reconciliation` | **PASS** | Concurrent Stripe + Mollie settlements record `overpaid_minor` + `reconciliation_required` + audit log; strictly 1 service/job opened |
| 12 | `test_12_refund_partial_refund_dispute_and_bank_wire_reconcile` | **PASS** | Partial refund, full refund (`refunded`), dispute (`disputed` + dunning frozen), Finance Admin bank wire reconciliation |
| 13 | `test_13_invoice_pdf_receipt_pdf_and_tr_edoc_separation` | **PASS** | Distinct Internal Invoice PDF (`%PDF-`) & Payment Receipt PDF (`%PDF-`); internal PDF never labeled statutory e-Fatura/e-Arşiv |
| 14 | `test_14_auto_ix_vlan_provisioning_partial_failure_rollback_and_retry` | **PASS** | Simulated `ix_vlan` failure triggers rollback (`config_diff` + `rollback_plan`), idempotent retry reuses same VLAN/IP; `ix_port` waits manual cross-connect; `ip_transit` manual |
| 15 | `test_15_ipv4_ipv6_quality_zero_prefix_unconfigured_sla_and_single_ticket` | **PASS** | Unconfigured thresholds -> `"Not Configured (No SLA Claimed)"`; zero-prefix consumer passes; IPv4 pass + IPv6 fail opens strictly 1 `[SVC-{id}]` ticket; repeat failure & recovery update same ticket |
| 16 | `test_16_dunning_dry_run_dispute_freeze_deferral_and_10x_idempotency` | **PASS** | `+7d`/`+30d` dry-run preview; disputed & deferred invoices frozen/skipped; 10× scheduler runs create each stage at most once |
| 17 | `test_17_dunning_suspend_blast_radius_and_safe_reactivation` | **PASS** | Shared resource escalates to NOC manual task; isolated `ix_vlan` suspends preserving resources; debt payment safely reactivates same resources + quality re-test |
| 18 | `test_18_dunning_cancel_30d_immutable_ledger_and_late_payment_guard` | **PASS** | `+30d` removes exclusive VLAN/IP/BGP, opens NOC job for physical/transit/shared, preserves invoices/payments immutably, late payment after cancel never auto-reopens port |
| 19 | `test_19_multi_tenant_isolation` | **PASS** | Tenant B (`DE`) cannot read or mutate Tenant A (`TR`) catalog, quotes, orders, invoices, or payments |
| 20 | `test_20_mcp_bridge_v2_security_profiles_consent_debug_and_outage_resilience` | **PASS** | Core commerce works with MCP OFF; `read_only` default + CIDR/TLS/rotate/revoke; prompt-injection envelope; zero secret leaks; all 6 profiles (incl. Ollama MCP bridge); narrow router templates blocking raw SSH; heartbeat alerts; redacted Debug Mode (default OFF); isolated branch fix blocks payment/auth targets |

---

## 2. 30-Language i18n CI Check (`scripts/check_i18n_completeness.py`)
- **Result:** **`30/30 locales PASSED`** (`bg, bs, cs, da, de, el, en, es, et, fi, fr, hr, hu, is, it, lt, lv, mt, nl, no, pl, pt, ro, sk, sl, sq, sr, sv, tr, uk`)
- **Parity:** `127 top-level keys + 1,909 _phrases = 2,036 keys/locale` | `MissTop: 0` | `MissPhr: 0` | `Empty: 0` | `UTF8/BOM: OK` | `Mojibake: 0`

---

## 3. UI, Responsive & Cross-Browser E2E Verification (Isolated Demo `127.0.0.1:8895`)

### Browser Engine Transparency
| Engine | Status on Current Host | Notes |
| :--- | :---: | :--- |
| **Chromium (Chrome Desktop `1440×900` & Mobile `390×844`)** | **TESTED & PASSED** | 12/12 page/tab checks: **`0` console errors**, **`0px` horizontal overflow** |
| **Firefox (Playwright)** | **NOT INSTALLED ON HOST** | Playwright Firefox binary not installed on Windows host (`playwright install firefox` required in CI/staging) — **not claimed as tested** |
| **WebKit (Playwright)** | **NOT INSTALLED ON HOST** | Playwright WebKit binary not installed on Windows host (`playwright install webkit` required in CI/staging) — **not claimed as tested** |

### Live Sandbox Credentials Transparency
| Provider | Simulated Adapter Harness | Official External Sandbox API | Live Production |
| :--- | :---: | :---: | :---: |
| **Stripe, PayPal, iyzico, PayTR, Mollie, Adyen** | **PASSED** (session, signed webhook, tamper reject, idempotency, overpayment, refund, dispute) | **NOT EXECUTED** (requires operator's own sandbox merchant API keys in 9-step wizard) | **DISABLED** (no live charges) |
| **Checkout.com & Direct Bank POS** | **Interface-only placeholder** | **NOT VERIFIED** (strictly hidden from active checkout) | **HIDDEN** |

---

## 4. Feature Flags Ready for Operator Activation Before Production Rollout
None of these switches are enabled automatically. Before enabling in production:
1. **`RouterVendorBadge.jsx` (Authentic Linux Tux, MikroTik, Cisco 9-bar, Juniper, Arista, Huawei 8-petal, Ubuntu, Debian, Proxmox, FreeBSD logos)** — safe pure visual upgrade, ready to ship anytime.
2. **`commerce_enabled`** (default `false`) — enable per-operator after configuring `merchant_tenants`, catalog, and completing Steps 1–9 of the Payment Setup Wizard with real official sandbox keys first.
3. **`dunning_auto_enabled`** (default `false`) — run **Dry-Run Preview** on live invoices and verify operator timezone/deferrals before enabling automatic `+7d` suspend / `+30d` cancel.
4. **`mcp_bridge_v2_enabled`** (default `false`) — keep disabled unless NOC explicitly creates scoped `read_only` service identities with CIDR/PoP/ASN allowlists.
5. **`mcp_debug_enabled`** (default `false`) — enable only temporarily (max 60 min TTL) during active troubleshooting.
