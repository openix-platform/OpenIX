<p align="center">
  <img src="frontend/public/brand/openix-logo-light.svg" alt="OpenIX — Open Source IXP Manager & Modern Internet Exchange Platform" width="320" />
</p>

<h1 align="center">OpenIX — Open Source IXP Manager &amp; Modern Internet Exchange (IXP) Platform</h1>

<p align="center">
  <strong>A modern, carrier-neutral <em>Open Source IXP Manager</em> and drop-in alternative to legacy IXP Manager — built with React 18 &amp; FastAPI for Internet Exchange Points (IXPs). Ships with BIRD / FRR Route Server automation, RPKI ROA validation, Euro-IX IX-F v1.0 JSON export, PeeringDB OAuth2, BGP Looking Glass, 1 Gbps Speed Test with Live Route Map, automated PDF Interconnection Agreements, 104-model AI / MCP NOC automation, Grade-A SEO/Agentic Search, and 30 European languages.</strong>
</p>

<p align="center">
  <a href="https://github.com/openix-platform/OpenIX/releases/latest"><img src="https://img.shields.io/badge/Version-5.5.0-047857?style=for-the-badge" alt="OpenIX v5.5.0 Release" /></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-GNU%20GPL%20v3.0-0284c7?style=for-the-badge" alt="GNU GPL v3.0 License" /></a>
  <img src="https://img.shields.io/badge/Open%20Source-IXP%20Manager-0f172a?style=for-the-badge" alt="Open Source IXP Manager" />
  <img src="https://img.shields.io/badge/Euro--IX-IX--F%20v1.0-047857?style=for-the-badge" alt="Euro-IX IX-F v1.0" />
  <img src="https://img.shields.io/badge/Routers%20%26%20OS-25%2B%20Platforms-0ea5e9?style=for-the-badge" alt="25+ Router, Linux OS & GPU Fabric Platforms" />
  <img src="https://img.shields.io/badge/Virtual%20POS-24%20Gateways%20%C2%B7%204%20Continents-635bff?style=for-the-badge" alt="24 Virtual POS Gateways across 4 Continents" />
  <img src="https://img.shields.io/badge/Languages-30%20European-10b981?style=for-the-badge" alt="30 European Languages" />
  <img src="https://img.shields.io/badge/MCP-JSON--RPC%202.0-4f46e5?style=for-the-badge" alt="MCP JSON-RPC 2.0" />
  <a href="docs/SECURITY_AUDIT_REPORT.md"><img src="https://img.shields.io/badge/Security%20Audit-0%20CVEs%20%C2%B7%20Weekly%20CI-16a34a?style=for-the-badge" alt="Cybersecurity Audit Report — 0 CVEs" /></a>
  <img src="https://img.shields.io/badge/Agentic-4%2F4%20ARD%20%2B%20llms.txt-0d9488?style=for-the-badge" alt="4/4 Agentic Discovery" />
</p>

<p align="center">
  <a href="#supported-routers-linux-os--nvidia-mellanox--gpu-platforms-v55">Routers, OS &amp; GPU (25+)</a> •
  <a href="#cybersecurity--zero-cve-certification-showcase">Security &amp; Trust (9 Scanners)</a> •
  <a href="#quick-start-1-command-docker--podman-deployment">Quick Start</a> •
  <a href="#supported-virtual-pos--payment-providers-v52">Virtual POS (24)</a> •
  <a href="#openix-vs-legacy-ixp-manager--feature-comparison">IXP Manager Comparison</a> •
  <a href="#visual-walkthrough-light--dark-mode">Screenshots (65)</a> •
  <a href="docs/SECURITY_AUDIT_REPORT.md">Cybersecurity Report</a> •
  <a href="docs/INSTALLATION.md">Documentation</a>
</p>

<!-- Continuous Security & Trust Shield Bar -->
<p align="center">
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/codeql.yml"><img src="https://img.shields.io/badge/CodeQL-Passing%20%C2%B7%20SAST-047857?style=for-the-badge&logo=githubactions&logoColor=white" alt="CodeQL SAST Passing" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/scorecard.yml"><img src="https://img.shields.io/badge/OpenSSF%20Scorecard-v2.6%20Verified-0284c7?style=for-the-badge&logo=linuxfoundation&logoColor=white" alt="OpenSSF Scorecard v2.6" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Aqua%20Trivy-FS%20%26%20Container-0ea5e9?style=for-the-badge&logo=trivy&logoColor=white" alt="Aqua Trivy FS & Container" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Semgrep%20SAST-OWASP%20Top%2010-10b981?style=for-the-badge&logo=owasp&logoColor=white" alt="Semgrep SAST OWASP Top 10" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Gitleaks-0%20Secrets-16a34a?style=for-the-badge&logo=git&logoColor=white" alt="Gitleaks 0 Secrets" /></a>
  <br />
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/pip--audit%20%2F%20OSV-0%20CVEs-16a34a?style=for-the-badge&logo=pypi&logoColor=white" alt="pip-audit / OSV 0 CVEs" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/npm%20audit-0%20CVEs-16a34a?style=for-the-badge&logo=npm&logoColor=white" alt="npm audit 0 CVEs" /></a>
  <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Bandit%20SAST-Python%20Hardened-0f766e?style=for-the-badge&logo=python&logoColor=white" alt="Bandit SAST" /></a>
  <a href="docs/SECURITY_AUDIT_REPORT.md"><img src="https://img.shields.io/badge/CycloneDX%20SBOM-EU%20CRA%20Ready-4f46e5?style=for-the-badge&logo=owasp&logoColor=white" alt="CycloneDX SBOM EU CRA" /></a>
</p>

---

## Supported Routers, Linux OS & NVIDIA Mellanox / GPU Platforms (v5.5)

OpenIX **v5.5.0** is **100% vendor-neutral** — not limited to MikroTik! It ships with native **SSH CLI, REST API, BIRD 2, FRRouting (FRR), and SNMP v2c IF-MIB** telemetry polling and automated BGP/VLAN configuration generation across **every major carrier router, enterprise switch, Linux/BSD router OS, SmartNIC, DPU, and NVIDIA GPU AI-Fabric**:

### Carrier Routers & Enterprise Switches

<table align="center">
  <tr>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/mikrotik.png" alt="MikroTik" height="38" /><br/>
      <sub><strong>MikroTik</strong><br/>RouterOS v6 &amp; v7 (SSH / REST)</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/juniper.png" alt="Juniper Networks" height="38" /><br/>
      <sub><strong>Juniper Networks</strong><br/>Junos Modern &amp; Legacy</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/cisco.png" alt="Cisco" height="38" /><br/>
      <sub><strong>Cisco Systems</strong><br/>IOS / IOS-XE / IOS-XR / NX-OS</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/arista.png" alt="Arista Networks" height="38" /><br/>
      <sub><strong>Arista Networks</strong><br/>EOS / CloudVision</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/fortinet.png" alt="Fortinet" height="38" /><br/>
      <sub><strong>Fortinet</strong><br/>FortiGate / FortiOS</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/nokia.png" alt="Nokia" height="38" /><br/>
      <sub><strong>Nokia</strong><br/>SR OS &amp; SR Linux</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/dell.png" alt="Dell Technologies" height="38" /><br/>
      <sub><strong>Dell Technologies</strong><br/>OS10 / PowerSwitch / Force10</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/hpe.png" alt="HPE Aruba" height="38" /><br/>
      <sub><strong>HPE / Aruba</strong><br/>AOS-CX / Comware / FlexFabric</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/huawei.png" alt="Huawei" height="38" /><br/>
      <sub><strong>Huawei</strong><br/>VRP / NetEngine</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/extreme.png" alt="Extreme & Brocade" height="38" /><br/>
      <sub><strong>Extreme / Brocade</strong><br/>SLX-OS / NetIron / EXOS</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/ubnt.png" alt="Ubiquiti" height="38" /><br/>
      <sub><strong>Ubiquiti</strong><br/>EdgeOS / UniFi</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/edgecore.png" alt="Edgecore" height="38" /><br/>
      <sub><strong>Edgecore</strong><br/>Open Networking / SONiC</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/fs.png" alt="FS.com" height="38" /><br/>
      <sub><strong>FS.com</strong><br/>PICOS / N-Series</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/alcatel.png" alt="Alcatel-Lucent" height="38" /><br/>
      <sub><strong>Alcatel-Lucent</strong><br/>OmniSwitch / Carrier</sub>
    </td>
    <td align="center" width="20%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/proxmox.png" alt="Proxmox VE" height="38" /><br/>
      <sub><strong>Proxmox VE / VMware</strong><br/>Virtual IX &amp; NFV Routers</sub>
    </td>
  </tr>
