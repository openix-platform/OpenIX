# OpenIX v4.0 — Global Interconnection Agreements, Governance & Security Architecture

---

## 1. Automated Global Interconnection Agreement PDF Engine

OpenIX includes a built-in legal contract workflow modeled on international Euro-IX / carrier-neutral IXP interconnection standards:

- **13 Comprehensive Legal Clauses:** Purpose & Parties, Admission & Responsibilities, Interconnection Models, Peering & Route Server Policy (RFC 7947/7948), BGP Routing & RPKI/IRR Security (RFC 4271), Layer-2 Ethernet Requirements (1500 MTU, single MAC, anti-broadcast/loop), Capacity & Quality (80%/95% thresholds), BCP 38/84 Acceptable Use, Operations & Maintenance, Confidentiality & GDPR, Financial Terms & Liability, Suspension/Termination (30-day notice), and Rule Changes & Governing Law.
- **Annex A Auto-Generation:** Automatically populates **A.1 Identification of the Parties**, **A.2 Technical Connection Parameters** (Port Speed, VLAN, Peering IPv4/IPv6, Authorized MAC), and **A.3 Dual Signature Blocks** with both Exchange and Member logos.
- **26 Dynamic Variables:** Click-to-insert pills in **Admin → Contracts & PDF** (`{ixp_legal_name}`, `{ixp_tax_id}`, `{ixp_address}`, `{ixp_signatory_name}`, `{member_legal_name}`, `{member_asn}`, `{member_as_set}`, `{member_ipv4}`, `{member_ipv6}`, `{date}`, etc.).
- **Dual Visual Styles:** Choose **Theme-Matched Corporate PDF** or **Classic Minimal Legal PDF**.
- **Enforcement Workflow:** When **Require Signed Interconnection Agreement** is toggled ON, members download their pre-filled PDF at `/contracts`, sign and upload the PDF, and Admins review & click **Approve & Activate IX Port** — permanently archiving the signed PDF linked to that ASN.

---

## 2. Zero-Spoofing ASN Ownership Verification

Non-admin users can **never** arbitrarily attach an ASN to their profile:
1. **PeeringDB OAuth2 Auto-Sync:** Automatically binds verified ASNs directly from PeeringDB.
2. **WHOIS/RDAP 6-Digit Email OTP:** For manual ASN binding, OpenIX queries **PeeringDB + RIPEstat WHOIS + RDAP**, lists only verified registry contact emails (e.g., `noc@...`, `abuse@...`), emails a 6-digit code (15-minute expiry, max 5 attempts, 45-second cooldown), and binds the ASN only upon valid verification.

---

## 3. Strict Monitoring Ownership Isolation

Members can only generate and customize embeddable live traffic graphs (`/embed/member/:asn`) for **their own verified ASNs**. If an ASN owner disables public traffic sharing in their **Public Network Card Visibility Switchers**, external unauthorized embed requests are rejected with `HTTP 403`.
