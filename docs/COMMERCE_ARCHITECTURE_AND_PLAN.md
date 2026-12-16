# OpenIX Commerce, Billing, Automated IX Provisioning & Opt-In MCP Bridge v2

- **Starting Commit (`main` / `v5.1.0`):** `8f083b9457b7f8f75b453e160b0d29d5c853dea8`
- **Development Branch:** `feat/commerce-billing-provisioning-mcp`
- **Provider Eligibility Documentation Audit Date:** `2026-12-16`
- **Production Rollout Status:** **HELD (Default OFF)** — No production deployment, live charges, or live switch/BGP mutations performed on `ver-ix.com`. All commerce & dunning switches remain `False` until explicit operator approval.

---

## 1. Change Plan & Existing Module Extension Map

Rather than building a parallel system, this module extends OpenIX's existing FastAPI + SQLite WAL + React 18 architecture directly:

| Existing OpenIX Module | Extension Strategy |
| :--- | :--- |
| `backend/database.py` | Reuses single SQLite WAL `openix.db`, `get_conn()`, `get_settings_dict()`, `set_setting()`, `record_audit()`. Adds isolated `tenant_id`-scoped commerce/billing/provisioning/dunning/MCP-v2 tables via idempotent `CREATE TABLE IF NOT EXISTS`. |
| `backend/contracts_engine.py` | Reuses `_register_oix_fonts()` (DejaVu UTF-8 Unicode PDF rendering) and existing `contract_submissions` / `member` approval status to enforce mandatory contract checks even on Free/Trial orders. |
| `backend/enterprise_routes.py` | Extends existing `tickets` & `ticket_messages` tables for deduplicated `[SVC-{id}]` quality-failure tickets; reuses `emit_notification()` and user notification preferences. |
| `backend/ai_orchestrator.py` | Existing `/api/v1/mcp` stays untouched; `backend/mcp_bridge_v2.py` adds opt-in scoped NOC service identities (`/api/v1/mcp/v2`), PoP/ASN/CIDR allowlists, member router consent grants, bridge health alerts, and redacted time-bounded Debug Mode. |
| `backend/main.py` | Mounts 5 new routers (`commerce_core`, `payment_providers`, `ix_provisioning`, `dunning_engine`, `mcp_bridge_v2`) sharing `require_user` / `require_admin`. |
| `frontend/src/components/` | Preserves existing OpenIX Light/Dark theme, `Layout.jsx`, `AdminLayout.jsx`, `AlertProvider`, `I18nProvider` (30 European locales). Upgrades `RouterVendorBadge.jsx` with authentic brand SVG emblems and adds `PaymentProviderLogos.jsx`. |

---

## 2. System Architecture Diagram

```mermaid
flowchart TB
    subgraph UI["OpenIX React 18 Portal (Existing Theme · Light/Dark · 30 Locales)"]
        MS["Member Store & Unified Order Screen\n(Catalog · Quotes · Contracts · Invoices · Embedded Checkout · Port Status)"]
        AC["Admin Commerce & Billing Console\n(Multi-Tenant · Catalog · 9-Step Payment Wizard · Reconciliation · +7/+30 Dry-Run)"]
        MP["Admin MCP Bridge v2 Panel\n(Service Identities · Client Profiles · Member Router Consent · Redacted Debug)"]
    end

    subgraph CORE["FastAPI Modular Backends (Default OFF · Strict tenant_id Isolation)"]
        CC["commerce_core.py\nTenants · Catalog · Quotes · Orders · Atomic Reservations · Integer Minor-Unit Invoices/PDFs"]
        PP["payment_providers.py\nEligibility Engine · Encrypted Vault · Embedded Sessions · Verified Webhooks · Reconciliation"]
        IXP["ix_provisioning.py\nAuto IX VLAN (Simulated Lab / Switch Adapter) · Physical LOA · IPv4/IPv6 QA · Single Ticket"]
        DUN["dunning_engine.py\nTimezone-Aware Idempotent +7d Suspend / +30d Cancel · Blast-Radius Guard · Dry-Run"]
        MCP["mcp_bridge_v2.py (Opt-In)\nScoped Read-Only Identities · CIDR/PoP/ASN Guards · Template Diffs · Heartbeat"]
    end

    subgraph DATA["SQLite WAL (openix.db)"]
        DB[("merchant_tenants · catalog_products · quotes · orders\ninventory_reservations (UNIQUE active lock)\ninvoices · invoice_lines · payments · payment_webhook_events\nservice_subscriptions · provisioning_jobs · quality_test_runs\ndunning_events · mcp_service_identities · tickets")]
    end

    subgraph EXT["External Official Payment Providers (Merchant-Owned Accounts — Zero OpenIX Treasury)"]
        ST["Stripe Embedded / Elements"]
        PY["PayPal Advanced Card Fields"]
        IY["iyzico Checkout Form iframe"]
        PT["PayTR iFrame API"]
        MO["Mollie Components"]
        AD["Adyen Web Drop-in"]
    end

    MS --> CC & PP & IXP
    AC --> CC & PP & IXP & DUN
    MP --> MCP
    PP --> ST & PY & IY & PT & MO & AD
    PP -- "Verified Server Webhook +\nProvider Status Query" --> IXP
    IXP -- "Single Deduplicated Ticket" --> DB
    DUN -- "Safe Suspend / Reactivate /\nExclusive Deprovision" --> IXP
    CC & PP & IXP & DUN & MCP --> DB
```