</table>

### Supported Linux & BSD Router Operating Systems

<p align="center">
  <img src="https://img.shields.io/badge/Debian-A81D33?style=for-the-badge&logo=debian&logoColor=white" alt="Debian Linux" />
  <img src="https://img.shields.io/badge/Ubuntu-E95420?style=for-the-badge&logo=ubuntu&logoColor=white" alt="Ubuntu Server" />
  <img src="https://img.shields.io/badge/AlmaLinux-0F4266?style=for-the-badge&logo=almalinux&logoColor=white" alt="AlmaLinux" />
  <img src="https://img.shields.io/badge/CentOS-262577?style=for-the-badge&logo=centos&logoColor=white" alt="CentOS / CentOS Stream" />
  <img src="https://img.shields.io/badge/Red%20Hat%20(RHEL)-EE0000?style=for-the-badge&logo=redhat&logoColor=white" alt="Red Hat Enterprise Linux (RHEL)" />
  <img src="https://img.shields.io/badge/openSUSE-73BA25?style=for-the-badge&logo=opensuse&logoColor=white" alt="openSUSE / SLES" />
  <br />
  <img src="https://img.shields.io/badge/Rocky%20Linux-10B981?style=for-the-badge&logo=rockylinux&logoColor=white" alt="Rocky Linux" />
  <img src="https://img.shields.io/badge/VyOS-FFBF00?style=for-the-badge&logo=linux&logoColor=black" alt="VyOS" />
  <img src="https://img.shields.io/badge/FreeBSD-AB2B28?style=for-the-badge&logo=freebsd&logoColor=white" alt="FreeBSD" />
  <img src="https://img.shields.io/badge/OPNsense-D94F00?style=for-the-badge&logo=opnsense&logoColor=white" alt="OPNsense" />
  <img src="https://img.shields.io/badge/pfSense-212121?style=for-the-badge&logo=pfsense&logoColor=white" alt="pfSense" />
  <img src="https://img.shields.io/badge/SONiC%20%2F%20Cumulus%20Linux-0284C7?style=for-the-badge&logo=linuxfoundation&logoColor=white" alt="SONiC & Cumulus Linux" />
</p>

### High-Speed SmartNIC, DPU & NVIDIA GPU AI-Fabric Hardware

<table align="center">
  <tr>
    <td align="center" width="25%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/nvidia.png" alt="NVIDIA Mellanox" height="38" /><br/>
      <sub><strong>NVIDIA Mellanox</strong><br/>ConnectX-5 / 6 / 7 · BlueField-2/3 DPU · Spectrum</sub>
    </td>
    <td align="center" width="25%" style="padding:12px;">
      <img src="https://img.shields.io/badge/NVIDIA%20GPU-H100%20%C2%B7%20H200%20%C2%B7%20B200-76B900?style=for-the-badge&logo=nvidia&logoColor=white" alt="NVIDIA GPU AI-Fabric" /><br/>
      <sub><strong>NVIDIA GPU AI-Fabric</strong><br/>GPUDirect RDMA · RoCEv2 · DOCA</sub>
    </td>
    <td align="center" width="25%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/intel.png" alt="Intel NIC" height="38" /><br/>
      <sub><strong>Intel Ethernet</strong><br/>E810 / X710 / XXV710 · DPDK</sub>
    </td>
    <td align="center" width="25%" style="padding:12px;">
      <img src="frontend/public/brand/vendors/broadcom.png" alt="Broadcom & Solarflare" height="38" />
      <img src="frontend/public/brand/vendors/solarflare.png" alt="AMD Solarflare" height="38" /><br/>
      <sub><strong>Broadcom &amp; AMD Solarflare</strong><br/>Thor 2 / NetXtreme · XtremeScale / Pensando</sub>
    </td>
  </tr>
</table>

---

## Cybersecurity & Zero-CVE Certification Showcase

OpenIX enforces a **9-scanner continuous security pipeline** on every push to `main` and every weekly scheduled CI run, backed by a live public **`/security` Cybersecurity & Trust Center** (`GET /api/v1/public/security-trust`) and a zero-bundled-secrets guarantee:

<table align="center">
  <tr>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/codeql.yml"><img src="https://img.shields.io/badge/CodeQL-Semantic%20SAST-047857?style=flat-square&logo=githubactions&logoColor=white" alt="CodeQL" /></a><br/>
      <sub><strong>CodeQL</strong> · Python &amp; JS/TS deep dataflow analysis (SQLi, XSS, SSRF, RCE)</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/scorecard.yml"><img src="https://img.shields.io/badge/OpenSSF%20Scorecard-v2.6-0284c7?style=flat-square&logo=linuxfoundation&logoColor=white" alt="OpenSSF Scorecard v2.6" /></a><br/>
      <sub><strong>OpenSSF Scorecard v2.6</strong> · Supply-chain hardening &amp; SARIF upload</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Aqua%20Trivy-FS%20%26%20Container-0ea5e9?style=flat-square&logo=trivy&logoColor=white" alt="Aqua Trivy" /></a><br/>
      <sub><strong>Aqua Trivy (FS &amp; Container)</strong> · OS packages, Dockerfile &amp; image CVE gate</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Semgrep-OWASP%20Top%2010-10b981?style=flat-square&logo=owasp&logoColor=white" alt="Semgrep OWASP Top 10" /></a><br/>
      <sub><strong>Semgrep SAST</strong> · OWASP Top 10 &amp; security-audit rulesets across stack</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Gitleaks-0%20Secrets-16a34a?style=flat-square&logo=git&logoColor=white" alt="Gitleaks 0 Secrets" /></a><br/>
      <sub><strong>Gitleaks (0 Secrets)</strong> · Full git history &amp; working-tree credential scan</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/pip--audit%20%2F%20OSV-0%20CVEs-16a34a?style=flat-square&logo=pypi&logoColor=white" alt="pip-audit / OSV 0 CVEs" /></a><br/>
      <sub><strong>pip-audit / OSV (0 CVEs)</strong> · Live NVD / PySec backend dependency audit</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/npm%20audit-0%20CVEs-16a34a?style=flat-square&logo=npm&logoColor=white" alt="npm audit 0 CVEs" /></a><br/>
      <sub><strong>npm audit (0 CVEs)</strong> · React 18 / Vite 6 frontend dependency verification</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="https://github.com/openix-platform/OpenIX/actions/workflows/weekly-security-audit.yml"><img src="https://img.shields.io/badge/Bandit-Python%20SAST-0f766e?style=flat-square&logo=python&logoColor=white" alt="Bandit SAST" /></a><br/>
      <sub><strong>Bandit SAST</strong> · FastAPI backend &amp; 24 Virtual POS adapter static audit</sub>
    </td>
    <td align="center" width="33%" style="padding:12px 16px;">
      <a href="docs/SECURITY_AUDIT_REPORT.md"><img src="https://img.shields.io/badge/CycloneDX%20SBOM-EU%20CRA-4f46e5?style=flat-square&logo=owasp&logoColor=white" alt="CycloneDX SBOM" /></a><br/>
      <sub><strong>CycloneDX SBOM (EU CRA)</strong> · Machine-readable software bill of materials</sub>
    </td>
  </tr>
