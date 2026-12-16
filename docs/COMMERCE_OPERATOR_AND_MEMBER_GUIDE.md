# OpenIX Commerce, Billing, Automated IX Delivery & MCP Bridge v2 — Admin & Member Guide

## 1. Safety-First Feature Flags (All Default OFF)
Every capability in this release is **strictly disabled by default** on both fresh and upgraded OpenIX installations:

| Feature Switch | Setting Key | Default | Controlled By |
| :--- | :--- | :---: | :--- |
| **Sales & Billing Store** | `commerce_enabled` | **`false`** | Admin → Commerce & Billing |
| **Auto Dunning (+7d Suspend / +30d Cancel)** | `dunning_auto_enabled` | **`false`** | Admin → Commerce & Billing → Dunning |
| **Opt-In MCP Bridge v2** | `mcp_bridge_v2_enabled` | **`false`** | Admin → Commerce & Billing → MCP Bridge v2 |
| **MCP Redacted Debug Mode** | `mcp_debug_enabled` | **`false`** | Admin → Commerce & Billing → MCP Bridge v2 (max 60m TTL) |

> **Zero Treasury / Direct Merchant Collection:** OpenIX never acts as a shared escrow or payment intermediary. Every exchange operator connects their own merchant account credentials per isolated `merchant_tenant`.

---

## 2. Administrator Runbook

### Step A: Configure Your Merchant Tenant & Product Catalog
1. Open **Admin → Commerce & Billing → Tenants & Catalog**.
2. Create or edit your merchant legal entity (`Legal Name`, `Country ISO-2`, `Default Currency`, `Tax ID`, `Timezone`, `Billing Email`, `e-Invoice Provider`).
   - Merchant country strictly governs payment provider eligibility (e.g. `TR` enables **iyzico** & **PayTR** and strictly blocks **Stripe** & **PayPal**; `DE`/`NL` enables **Stripe**, **PayPal**, **Mollie**, **Adyen**).
3. Add products across the 4 supported service types:
   - **`ix_port`** (Physical IX port — triggers LOA / Work Order; requires manual cross-connect confirmation before becoming active)
   - **`ix_vlan`** (Additional IX VLAN on pre-approved existing access — first automated provisioning scenario)
   - **`capacity_upgrade`** (Bandwidth upgrade on existing access)
   - **`ip_transit`** (In-platform sales/invoicing with strictly manual technical provisioning)
4. Always keep **Physical Port Speed** (`1000`, `10000`, `40000`, `100000` Mbps) separate from **Service Rate Limit / Aggregate Capacity** (e.g. `60000` Mbps = 60 Gbit/s service rate limit over 100G optic — never presented as a physical 60G Ethernet transceiver).
5. Choose pricing model: `fixed` (minor-unit integer pricing + basis-point tax), `quote` (versioned & expiring), `free` (skips payment only, still enforces contract & inventory), or `trial` (e.g. `100 Mbit/s / 30 days`, no card, 1 trial per ASN, clock starts only after delivery).

### Step B: Complete the 9-Step Payment Setup Wizard
Open **Admin → Commerce & Billing → Payment Wizard (9 Steps)**:
1. Confirm **Merchant Country & Legal Entity**.
2. Confirm **Sales Regions & Invoice Currencies**.
3. Select from **Eligible Providers** (verified against official docs `2026-12-16`; `Checkout.com` & `Direct Bank POS` remain hidden until official embedded & sandbox verification).
4. Choose **Sandbox** first (sandbox and live secrets are strictly isolated and prefix-validated).
5. Enter **Public Keys** (stored in `public_config_json`) and **API Secrets** (encrypted at rest via PBKDF2-HMAC-SHA256 + Encrypt-then-MAC vault; masked in UI; mutable only by Finance Admin).
6. Copy the generated **Webhook Endpoint URL** (`/api/v1/commerce/webhooks/{provider_id}`) into your provider dashboard.
7. Click **Run Verified Sandbox Test** (validates session creation, signed webhook round-trip, tamper rejection, and status query) -> sets **`Tested = true`**.
8. Review the **Structured Test Report**.
9. Only after Finance Admin review, click **Activate Live** -> sets **`Live Ready = true`**.

### Step C: Provisioning, IPv4/IPv6 Quality Verification & Single NOC Tickets
- **Automated IX VLAN (`ix_vlan`):** After ASN authorization, contract verification, inventory reservation, capacity check, and verified server payment (or free/trial), the job executes with a pre-flight diff and rollback plan. Retries are idempotent and never allocate duplicate VLANs/IPs.
- **Physical Port (`ix_port`):** Generates Work Order / LOA PDF (`waiting_manual`); click **Confirm Cross-Connect** only after physical fiber & link are verified.
- **IPv4/IPv6 Quality Checks:** Configure per-PoP thresholds under **Provisioning & QA**. Unconfigured thresholds display as **`Not Configured (No SLA Claimed)`**. Failed checks open **at most one deduplicated `[SVC-{id}]` ticket**; re-tests update the same ticket and record recovery automatically.

### Step D: +7d Suspend / +30d Cancel Dunning (Dry-Run First!)
1. Open **Admin → Commerce & Billing → Dunning (+7d / +30d)**.
2. Always click **Run Dry-Run Preview** first (you can simulate any future date) to inspect exactly which invoices would trigger pre-notices, `+7d` suspension, `+30d` cancellation, or be skipped due to `disputed` freeze / authorized deferral / shared-resource safety check.
3. Only enable `Auto Dunning` after reviewing the dry-run output.
4. Notes on safety:
   - Single-service blast-radius check guarantees shared trunks, other members, physical switch ports, and global BGP are **never** cut automatically.
   - Paying a suspended invoice safely reactivates the exact preserved VLAN/IP/port and re-runs quality verification.
   - Late payment arriving **after** `+30d` cancellation is routed to Finance reconciliation (`reconciliation_required`) and **never** auto-reopens the cancelled port.
   - Invoices and payment ledgers are immutable and never deleted.

### Step E: Opt-In Scoped MCP Bridge v2
- Open **Admin → Commerce & Billing → MCP Bridge v2**.
- Create dedicated **`read_only`** NOC service identities scoped by PoP, ASN, and CIDR IP allowlist.
- Copy ready-to-use client profiles for **Antigravity, Codex, Claude Code, NVIDIA, DeepSeek**, or **Ollama (via MCP-capable bridge client such as `mcphost` / `Open WebUI MCP` / `Continue`)**.
- Core commerce, payments, dunning, and provisioning operate 100% independently even if MCP Bridge v2 is disabled or offline.

---

## 3. Member Portal Guide (`/store`)
1. Browse available PoPs and packages (`Fixed`, `Quote`, `Free`, `30-Day Trial`).
2. **Request Quote** or **Place Order** — track Quote status, Contract verification, Invoice & Payment status, and Port/VLAN delivery on one unified screen.
3. **Pay via Official Embedded Checkout** — card inputs are mounted strictly by the payment provider's official embedded component (zero PAN/CVV handled by OpenIX). Note that returning from 3DS shows `"Pending Server Confirmation"` until the verified webhook settles the invoice.
4. Download **Internal Invoice PDF** and **Payment Receipt PDF** separately (Turkey statutory e-Fatura/e-Arşiv references appear separately when issued via an authorized provider).
5. View **Peering Instructions** (VLAN, IPv4/IPv6, RS1/RS2 addresses) and **IPv4/IPv6 Quality Status** directly on your active subscription card.
6. Optionally manage time-bounded **Router MCP Access** consents for your own verified router fingerprint.