---

## 3. Lifecycle State Flows (Order, Invoice, Payment, Service)

```mermaid
stateDiagram-v2
    direction LR
    [*] --> draft
    draft --> quote_sent : Quote Requested
    quote_sent --> quote_accepted : Member Accepts (Immutable Snapshot)
    quote_accepted --> pending_contract
    draft --> pending_contract : Fixed / Free / Trial Order
    pending_contract --> awaiting_payment : Fixed / Quote (Contract Verified)
    pending_contract --> provisioning_queued : Free / Trial (Skips Payment Only)
    awaiting_payment --> payment_verified : Verified Server Webhook + Status Query
    payment_verified --> provisioning_queued : Enqueue Idempotent Job
    provisioning_queued --> testing : Auto IX VLAN Applied (or Cross-Connect Confirmed)
    testing --> active : IPv4 & IPv6 Quality Checks Passed\n(Trial Clock Starts Here!)
    testing --> waiting_manual : Failure -> Single NOC Ticket
    active --> suspended : +7d Overdue (Single-Service Blast-Radius Verified)
    suspended --> testing : Verified Debt Payment -> Safe Reactivation
    suspended --> cancelled : +30d Overdue (Exclusive Objects Only; Shared -> NOC Task)
    cancelled --> [*] : Late Payment -> Reconciliation Only (Never Auto-Reopens!)
```

### Independent Sub-State Separation
- **Order Status:** `draft | pending_contract | awaiting_payment | payment_verified | provisioning_queued | testing | active | suspended | cancelled | failed`
- **Invoice Status:** `draft | open | partially_paid | paid | overdue | disputed | refunded | void` (with separate `doc_classification: internal_proforma` vs `e_document_status: not_required | pending_authorized_integration | issued | failed`)
- **Payment Status:** `initiated | pending_3ds | authorized | captured | settled | failed | cancelled | refunded | partially_refunded | disputed | reconciliation_required`
- **Service / Port Status:** `pending_delivery | provisioning | testing | active | suspended | cancelled`

---

## 4. Official Payment Provider × Country × Currency × Embedded × 3DS × Sandbox Matrix
*(Verified against official provider documentation on **2026-12-16** — eligibility is computed STRICTLY from `merchant_country`, `account_product_capability`, and `invoice_currency`, NEVER from customer UI language.)*