</table>

> [!IMPORTANT]
> **Self-Healing Auto-CVE Fixer (`scripts/openix_cve_autofixer.py`) — Docker / Nginx / Python / React**
> - **Automated Vulnerability Remediation:** Continuously scans **OS / Docker / Nginx** packages, **Python (`backend/requirements.txt`)**, and **React / Vite (`frontend/package.json`)** against OSV/NVD advisories and applies targeted version patches.
> - **Strict Verification Gate & Automatic Rollback:** Every candidate patch is gated by the full **27-test integration suite + Vite production build** before commit — if any test or build check fails, `openix_cve_autofixer.py` performs an **automatic byte-for-byte rollback** to the exact pre-patch snapshot.
> - **Live Public `/security` Trust Center:** Every OpenIX deployment exposes a transparent **`/security`** Cybersecurity & Trust Center (`GET /api/v1/public/security-trust`) publishing real-time scanner coverage, 0-CVE status, 24 Virtual POS gateway security checks, and full audit history ([`docs/SECURITY_AUDIT_REPORT.md`](docs/SECURITY_AUDIT_REPORT.md)).

---


## Supported Virtual POS & Payment Providers (v5.2)

OpenIX **v5.2.0** introduces an optional (**default OFF**), multi-tenant **Commerce, Billing & Automated IX Delivery** suite supporting **24 Virtual POS Gateways across 4 Continents** (plus optional **Manual Bank Wire / IBAN / SEPA** and extensible interface-only adapters). Every IXP operator collects directly into their own merchant account (OpenIX is never a shared treasury or payment intermediary). Provider eligibility is strictly enforced by **merchant incorporation country × account capability × invoice currency** (verified against official docs `2026-12-16`):

### Europe (6)

