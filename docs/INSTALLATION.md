# OpenIX v4.0 — Complete Installation & Production Deployment Guide

This guide covers deploying **OpenIX v4.0** in production using Docker or Podman, configuring HTTPS reverse proxies, completing the guided Setup Wizard, connecting **PeeringDB OAuth2**, configuring outbound SMTP/MailTransit/SES, and connecting real switches (MikroTik RouterOS & SNMP v2c).

---

## 1. System Requirements

- **OS:** Linux (Ubuntu 22.04/24.04, Debian 12, Rocky/AlmaLinux 9)
- **Container Engine:** Docker 24+ or Podman 4+
- **Hardware:** Minimum 2 vCPU, 2 GB RAM, 10 GB SSD (4 vCPU / 4 GB RAM recommended for 100+ members & high-throughput Speed Test)
- **Network:** Public IPv4/IPv6 with HTTPS reverse proxy (Nginx, Caddy, Traefik, or OpenLiteSpeed)

---

## 2. One-Command Container Deployment (Custom Port Supported)

```bash
git clone https://github.com/openix-platform/OpenIX.git
cd OpenIX

# Build the unified React + FastAPI + ReportLab image
docker build -t openix:v4.0 .

# Launch on your chosen port (example: 8080) with persistent /data volume
docker run -d \
  --name openix \
  --restart unless-stopped \
  -p 8080:8080 \
  -v openix_data:/data \
  -e OPENIX_JWT_SECRET="$(openssl rand -hex 32)" \
  openix:v4.0
```

Verify the container is healthy:
```bash
curl -s http://127.0.0.1:8080/api/v1/health
# Expected: {"ok":true,"service":"openix","version":"4.0.0","mode":"real-production"}
```

---

## 3. HTTPS Reverse Proxy (Nginx Example with WebSockets & Speed Test Streaming)

```nginx
server {
    listen 443 ssl http2;
    server_name exchange.example.net;

    ssl_certificate     /etc/letsencrypt/live/exchange.example.net/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/exchange.example.net/privkey.pem;

    client_max_body_size 150M;

    location / {
        proxy_pass http://127.0.0.1:8080;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection "upgrade";
        proxy_buffering off;
        proxy_request_buffering off;
        proxy_read_timeout 120s;
    }
}
```

> **Tip:** `proxy_buffering off;` and `proxy_request_buffering off;` ensure wire-speed accuracy for the built-in **Pro Speed Test** streaming engine and live traffic WebSockets (`/ws/live-traffic`).

---

## 4. First-Time Setup Wizard & Mandatory PeeringDB OAuth2

Open `https://exchange.example.net/setup` in your browser:

![Setup Wizard Light](screenshots/01-setup-wizard-light.png)

1. **Administrator Account & Secret Login Path:** Define your initial superadmin credentials and a custom hidden admin login route (e.g., `/noc-control` instead of `/admin-login`).
2. **Exchange Identity & Peering LAN:** Enter your Exchange Name, Short Name, ASN, Country, City, Peering LAN IPv4/IPv6 prefixes, VLAN ID, and Route Server IPs.
3. **Theme & Appearance:** Choose your default portal layout (Mega-Menu, Sidebar, Topbar, or Compact Rail) and Light/Dark default mode.
4. **Mandatory PeeringDB OAuth2 Setup:**
   - Click **"How to get PeeringDB API Credentials"** inside the Setup Wizard (or visit `/docs/peeringdb-setup`) for the illustrated step-by-step walkthrough:
   - Open `https://www.peeringdb.com/oauth2/applications/` and create a **Confidential / Authorization code** application.
   - Set Redirect URI to: `https://exchange.example.net/api/v1/auth/peeringdb/callback`
   - Paste the **Client ID** and **Client Secret** into the OpenIX Setup Wizard.
5. **Exchange Legal Entity (For Automated PDF Contracts):** Optionally enter your Legal Entity Name, Tax/Registration ID, Registered Address, Authorized Signatory, and Governing Law so auto-populated Interconnection Agreement PDFs work immediately on day 1.

![PeeringDB OAuth2 Illustrated Guide](screenshots/02-setup-peeringdb-guide-light.png)

> Once setup completes, `/setup` is permanently locked and cannot be re-opened by unauthorized visitors.

---

## 5. Connecting Physical Switches (Real Telemetry)

Navigate to **Admin → Switches & Ports** to add your real exchange fabric switches:
- **MikroTik RouterOS (SSH / REST API):** Live interface traffic counters (bps), BGP peer status, active prefix counts, and real Looking Glass queries.
- **SNMP v2c (Arista, Cisco, Juniper, Extreme, Huawei):** Standard `IF-MIB` 64-bit counters (`ifHCInOctets` / `ifHCOutOctets`) polled automatically without external MRTG/RRD scripts.

---

## 6. Outbound Mail, Notifications & 2FA

Navigate to **Admin → Settings → Mail & SMTP** to select one of 5 built-in outbound mail providers:
- **MailTransit API (HTTP Relay)**
- **MailTransit SMTP**
- **Standard SMTP (STARTTLS / SSL)**
- **Google Workspace / Gmail SMTP**
- **Amazon SES**

Outbound email powers:
- WHOIS/RDAP **6-Digit ASN Ownership Verification OTPs**
- **Email 6-Digit 2FA** login codes (alongside Google Authenticator TOTP)
- Bilateral **Peering Request** emails
- **Automated IX Port Delivery** welcome emails with initial Ping/Jitter quality tables
- **Uptime & Broadcast** operator announcements

---

## 7. Upgrading Safely (Zero Data Loss)

All persistent state (`openix.db`, uploaded logos/favicons/covers, signed PDF agreements, ticket attachments) lives in `/data` (`openix_data` volume).

```bash
cd OpenIX
git pull origin main
docker build -t openix:v4.0 .
docker stop openix && docker rm openix
docker run -d --name openix --restart unless-stopped -p 8080:8080 -v openix_data:/data -e OPENIX_JWT_SECRET="<YOUR_EXISTING_SECRET>" openix:v4.0
```

You can also track new releases and toggle **Auto-Update** directly inside **Admin → Updates & Packages**.