| Provider | Merchant Country Eligibility | Priority | Currencies | Official Embedded UI | 3DS Flow | Webhook Verification | Status Query | Refund / Partial | Sandbox Status in Suite |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Stripe** | 46 countries (US, UK, EEA, CH, CA, AU, JP, SG, AE, etc.) — **STRICTLY BLOCKED for `TR`** | Global #1 | EUR, USD, GBP, CHF, PLN, SEK, DKK, NOK, CZK, HUF, RON, BGN, + | Stripe Embedded Checkout / Payment Element (native JS mount) | Native 3DS2 challenge / return | `Stripe-Signature` HMAC-SHA256 | Yes | Yes / Yes | Simulated harness verified; **Live/Official Sandbox requires operator API keys** |
| **PayPal** | 37 countries (US, UK, major EU, CA, AU, JP) — **STRICTLY BLOCKED for `TR`** (BDDK suspension) | Global #2 | EUR, USD, GBP, CHF, PLN, SEK, DKK, NOK, CZK, HUF, CAD, AUD, JPY | Advanced Checkout / Card Fields (`advanced_card_fields` cap) | Official 3DS popup/redirect + return | `PAYPAL-TRANSMISSION-SIG` | Yes | Yes / Yes | Simulated harness verified; **Official Sandbox requires operator Client ID/Secret** |
| **iyzico** | **`TR`** (Turkey-incorporated legal entities) | **TR #1** | TRY, USD, EUR, GBP, CHF, NOK | Official iyzico Checkout Form iframe (`tr`, `en` locales) | Official 3DS redirect/return | `X-IYZ-SIGNATURE-V3` HMAC-SHA256 | Yes | Yes / Yes | Simulated harness verified; **Official Sandbox requires iyzico sandbox keys** |
| **PayTR** | **`TR`** (Turkey-incorporated legal entities) | **TR #2** (Bottom of global list with TR requirement note) | TRY, EUR, USD, GBP | Official PayTR iFrame API (`tr`, `en` locales; zero nested iframes) | Official 3DS inside PayTR iFrame | `base64(HMAC-SHA256)` (`merchant_oid + salt + status + total_amount`) | **Explicitly Unsupported** | Yes / Yes | Simulated harness verified; **Official Sandbox requires PayTR test merchant credentials** |
| **Mollie** | **EEA + UK + CH** (32 European markets — NOT `TR` / `US`) | **EU Candidate #1** | EUR, GBP, USD, CHF, PLN, SEK, DKK, NOK, CZK, HUF, RON, BGN, ISK | Official Mollie Components (`mollie.js`) | Official 3DS redirect + return | Callback ID + authoritative Status Query + optional HMAC | Yes | Yes / Yes | Simulated harness verified; **Official Sandbox requires Mollie `test_` key** |
| **Adyen** | Global Enterprise (EEA, UK, CH, US, CA, AU, SG, JP, HK, AE, BR, MX) | **EU Candidate #2** | 100+ multi-currency (EUR, USD, GBP, CHF, TRY, etc.) | Official Adyen Web Drop-in (`@adyen/adyen-web`) | Native 3DS2 inside Drop-in | Official Adyen `hmacSignature` HMAC-SHA256 | Yes | Yes / Yes | Simulated harness verified; **Official Sandbox requires Adyen test merchant + HMAC key** |
| **Checkout.com** | Interface Ready Only | Hidden | N/A | `sandbox_unverified` — **Hidden from active checkout** | Pending | Pending | Pending | Pending | **Not active** until official embedded + sandbox verified |
| **Direct Bank POS** | Interface Ready Only | Hidden | N/A | `sandbox_unverified` — **Hidden from active checkout** | Pending | Pending | Pending | Pending | **Not active** until bank-specific embedded + sandbox verified |
| **Bank Wire / Manual** | Global (Opt-in) | Optional Fallback | Any tenant currency | IBAN/SWIFT reference card + Finance Admin manual reconciliation | N/A | Manual Finance Approval | Manual | Manual | Verified in automated tests |

---

## 5. Data Migration & Rollback Guide

### Forward Migration (Zero-Downtime, Additive-Only)
1. All new tables are created idempotently on startup (`CREATE TABLE IF NOT EXISTS`) with `commerce_enabled=false`, `dunning_auto_enabled=false`, and `mcp_bridge_v2_enabled=false`.
2. Existing `members`, `switches`, `vlans`, `facilities`, `contracts`, `tickets`, `notifications`, and `users` tables are **not destructively modified**.
3. Backup before enabling in production:
   ```bash
   sqlite3 /data/openix.db ".backup '/data/openix-pre-commerce.db'"
   ```

### Clean Rollback Procedure
1. Disable module switches immediately via Admin Settings (`commerce_enabled=false`, `dunning_auto_enabled=false`, `mcp_bridge_v2_enabled=false`).
2. Switch container image back to `openix:v5.1.0` (`git checkout 8f083b9457b7f8f75b453e160b0d29d5c853dea8`).
3. Existing OpenIX v5.1.0 endpoints ignore the additive commerce tables safely; to purge test tables on a non-production instance, drop only the new commerce/dunning/mcp-v2 tables (never dropping `invoices`/`payments` on any live financial instance!).