<table align="center">
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/stripe.svg" alt="Stripe" height="40" /><br/>
      <sub><strong>Stripe</strong> · EU / UK / Global</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/adyen.svg" alt="Adyen" height="40" /><br/>
      <sub><strong>Adyen</strong> · EU / UK / Global</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/mollie.svg" alt="Mollie" height="40" /><br/>
      <sub><strong>Mollie</strong> · EEA / UK / CH</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/iyzico.svg" alt="iyzico" height="40" /><br/>
      <sub><strong>iyzico</strong> · Türkiye (#1 TR)</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paytr.svg" alt="PayTR" height="40" /><br/>
      <sub><strong>PayTR</strong> · Türkiye (#2 TR)</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/worldpay.svg" alt="Worldpay" height="40" /><br/>
      <sub><strong>Worldpay</strong> · UK / EU / Global</sub>
    </td>
  </tr>
</table>

### Americas (6)

<table align="center">
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paypal.svg" alt="PayPal" height="40" /><br/>
      <sub><strong>PayPal</strong> · US / CA / Global</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/square.svg" alt="Square" height="40" /><br/>
      <sub><strong>Square</strong> · US / CA / UK / AU</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/braintree.svg" alt="Braintree" height="40" /><br/>
      <sub><strong>Braintree</strong> · US / CA / EU / AU</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/mercadopago.svg" alt="Mercado Pago" height="40" /><br/>
      <sub><strong>Mercado Pago</strong> · BR / MX / AR / LatAm</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/authorize_net.svg" alt="Authorize.Net" height="40" /><br/>
      <sub><strong>Authorize.Net</strong> · US / CA / UK / EU</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/dlocal.svg" alt="dLocal" height="40" /><br/>
      <sub><strong>dLocal</strong> · LatAm / Emerging Global</sub>
    </td>
  </tr>
</table>

### Asia & MENA (6)

<table align="center">
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/razorpay.svg" alt="Razorpay" height="40" /><br/>
      <sub><strong>Razorpay</strong> · India / MY / SG</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/alipay_plus.svg" alt="Alipay+" height="40" /><br/>
      <sub><strong>Alipay+</strong> · APAC / CN / SG / JP</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paytabs.svg" alt="PayTabs" height="40" /><br/>
      <sub><strong>PayTabs</strong> · UAE / KSA / MENA</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/xendit.svg" alt="Xendit" height="40" /><br/>
      <sub><strong>Xendit</strong> · ID / PH / MY / TH / VN / SG</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paytm.svg" alt="Paytm" height="40" /><br/>
      <sub><strong>Paytm</strong> · India</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/midtrans.svg" alt="Midtrans" height="40" /><br/>
      <sub><strong>Midtrans</strong> · Indonesia / SEA</sub>
    </td>
  </tr>
</table>

### Africa (6)

<table align="center">
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paystack.svg" alt="Paystack" height="40" /><br/>
      <sub><strong>Paystack</strong> · NG / GH / ZA / KE / CI</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/flutterwave.svg" alt="Flutterwave" height="40" /><br/>
      <sub><strong>Flutterwave</strong> · Pan-Africa</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/payfast.svg" alt="Payfast" height="40" /><br/>
      <sub><strong>Payfast</strong> · South Africa</sub>
    </td>
  </tr>
  <tr>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/paymob.svg" alt="Paymob" height="40" /><br/>
      <sub><strong>Paymob</strong> · EG / UAE / KSA / PK</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/dpo_pay.svg" alt="DPO Pay" height="40" /><br/>
      <sub><strong>DPO Pay</strong> · 20+ African Markets</sub>
    </td>
    <td align="center" width="33%" style="padding:14px 20px;">
      <img src="frontend/public/brand/pos/pesapal.svg" alt="Pesapal" height="40" /><br/>
      <sub><strong>Pesapal</strong> · KE / UG / TZ / East Africa</sub>
    </td>
  </tr>
</table>

- **4-Continent Regional & Global Eligibility Matrix:** Every gateway enforces strict merchant-country and currency gating — e.g., **Türkiye (`TR`)** operators use **iyzico** & **PayTR** (while Stripe/PayPal remain blocked for `TR` legal entities per official provider availability); **Europe** operators connect **Stripe, Adyen, Mollie & Worldpay**; **Americas** operators connect **PayPal, Square, Braintree, Mercado Pago, Authorize.Net & dLocal**; **Asia & MENA** operators connect **Razorpay, Alipay+, PayTabs, Xendit, Paytm & Midtrans**; and **Africa** operators connect **Paystack, Flutterwave, Payfast, Paymob, DPO Pay & Pesapal**.
- **Manual Bank Wire & Extensible Adapter Interfaces:** Optional **Manual Bank Wire / IBAN / SEPA** direct settlement is available globally alongside interface-only extensible adapters (**Checkout.com** & **Direct Bank POS**), which remain hidden until officially verified.
- **Zero-Trust Payment Architecture:** Encrypted secret vault at rest (PBKDF2-HMAC-SHA256 + Encrypt-then-MAC), zero PAN/CVV storage/logging, 9-step sandbox-vs-live setup wizard (`Tested` ≠ `Live Ready`), authoritative server webhook + status verification, idempotent duplicate/out-of-order guards, and concurrent dual-payment overpayment reconciliation.

## What's New in v5.3.0 & v5.4.0 — Grouped Feature Highlights

### 1. Cybersecurity, Brute-Force Defense & Interactive WAF (`v5.4.0`)
- **Admin-Configurable Brute-Force Defense (`backend/bruteforce_engine.py`):** Modern auto-saving toggle switchers with **Auto Protection** or **Custom Rules** (`X` failed attempts in `Y` minutes → WAF CAPTCHA Trap, Temporary IP Block, or Alert Only).
- **Interactive WAF CAPTCHA Wall (`WafChallengeOverlay`):** Confirmed brute-force attacker IPs are trapped behind an OpenIX-themed security verification wall (`HTTP 429 waf_challenge: true`) where bots remain stuck while real users solve a fresh SVG CAPTCHA to continue.
- **Admin Security Center (`/admin/security-center`):** Executive security metrics and live paginated views (`PaginationBar`) tracking attack logs, **Existing vs Non-Existent Account** probing analysis, attacker IP controls (WAF / Block / Unblock), and GeoIP/ASN/ISP telemetry with country flags.
- **Automated ISP Abuse Reporting:** Live RIPEstat ASN, ISP, country, and official `abuse-mailbox` discovery with an editable RFC-style Abuse template, single-page preview, and 1-click or automatic dispatch when confirmed brute-force limits are exceeded.
- **Rich Tabulated User Security Emails:** Corporate HTML security alerts (with IP, country flag, ISP/ASN, browser, and UTC timestamp) for failed password attempts, **20+ brute-force attack warnings**, and password reset requests (*"Was this you?"*).
- **Non-ASCII / Unicode CAPTCHA & `compare_digest` Hardening:** UTF-8 byte-level constant-time comparisons across CAPTCHA, TOTP, and AI/MCP tokens eliminating `HTTP 500` errors on non-ASCII keyboard input, plus ASCII input sanitization and auto-refresh on `CaptchaBox`.

### 2. PeeringDB-Style Member Profiles & Privacy Controls (`v5.3.0`)
- **Privacy-by-Default Contact & Social Switchers:** Granular toggles for NOC email, Peering email, Abuse email, Phone, Website, Looking Glass URL, Primary Email, and Social Media links (`LinkedIn`, `X/Twitter`, `GitHub`, `Telegram`, `Instagram`, `YouTube`, `Discord`) — all **hidden (`false`) by default** and strictly enforced server-side.
- **Public Peering IX Connections Table:** PeeringDB-inspired IXP connections manager where the member's local exchange connection defaults to active/visible (`true`), with per-IX visibility toggles and custom external IXP entries.
- **5-Tab Member Profile Studio (`ProfilePage.jsx`):** Cleanly organized tabs (*General & Corporate*, *Public Card & Contacts*, *Visibility & Privacy*, *Security & Legal*, *Speed Test Nodes*) with modern theme-matched **instant auto-saving toggle switchers**.

### 3. Community Discover Feed, Posts, Media Viewer & 24h Stories (`v5.3.0`)
- **Company Posts (`Duyuru` / `Bilgilendirme`) & Discover (`/discover`):** Authenticated Discover feed with Announcement & Information cards, `discover` (Discover + Profile + `sitemap.xml`) vs `profile_only` (Profile only) visibility rules, Image/GIF/MP4/WEBM uploads with magic-byte checks & HTTP Range streaming, SEO single-post URLs (`/post/:slug`) in `sitemap.xml` & `robots.txt`, and post deletion.
- **Custom Theme-Matched Media Viewer (`MediaViewerModal`):** Lightbox and custom video/GIF player with play/pause, timeline scrubber, mute, loop, fullscreen, and keyboard shortcuts.
- **Member Friendships & Instagram-Style 24h Stories:** Mutual friend requests (send/accept/reject/remove), top Story rings with unseen gradient halos, full-screen segmented progress-bar `StoryViewerModal` (Image/GIF/Video/text), 24-hour expiration, view counters, and delete support.

### 4. Platform i18n & CIS Zero-CVE Runtime (`v5.3.0 – v5.4.0`)
- **30/30 European Language Parity (`3,608` phrases + `130` keys per locale):** Complete translations covering all v5.3.0 & v5.4.0 Community, Profile, Brute-Force, WAF, and Security Center features with zero mojibake.
- **CIS-Hardened Non-Root Container (`UID/GID 10001`):** `node:22-alpine` frontend build, `pip`/`setuptools`/`ensurepip` stripped from final runtime image, and 6/6 green Enterprise Security CI checks (Trivy 0 CVE, Semgrep OWASP 0 findings, Gitleaks 0 secrets, Syft CycloneDX SBOM).

## What's New in v5.2.0 — Multi-Tenant Commerce, 24 Virtual POS Gateways (4 Continents), Auto IX Delivery, +7/+30 Dunning, MCP v2 & Authentic Router/OS Logos

- **Multi-Tenant Store, Quotes, 30-Day Trials & Integer Decimal Billing (Default OFF):** Supports `ix_port`, `ix_vlan`, `capacity_upgrade` (with clear Physical Port Speed vs Service Rate Limit separation — e.g. `60 Gbit/s` service rate limit on 100G optic), and `ip_transit`; `Fixed`, `Quote` (immutable snapshot), `Free` (enforces contract & inventory), and `Trial` (`100 Mbit/s / 30d`, no card, 1 per ASN, clock starts only on delivery); atomic VLAN/IP/port reservation locks; integer minor-unit `Decimal` tax math; distinct **Internal Invoice PDF**, **Payment Receipt PDF**, and **Official e-Document** status.
- **Automated IX VLAN Provisioning, IPv4/IPv6 QA & Deduplicated NOC Tickets:** 5-gate pre-flight verification, config diff + rollback plan, idempotent retry without re-allocating resources, independent IPv4 & IPv6 quality checks with configurable per-PoP thresholds (`Not Configured` when unset), zero-prefix routing policy respect, and strictly **one deduplicated `[SVC-{id}]` NOC ticket** per service.
- **Dry-Run +7d Suspend / +30d Cancel Dunning Engine (Default OFF):** Operator timezone aware, disputed-invoice freeze, authorized deferrals, single-service blast-radius check (never touches shared trunks, other members, physical switch ports, or global BGP), resource-preserving suspend + safe reactivation on payment, immutable accounting ledger, and post-cancel late-payment protection.
- **Opt-In Scoped & Full-Admin MCP Bridge v2 (`/api/v1/mcp/v2` — Default OFF):** Supports `read_only`, `scoped_write`, and `full_admin` (**29 live JSON-RPC tools**) with **mandatory dedicated IP/CIDR allowlists**, Encrypted Managed IX Servers Vault (SSH password/key + router-side IP firewall recommendation), **Multi-MCP Shared Operational Data Pool, Auto/Manual Agent Callsigns, Inter-Agent Message Bus & Atomic Resource Locks** so **Antigravity, Codex, Claude Code, NVIDIA, DeepSeek, and Ollama** cooperate safely without collisions, plus ready-to-copy client profiles, bridge heartbeat alerts, and redacted Debug Mode.
- **Authentic Router / OS Brand Logos (`/members`, `/peering-matrix`, `/lg`):** Crisp, unmistakable vector brand marks for **Linux (Tux Penguin)**, **Ubuntu**, **Debian**, **FreeBSD**, **OPNsense**, **pfSense**, **Rocky Linux**, **AlmaLinux**, **Alpine**, **MikroTik**, **Cisco (9-bar Golden Gate)**, **Juniper**, **Arista**, **Huawei (8-petal fan)**, **Proxmox VE**, **Fortinet**, **Ubiquiti**, **NVIDIA**, and more.
- **30/30 European Language CI Parity:** Automated `scripts/check_i18n_completeness.py` + GitHub Actions CI verifying **2,036 keys/locale** (`0` missing, `0` empty, `0` mojibake across all 30 European languages). Full architecture, operator/member runbook, and 20-suite test report in [`docs/COMMERCE_ARCHITECTURE_AND_PLAN.md`](docs/COMMERCE_ARCHITECTURE_AND_PLAN.md), [`docs/COMMERCE_OPERATOR_AND_MEMBER_GUIDE.md`](docs/COMMERCE_OPERATOR_AND_MEMBER_GUIDE.md), and [`docs/COMMERCE_TEST_AND_ROLLOUT_REPORT.md`](docs/COMMERCE_TEST_AND_ROLLOUT_REPORT.md).

## What's New in v5.0.0 & v5.1.0 — Surpassing Legacy IXP Manager & Alice-LG

- **Alice-LG / Birdseye-Grade Route Server Looking Glass (`/lg`, `/lg/:router`):** Multi-RS router selector (`RS1 IPv4/IPv6`, `RS2 IPv4/IPv6`, `RIPE NCC Global RIS`), live BGP neighbor/protocol tables with **Automatic Router / OS Vendor Fingerprinting** (22 emblems: MikroTik, Proxmox, Ubuntu, Debian, Cisco, Juniper, Arista, Huawei, VyOS, etc.) & MANRS badges, clickable **Accepted / Filtered / All** route inspection, **Euro-IX RFC 8092 Large BGP Community Decoder** with `1101:1–15` Reject Reason banners, cross-RS search, and a **5-Vendor Interactive BGP Communities & RTBH (RFC 7999) Config Builder** (`BIRD 2`, `FRR`, `MikroTik`, `Cisco IOS-XR`, `Juniper Junos`).
- **4-Tier Carrier Statistics Hub (`/statistics/{ixp,infrastructure,vlan,location,member}`):** Simultaneous **2×2 Day / Week / Month / Year** traffic graphs, `Bits (bps) | Packets (pps) | Errors (err/s)`, `All | IPv4 | IPv6` filtering, dual **95th Percentile In & Out** reference lines, capacity utilization, and 1-click **CSV & HiDPI PNG export**.
- **Admin-Toggleable RIPEstat Intelligence Suite (10 Official RIPE NCC Modules — DEFAULT OFF):** `AS Overview`, `Announced Prefixes`, `ASN Neighbours`, `BGP / IRR / RPKI Hijack Auditor`, `RIS Looking Glass`, `Routing Status`, `BGP Updates`, `RPKI History`, `Abuse & Geolocation`, and `RIPE Atlas & Country Stats` backed by a **2-tier L1 LRU + SQLite persistent cache**. Strictly disabled by default for zero UI clutter until an admin enables individual modules.
- **18-Point IXP Readiness & Health Check + Grade (A+–F) + A–Z Operator Guide (`/health-check` & `/admin/health-check`):** Live external verification of **MANRS**, **PeeringDB API**, **Euro-IX IXPDB**, **IX-F v1.0 schema compliance**, **AS112 Reverse-DNS Sinkhole**, redundant RS1/RS2, RPKI/IRR hygiene, IPv6 adoption, active member count, switch telemetry, DNS SPF/DMARC, and HTTPS/TLS — complete with expandable Markdown explanations and an admin-only **A–Z Operator Setup Manual** across all 30 European languages.
- **Automated Letter of Authorization (LOA) PDF Generator & Patch Panel CRUD:** 1-click ReportLab Unicode PDF LOA issuance with embedded verification QR code directly from Patch Panels and Member Detail (`/customer/detail/:id`).
- **Closed-Registration Active-Member Auth (`as{asn}`) & Interactive Notification Center:** Support for invite-only / active IX port & transit member sign-in via PeeringDB OAuth2 OR auto-generated `as{asn}` username/email + password (with 1-click admin credential provisioning), plus clickable Notification Detail Modals with direct deep-links (`Go to Related Page`) and individual/bulk delete.
- **100/100 Grade-A PageSpeed & 4/4 Agentic Browsing (`/.well-known/ard.json`):** Zero render-blocking CSS (inline critical stylesheet), official **ARD v0.91 manifest (`/.well-known/ard.json` + `Agentmap:` + `Link: rel="ard"`)**, WCAG AA contrast & 28px+ touch targets, HSTS/COOP/CSP security headers, `/llms.txt`, `/llms-full.txt`, `/.well-known/agent-card.json`, and 30-language `/sitemap.xml`.

## Why Choose OpenIX as Your Open Source IXP Manager?

Network operators searching for an **open source IXP manager** or a modern alternative to legacy PHP-based **IXP Manager** platforms deserve fast, secure, single-container infrastructure software. **OpenIX** replaces brittle multi-service PHP/Laravel/MRTG monoliths with a unified, container-native **React 18 + FastAPI** architecture that deploys in under 2 minutes with a guided Setup Wizard, strict **PeeringDB OAuth2** verified onboarding, real-time switch polling (MikroTik RouterOS SSH/REST & SNMP v2c), **BGP Route Server configuration (BIRD / FRR / OpenBGPD)**, **Euro-IX IX-F v1.0** export feeds, and **MANRS** routing security verification.

### Core Capabilities at a Glance

| Category | Built-In OpenIX v5.2 Capabilities |
| :--- | :--- |
| **Visual Page Builder & 4 Themes** | Elementor-style 3-pane Kanban drag-and-drop builder, 4 distinct Homepage Theme Models (*Editorial Slider, Swiss Enterprise, Bento Modern, Minimal Carrier*), custom `/p/:slug` pages, dynamic Mega-Menu & Footer designer, Light/Dark mode, and full 30-language i18n. |
| **Speed Test & ASN Nodes** | Wire-speed multi-stream Download/Upload, RFC 3550 Jitter, Min/Avg/Median/P95/P99 RTT, Packet Loss, Loaded Latency & **Bufferbloat Grading (A+–D)**, MikroTik RouterOS `/ping` & `/tool bandwidth-test` probes, plus a **1-Line Bash Agent** allowing verified ASN members to host their own Speed Test VPS nodes. |
| **Global PDF Contracts Studio** | Auto-populated multi-page ReportLab **Interconnection Agreement PDFs** (13 global clauses + Annex A: Parties, Technical Parameters & Dual Signatures + Annex B: Cryptographic Signature Certificate), 26 dynamic `{variable}` pills, Theme-Matched or Classic Legal PDF styles, **EU eIDAS & Türkiye 5070 PAdES cryptographic signing**, member signed PDF upload with automatic QES/e-İmza verification, and Admin **Approve & Activate IX Port** workflow. |
| **104-Model AI & MCP Orchestrator** | Preloaded December 2026 104-model catalog (**Groq default `qwen/qwen3.8-27b`**, Google Gemini, DeepSeek, OpenAI ChatGPT, NVIDIA Build, Ollama Local & Cloud) with Free/Paid/Local/Trial badges, redundant failover providers, **atomic ticket collision locks**, per-customer persistent memory, **Multi-Agent Debate**, **MCP JSON-RPC 2.0 (`/api/v1/mcp`)** with ready-to-copy prompts for **Antigravity, Claude, Codex & DeepSeek**, and automated port delivery emails with initial Ping/Jitter tables. |
| **Public Member Network Cards** | Customizable `/u/:slug` operator showcase cards with **PNG/JPG/WEBP/GIF/MP4** cover banners, separate Light & Dark company logos, MANRS shimmer badges, live traffic metrics, and **10 granular visibility switchers**. |
| **Zero-Spoofing Security & Trust Center** | Public **`/security` Cybersecurity & Trust Center** (`GET /api/v1/public/security-trust`), 9-scanner CI security pipeline (0 CVEs, 0 secrets, EU CRA CycloneDX SBOM), self-healing **`scripts/openix_cve_autofixer.py`** (automated patch + 27-test/Vite verification + automatic rollback), mandatory **PeeringDB OAuth2** onboarding, **WHOIS/RDAP 6-Digit Email OTP**, **TOTP + Email 2FA**, adaptive flood CAPTCHA, and strict **Monitoring Ownership Isolation**. |
| **Modular Packages & Auto-Updater** | GitHub Releases version checker with Admin top notification banner, English release changelog viewer, Auto-Update toggle, and 6 toggleable **Modular Feature Packages**. |

### EU eIDAS & Türkiye 5070 Cryptographic Digital Signature (PAdES)

OpenIX embeds standards-compliant **European (EU eIDAS Regulation No. 910/2014)**, **Türkiye (Electronic Signature Law No. 5070 / BTK ESHS)**, and **International (UNCITRAL MLEC)** cryptographic PDF signing directly into the Interconnection Agreements workflow:

- **Real ISO 32000-2 / ETSI CAdES Detached PAdES Signatures:** Agreements are sealed with authentic cryptographic `/ByteRange` + `/ETSI.CAdES.detached` PDF signatures that validate in Adobe Acrobat, Foxit, and OpenIX's built-in tamper-detecting PDF verifier (`POST /api/v1/contracts/verify-pdf`).
- **In-Browser Signature Pad + Annex B Audit Certificate + QR Verification:** Participants can draw or type their authorized signature in the browser to generate a sealed agreement with an **Annex B Digital Signature Certificate** (SHA-256 document digest, UTC timestamp, legal framework metadata) and a scannable QR code backed by a privacy-preserving public verification endpoint (`GET /api/v1/contracts/verify/{signature_uid}` — never leaks signer email or IP).
- **One-Time In-Memory `.p12` / `.pfx` Certificate Signing:** Members with their own X.509 signing certificate can cryptographically sign agreements directly via `POST /api/v1/contracts/sign-with-p12`. The `.p12`/`.pfx` bundle and passphrase are processed strictly in RAM and discarded immediately — **zero member private keys or `.p12` files are ever written to disk**.
- **Automatic QES / e-İmza Verification (EU QTSPs & Turkish BTK ESHS):** Externally signed PDFs uploaded via `POST /api/v1/contracts/submit` are automatically inspected for embedded PAdES/CAdES integrity and recognized Trust Service Providers including **e-Tuğra**, **E-Güven**, **TürkTrust**, **Kamu SM**, **D-Trust**, **SwissSign**, **InfoCert**, **BankID**, and **Smart-ID**.
- **Zero Bundled Certificates or Signatures:** Clean installations ship with **no preloaded certificates, private keys, or signature images** (`has_operator_p12 = false`). Exchange operators optionally upload their own `.p12` signing certificate in **Admin → Contracts Studio**, where the passphrase is encrypted at rest and never exposed in API responses or plaintext database settings.

---

## Visual Walkthrough (Light & Dark Mode)

> All screenshots below are captured from a clean OpenIX v5.2 instance using RFC 5398 documentation ASNs (`AS64512`–`AS64518`) and RFC 5737 documentation prefixes (`192.0.2.0/24`, `2001:db8::/64`).

### 1. Public Homepage — 4 Built-In Theme Models & Dark Mode
| Editorial Slider (Light) | Editorial Slider (Dark) |
| :---: | :---: |
| ![Editorial Light](docs/screenshots/03-homepage-editorial-light.png) | ![Editorial Dark](docs/screenshots/03-homepage-editorial-dark.png) |

| Swiss Corporate Grid | Bento Modern Showcase | Minimal Carrier Dark |
| :---: | :---: | :---: |
| ![Swiss Enterprise](docs/screenshots/04-homepage-swiss-light.png) | ![Bento Modern](docs/screenshots/04-homepage-bento-light.png) | ![Minimal Carrier](docs/screenshots/04-homepage-minimal-dark.png) |

---

### 2. Guided Setup Wizard & Illustrated PeeringDB OAuth2 Setup Guide
| Setup Wizard (Light) | PeeringDB OAuth2 Illustrated Guide |
| :---: | :---: |
| ![Setup Wizard](docs/screenshots/01-setup-wizard-light.png) | ![PeeringDB Guide](docs/screenshots/02-setup-peeringdb-guide-light.png) |

| Member Sign-In (PeeringDB OAuth2 · Light) | Member Sign-In (PeeringDB OAuth2 · Dark) |
| :---: | :---: |
| ![Login Light](docs/screenshots/05-login-peeringdb-light.png) | ![Login Dark](docs/screenshots/05-login-peeringdb-dark.png) |

---

### 3. Member Portal — Dashboard, Peering Matrix & Speed Test
| Operator Dashboard (Light) | Operator Dashboard (Dark) |
| :---: | :---: |
| ![Member Dashboard Light](docs/screenshots/06-member-dashboard-light.png) | ![Member Dashboard Dark](docs/screenshots/06-member-dashboard-dark.png) |

| Interactive Peering Matrix (Light) | Speed Test & Router Probe (Dark) |
| :---: | :---: |
| ![Peering Matrix](docs/screenshots/07-member-peering-matrix-light.png) | ![Speed Test Dark](docs/screenshots/08-member-speedtest-dark.png) |

---

### 4. Public Member Network Cards, Profile Studio, PDF Contracts & Support Tickets
| Public Member Network Card (Light) | Public Member Network Card (Dark) |
| :---: | :---: |
| ![Public Card Light](docs/screenshots/10-member-public-card-light.png) | ![Public Card Dark](docs/screenshots/10-member-public-card-dark.png) |

| Member Profile Studio (Light/Dark Logos, Cover, WHOIS ASN, 1-Line SpeedTest Node) | Member Interconnection Agreement PDF Portal |
| :---: | :---: |
| ![Profile Studio](docs/screenshots/09-member-profile-studio-light.png) | ![Member Contracts](docs/screenshots/11-member-contracts-pdf-light.png) |

| Live NOC Tickets with PNG/PDF Attachments (Light) | Live NOC Tickets with PNG/PDF Attachments (Dark) |
| :---: | :---: |
| ![Tickets Light](docs/screenshots/12-member-tickets-attachments-light.png) | ![Tickets Dark](docs/screenshots/12-member-tickets-attachments-dark.png) |

---

### 5. Dedicated Admin Control Plane — Page Builder, Contracts Studio, AI/MCP & Updater
| Admin Overview (Dark) | Visual Page Builder Studio (Light) |
| :---: | :---: |
| ![Admin Overview Dark](docs/screenshots/13-admin-overview-dark.png) | ![Page Builder Light](docs/screenshots/14-admin-page-builder-light.png) |

| Interconnection Agreements & PDF Contract Studio | Switches, Ports & Hardware Telemetry |
| :---: | :---: |
| ![Admin Contracts](docs/screenshots/16-admin-contracts-studio-light.png) | ![Admin Switches](docs/screenshots/15-admin-switches-ports-dark.png) |

| 104-Model AI Orchestrator Studio (Dark) | Native MCP JSON-RPC 2.0 & AI Prompts (Dark) |
| :---: | :---: |
| ![AI MCP Studio Dark](docs/screenshots/17-admin-ai-mcp-studio-dark.png) | ![MCP Prompts Dark](docs/screenshots/17b-admin-ai-mcp-prompts-dark.png) |

| System Updates & 8 Modular Feature Packages (Light) | Admin Speed Test & Node Fleet (Light) |
| :---: | :---: |
| ![Updates & Packages](docs/screenshots/18-admin-updates-packages-light.png) | ![Admin Speed Test](docs/screenshots/19-admin-settings-speedtest-light.png) |

---

### 6. v5.0 & v5.1 Carrier-Grade Operations — Looking Glass, 4-Tier Statistics, RIPEstat & IXP Health Check
| Route Server Looking Glass (Alice-LG / Birdseye · Dark) | 4-Tier Carrier Statistics Hub (2×2 Graphs · Dark) |
| :---: | :---: |
| ![Route Server LG Dark](docs/screenshots/21-lg-route-server-dark.png) | ![4-Tier Statistics Dark](docs/screenshots/22-statistics-4tier-dark.png) |

| 5-Vendor BGP Communities & RTBH Builder (Dark) | Admin RIPEstat Intelligence (10 Modules · Default OFF · Dark) |
| :---: | :---: |
| ![BGP Communities Builder Dark](docs/screenshots/23-communities-rtbh-dark.png) | ![Admin RIPEstat Dark](docs/screenshots/24-admin-ripestat-dark.png) |

| 18-Point IXP Health Check & Grade A+–F + A–Z Guide (Light) | Rich Tabbed Member Detail & LOA PDF (Dark) |
| :---: | :---: |
| ![IXP Health Check Light](docs/screenshots/25-admin-health-check-light.png) | ![Member Detail v5 Dark](docs/screenshots/26-member-detail-v5-dark.png) |

---

### 7. v5.2 Multi-Tenant Commerce, 24 Virtual POS Gateways (4 Continents), +7/+30 Dunning, MCP v2 & Authentic Router/OS Logos
| 9-Step Virtual POS & Payment Setup Wizard (Dark) | Authentic Linux / MikroTik / Cisco / Juniper / Arista / Huawei Logos (Dark) |
| :---: | :---: |
| ![Admin Payment Wizard Dark](docs/screenshots/27-admin-commerce-wizard-dark.png) | ![Authentic Router Logos Dark](docs/screenshots/31-members-authentic-router-logos-dark.png) |

| Unified Member Store, Invoices & Port Provisioning (Dark) | +7d/+30d Dunning Dry-Run & Opt-In MCP Bridge v2 (Light) |
| :---: | :---: |
| ![Member Commerce Store Dark](docs/screenshots/30-member-store-dark.png) | ![Admin Dunning & MCP Light](docs/screenshots/28-admin-commerce-dunning-light.png) |

---

## OpenIX vs. Legacy IXP Manager — Feature Comparison

| Capability | OpenIX v5.2 (Open Source IXP Manager) | Legacy IXP Manager |
| :--- | :---: | :---: |
| **Stack & Architecture** | React 18 SPA + FastAPI (Single Container) | PHP / Laravel + MySQL + MRTG/RRD |
| **1-Command Docker / Podman Setup Wizard** | Yes (Interactive Wizard + Custom Port) | Manual Ansible / Multi-Service Config |
| **Route Server Looking Glass + RFC 8092 Community Decoder + 5-Vendor RTBH Builder** | Yes (Multi-RS, Accepted/Filtered, Reject Reasons, Router Vendor Badges) | Separate Birdseye Add-On Only |
| **4-Tier Statistics (IXP / Switch / VLAN / Facility / Member, 2×2 Day–Year, CSV/PNG)** | Yes (Bits/Packets/Errors, Dual 95th Pct In & Out) | Separate Grapher / MRTG Setup |
| **18-Point IXP Health Check (MANRS, PeeringDB, Euro-IX, AS112, DNS) + Grade + A–Z Guide** | Yes (Live External API/DNS Audit + 30-Lang Guide) | None |
| **Admin-Toggleable RIPEstat Intelligence Suite (10 Official RIPE NCC Modules)** | Yes (2-Tier Cache, Hijack/IRR Auditor, Default OFF) | None |
| **Automated LOA PDF Generator & Interconnection Agreements** | Yes (ReportLab DejaVu UTF-8 + QR Verification + Approval) | Manual External Process |
| **Automatic Peer Router / OS Vendor Fingerprinting (22 Emblems)** | Yes (ARP/LLDP/MNDP + IEEE OUI: Proxmox, MikroTik, Cisco, Ubuntu...) | None |
| **Visual Drag-and-Drop Page Builder + 4 Themes + 30 European Languages** | Yes (3-Pane Kanban + Dark/Light + Persistent Flag Picker) | English Only / Light Only |
| **Built-In 1 Gbps Speed Test + Live Route Map + 1-Line VPS Agent** | Yes (30s, Bufferbloat, Auto NIC Uplink, RouterOS) | None |
| **Multi-Agent AI (104 Models) & MCP JSON-RPC 2.0** | Yes (Groq Default, Failover, Locks, Debate, MCP) | None |
| **Grade-A PageSpeed & 4/4 Agentic Browsing (`/.well-known/ard.json`, `/llms.txt`)** | Yes (Inline Critical CSS, SSR Boot, ARD v0.91, JSON-LD) | None |
| **PeeringDB OAuth2 + Closed-Reg Active-Member `as{asn}` Login + WHOIS OTP** | Yes (Mandatory Verified Onboarding + 1-Click ASN Login) | Partial |
| **Interactive Notification Center (Detail Modal, Deep-Link, Delete) & Public Cards** | Yes (`/u/:slug` GIF/MP4 + Switchers + Clickable Alerts) | Static Member Table |
| **Euro-IX IX-F v1.0 Export, RPKI ROA & MANRS Badges** | Yes (`/ixf-members.json`, ASN Audit & Live MANRS) | Yes |

---

## Migrating from Legacy IXP Manager

Switching an existing Internet Exchange from legacy **IXP Manager** to **OpenIX** takes minutes:
1. Deploy OpenIX with the single Docker/Podman command below and complete `/setup`.
2. Open **Admin → Members & ASN → Import** and import your existing exchange directory directly from **Euro-IX IX-F JSON** (`/ixf-members.json`) or **PeeringDB IX ID** in one click.
3. Connect your switches (SNMP v2c or MikroTik RouterOS SSH/REST) and enable **PeeringDB OAuth2** so existing peers can sign in immediately with zero manual password resets.
4. Point Euro-IX IXPDB to your new `/ixf-members.json` endpoint — OpenIX outputs strict **IX-F Member Export Schema v1.0**.

---

## System Requirements & Supported Operating Systems

OpenIX is packaged as a lightweight, zero-legacy container (**React 18 + FastAPI + SQLite WAL**) and runs smoothly on any modern Linux server, virtual machine, or bare-metal IXP management node (`x86_64 / amd64` and `ARM64 / aarch64`).

<p align="center">
  <img src="https://img.shields.io/badge/Ubuntu-22.04%20%2F%2024.04%20LTS-E95420?style=for-the-badge&logo=ubuntu&logoColor=white" alt="Ubuntu 22.04 / 24.04 LTS" />
  <img src="https://img.shields.io/badge/Debian-11%20%2F%2012%20%2F%2013-A81D33?style=for-the-badge&logo=debian&logoColor=white" alt="Debian 11 / 12 / 13" />
  <img src="https://img.shields.io/badge/Rocky%20Linux-9%2B-10B981?style=for-the-badge&logo=rockylinux&logoColor=white" alt="Rocky Linux 9+" />
  <img src="https://img.shields.io/badge/AlmaLinux-9%2B-0F4266?style=for-the-badge&logo=almalinux&logoColor=white" alt="AlmaLinux 9+" />
  <img src="https://img.shields.io/badge/RHEL-9%2B-EE0000?style=for-the-badge&logo=redhat&logoColor=white" alt="Red Hat Enterprise Linux 9+" />
  <img src="https://img.shields.io/badge/Fedora%20Server-40%2B-51A2DA?style=for-the-badge&logo=fedora&logoColor=white" alt="Fedora Server 40+" />
  <img src="https://img.shields.io/badge/Alpine%20Linux-3.19%2B-0D597F?style=for-the-badge&logo=alpinelinux&logoColor=white" alt="Alpine Linux 3.19+" />
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Docker-24%2B-2496ED?style=flat-square&logo=docker&logoColor=white" alt="Docker 24+" />
  <img src="https://img.shields.io/badge/Podman-4.5%2B-892CA0?style=flat-square&logo=podman&logoColor=white" alt="Podman 4.5+" />
  <img src="https://img.shields.io/badge/NGINX-Reverse%20Proxy-009639?style=flat-square&logo=nginx&logoColor=white" alt="NGINX" />
  <img src="https://img.shields.io/badge/Caddy-Auto%20HTTPS-1F88C0?style=flat-square&logo=caddy&logoColor=white" alt="Caddy" />
  <img src="https://img.shields.io/badge/LiteSpeed-HTTP%2F3-2563EB?style=flat-square&logo=litespeed&logoColor=white" alt="LiteSpeed" />
  <img src="https://img.shields.io/badge/MikroTik-RouterOS%20v7-293239?style=flat-square&logo=mikrotik&logoColor=white" alt="MikroTik RouterOS" />
  <img src="https://img.shields.io/badge/Python-3.12-3776AB?style=flat-square&logo=python&logoColor=white" alt="Python 3.12" />
  <img src="https://img.shields.io/badge/Node.js-20%20LTS-339933?style=flat-square&logo=nodedotjs&logoColor=white" alt="Node.js 20 LTS" />
</p>

| Component | Minimum (Small / Regional IXP, < 50 ASNs) | Recommended (Production IXP, 50–500+ ASNs) | Speed Test VPS Agent Node |
| :--- | :--- | :--- | :--- |
| **Operating System** | Ubuntu 22.04+, Debian 12+, Rocky/AlmaLinux 9+ | Ubuntu 24.04 LTS / Debian 12 / AlmaLinux 9 | Any Linux with `systemd` + Python 3.8+ |
| **CPU** | 2 vCPU (`amd64` / `arm64`) | 4+ vCPU (`amd64` / `arm64`) | 2 vCPU (4+ for 10 Gbps streams) |
| **Memory (RAM)** | 2 GB RAM (4 GB during initial Vite build) | 4–8 GB RAM | 512 MB – 1 GB RAM |
| **Storage (SSD/NVMe)** | 10 GB free disk space | 40+ GB NVMe SSD (logs, traffic history, signed PDFs) | 2 GB free disk space |
| **Network Uplink** | 1 Gbps Ethernet (`eth0` / `ens*`) | 10 Gbps Ethernet (ideal for 1000/1000 Mbps Speed Test) | 1 Gbps – 10 Gbps (auto-detected via NIC) |
| **Container Runtime** | Docker 24+ or Podman 4.5+ | Docker 26+ or Podman 5+ | None required (native Python 3 systemd service) |
| **Required Ports** | `80/tcp`, `443/tcp` (via Reverse Proxy → `8080/tcp`) | `80/tcp`, `443/tcp` (HTTP/2 & HTTP/3 + WebSocket) | Custom TCP port (default `8099/tcp`, auto-opened) |
| **Switch Telemetry** | SNMP v2c (`161/udp`) or MikroTik SSH/REST (`22/tcp`) | Redundant Route Server (BIRD / FRR) + SNMP / SSH | Outbound HTTPS (`443/tcp`) for heartbeat |

---

## Quick Start (1-Command Docker / Podman Deployment)

```bash
git clone https://github.com/openix-platform/OpenIX.git
cd OpenIX

# Build & run on your preferred host port (default 8080)
docker build -t openix:v5.2.0 .
docker run -d \
  --name openix \
  --restart unless-stopped \
  -p 8080:8080 \
  -v openix_data:/data \
  -e OPENIX_JWT_SECRET="$(openssl rand -hex 32)" \
  openix:v5.2.0
```

Then open `http://<your-server-ip>:8080/setup` to complete the guided installation wizard (including PeeringDB OAuth2 credentials, Exchange Legal Info for PDF Agreements, and Theme selection).

> **Note:** On first boot, OpenIX ships with clean generic defaults (`OpenIX`, `noc@yourmail.com`, `abuse@yourmail.com`), zero hardcoded third-party exchange data, and a clean global datacenter slider.

---

## Connecting External AI Agents via MCP (Model Context Protocol)

OpenIX exposes a native **MCP JSON-RPC 2.0** endpoint at `POST /api/v1/mcp` secured by an Admin-rotatable `X-MCP-Token` header:

```json
{
  "mcpServers": {
    "openix": {
      "url": "https://your-ixp.example/api/v1/mcp",
      "headers": {
        "X-MCP-Token": "oix_mcp_YOUR_ROTATED_TOKEN"
      }
    }
  }
}
```

Ready-to-copy prompts for **Antigravity, Claude, Codex, and DeepSeek** are built directly into **Admin → AI & MCP Studio → MCP Server & AI Prompts**.

---

## Hosting a Distributed ASN Speed Test Node (1-Line Bash)

Verified ASN operators can navigate to **Profile → Host Your Own ASN Speed Test Node**, register their Linux VPS host/port, and execute the generated 1-line command:

```bash
curl -fsSL 'https://your-ixp.example/api/v1/speedtest/agent-install.sh?token=<NODE_TOKEN>' | sudo bash
```

The installer configures a zero-dependency multi-threaded Python 3 systemd service (`openix-speedtest-agent.service`) with automatic CORS headers and 45-second live heartbeats back to the exchange.

---

## Documentation Suite

| Guide | Description |
| :--- | :--- |
| [**Installation & Production Deployment**](docs/INSTALLATION.md) | 1-command Docker/Podman deploy, Nginx/LiteSpeed HTTPS & WebSocket reverse proxy, PeeringDB OAuth2, Switches (MikroTik/SNMP), SMTP/SES, and zero-downtime upgrades. |
| [**Visual Feature Walkthrough (39 Light & Dark Screenshots)**](docs/FEATURES_AND_WALKTHROUGH.md) | Step-by-step illustrated tour of all 4 Homepage Themes, Page Builder, Member Portal, Speed Test, Public Member Cards, PDF Contracts, AI/MCP Studio, and Auto-Updater. |
| [**API, Euro-IX IX-F, Speed Test & MCP Guide**](docs/API_AND_MCP.md) | Euro-IX IX-F v1.0 feeds, native MCP JSON-RPC 2.0 server for Antigravity/Claude/Codex/DeepSeek, 104-model 2026 catalog, and 1-line bash member Speed Test VPS agent. |
| [**Global Interconnection Agreements & Governance**](docs/CONTRACTS_AND_GOVERNANCE.md) | Automated ReportLab legal PDF generation (13 clauses + Annex A), 26 dynamic variables, WHOIS 6-digit ASN OTP, and strict monitoring ownership isolation. |
| [**Cybersecurity & CVE Audit Report (9 Scanners · 0 CVEs)**](docs/SECURITY_AUDIT_REPORT.md) | Full 9-scanner CI matrix (`CodeQL`, `OpenSSF Scorecard v2.6`, `Aqua Trivy`, `Semgrep`, `Gitleaks`, `pip-audit`, `npm audit`, `Bandit`, `CycloneDX SBOM`), 24 Virtual POS cryptographic audit, public `/security` Trust Center, and `scripts/openix_cve_autofixer.py` rollback workflow. |
| [**Global IXP Community Announcement**](docs/GLOBAL_IXP_ANNOUNCEMENT.md) | Ready-to-share introduction copy for Euro-IX, PeeringDB, and global peering communities. |

---

## Frequently Asked Questions (FAQ)

**Is OpenIX a free open source IXP manager?**
Yes. OpenIX is 100% free and open-source under the **GNU General Public License v3.0 (GPL-3.0)** with zero commercial paywalls, enterprise lock-in, or per-member licensing fees.

**Does OpenIX support Euro-IX IX-F JSON v1.0, PeeringDB, RPKI, and MANRS?**
Yes. OpenIX publishes a compliant `/ixf-members.json` feed, supports mandatory PeeringDB OAuth2 onboarding, validates every connected ASN's announced prefixes via live RPKI ROA audits, and automatically verifies MANRS participant badges.

**Can OpenIX replace legacy PHP IXP Manager installations?**
Yes. OpenIX provides member management, switch & port telemetry (SNMP & MikroTik RouterOS), patch panels, facilities, VLANs, BGP Route Server configuration generation, Peering Matrix, BGP Looking Glass, and traffic graphs — plus modern additions like a Visual Page Builder, 1 Gbps Speed Test with Live Route Map, PDF Interconnection Agreements, 30 European languages, and MCP AI automation.

---

## Contributing & Security

- Read [CONTRIBUTING.md](CONTRIBUTING.md) to submit pull requests, translations, or new switch drivers.
- Inspect the live **`/security` Cybersecurity & Trust Center** (`GET /api/v1/public/security-trust`) and full [Cybersecurity & CVE Audit Report](docs/SECURITY_AUDIT_REPORT.md) covering all 9 enterprise scanners and `scripts/openix_cve_autofixer.py` automated remediation + rollback.
- Report security vulnerabilities responsibly via [SECURITY.md](SECURITY.md).

---

## License

Released under the **[GNU General Public License v3.0 (GPL-3.0)](LICENSE)** — free and open-source software for the global peering and Internet Exchange community, protecting open contributions and requiring derivative exchanges to remain open-source.
