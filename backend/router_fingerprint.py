#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX v5.2.1 — Automatic Peer Router / NIC / Hypervisor Fingerprinting & ASN Country Resolver.

Detects connected IXP peer hardware/software platforms via:
1. IEEE MAC Address OUI prefix database (MikroTik, Cisco, Juniper, Arista, Nokia, Huawei, Brocade,
   Extreme, Fortinet, Ubiquiti, Proxmox VE, VMware ESXi, Xen, HPE, Dell, Supermicro, Intel,
   NVIDIA/Mellanox, Broadcom, Solarflare, Edgecore, FS.com, Alcatel, Ericsson, Netgear, NIC, etc.)
2. Locally-Administered MAC detection (bit 1 of first octet -> `private-localadmin`)
3. MikroTik RouterOS live switch polling (/ip arp print, /ipv6 neighbor print, /ip neighbor print)
4. Cached fallback IEEE OUI lookup (maclookup.app) for unknown hardware OUIs
5. Cached ASN ISO-2 country resolver (RIPEstat RIR / RDAP / PeeringDB)
6. Manual admin/member override support (router_vendor + router_model + country)
"""
from __future__ import annotations

import json
import re
import time
import urllib.request
from typing import Any

# Canonical vendor catalog (synced 1:1 with frontend/public/brand/vendors/*.png & RouterVendorBadge.jsx)
ROUTER_VENDORS: dict[str, dict[str, str]] = {
    "mikrotik": {"label": "MikroTik", "category": "RouterOS"},
    "cisco": {"label": "Cisco", "category": "IOS / IOS-XR / NX-OS"},
    "juniper": {"label": "Juniper Networks", "category": "Junos OS"},
    "arista": {"label": "Arista Networks", "category": "EOS"},
    "nokia": {"label": "Nokia", "category": "SR OS"},
    "huawei": {"label": "Huawei", "category": "VRP"},
    "brocade": {"label": "Brocade", "category": "NetIron / SLX"},
    "extreme": {"label": "Extreme Networks", "category": "ExtremeXOS"},
    "fortinet": {"label": "Fortinet", "category": "FortiOS"},
    "ubnt": {"label": "Ubiquiti", "category": "EdgeOS / UniFi"},
    "proxmox": {"label": "Proxmox VE", "category": "Hypervisor"},
    "vmware": {"label": "VMware ESXi", "category": "Hypervisor"},
    "xen": {"label": "Xen", "category": "Hypervisor"},
    "supermicro": {"label": "Supermicro", "category": "x86 Server"},
    "dell": {"label": "Dell", "category": "OS10 / PowerEdge"},
    "hpe": {"label": "HPE", "category": "Aruba / Comware / ProLiant"},
    "intel": {"label": "Intel NIC", "category": "x86 Network Adapter"},
    "nvidia": {"label": "NVIDIA / Mellanox", "category": "Cumulus / Spectrum"},
    "broadcom": {"label": "Broadcom NIC", "category": "Network Adapter"},
    "solarflare": {"label": "Solarflare / AMD", "category": "Low-Latency NIC"},
    "edgecore": {"label": "Edgecore", "category": "Open Networking"},
    "fs": {"label": "FS.com", "category": "Data Center Switch"},
    "alcatel": {"label": "Alcatel-Lucent", "category": "Service Router"},
    "ericsson": {"label": "Ericsson", "category": "SmartEdge / SSR"},
    "netgear": {"label": "Netgear", "category": "Switch"},
    "nic": {"label": "Generic Hardware NIC", "category": "x86 Network Interface"},
    "private-localadmin": {"label": "Private / Locally Administered", "category": "LAA MAC"},
    "random": {"label": "Random / Unknown Device", "category": "Undetected"},
    "nsa": {"label": "NSA / Custom Appliance", "category": "Appliance"},
    "apple": {"label": "Apple", "category": "Hardware"},
    "microsoft": {"label": "Microsoft", "category": "Hyper-V / Azure"},
    "google": {"label": "Google", "category": "Cloud / Custom"},
    # Software / OS manual overrides
    "ubuntu": {"label": "Ubuntu", "category": "Linux Router"},
    "debian": {"label": "Debian", "category": "Linux Router"},
    "vyos": {"label": "VyOS", "category": "Router OS"},
    "frr": {"label": "FRRouting", "category": "Routing Daemon"},
    "bird": {"label": "BIRD", "category": "Routing Daemon"},
    "kvm": {"label": "KVM / QEMU", "category": "Virtual Router"},
    "linux": {"label": "Linux / x86", "category": "Linux Router"},
    "freebsd": {"label": "FreeBSD", "category": "BSD Router"},
    "opnsense": {"label": "OPNsense", "category": "Firewall / Router"},
    "pfsense": {"label": "pfSense", "category": "Firewall / Router"},
    "rocky": {"label": "Rocky Linux", "category": "Linux Router"},
    "alma": {"label": "AlmaLinux", "category": "Linux Router"},
    "alpine": {"label": "Alpine Linux", "category": "Linux Router"},
}

# Built-in fast IEEE OUI prefix table (uppercase 6-hex OUI -> (vendor_id, default_model))
_OUI_MAP: dict[str, tuple[str, str]] = {
    # Proxmox VE official IEEE OUI
    "BC2411": ("proxmox", "Proxmox VE"),
    # MikroTik RouterOS OUIs
    "000C42": ("mikrotik", "MikroTik RouterOS"),
    "085531": ("mikrotik", "MikroTik RouterOS"),
    "18FD74": ("mikrotik", "MikroTik RouterOS"),
    "2CC81B": ("mikrotik", "MikroTik RouterOS"),
    "488F5A": ("mikrotik", "MikroTik RouterOS"),
    "48A98A": ("mikrotik", "MikroTik RouterOS"),
    "4C5E0C": ("mikrotik", "MikroTik RouterOS"),
    "64D154": ("mikrotik", "MikroTik RouterOS"),
    "6C3B6B": ("mikrotik", "MikroTik RouterOS"),
    "744D28": ("mikrotik", "MikroTik RouterOS"),
    "789A18": ("mikrotik", "MikroTik RouterOS"),
    "B869F4": ("mikrotik", "MikroTik RouterOS"),
    "C4AD34": ("mikrotik", "MikroTik RouterOS"),
    "CC2DE0": ("mikrotik", "MikroTik RouterOS"),
    "D401C3": ("mikrotik", "MikroTik RouterOS"),
    "D4CA6D": ("mikrotik", "MikroTik RouterOS"),
    "DC2C6E": ("mikrotik", "MikroTik RouterOS"),
    "E48D8C": ("mikrotik", "MikroTik RouterOS"),
    "F41E57": ("mikrotik", "MikroTik RouterOS"),
    # QEMU / KVM / Xen / VMware
    "525400": ("kvm", "KVM / QEMU"),
    "00163E": ("xen", "Xen Hypervisor"),
    "000C29": ("vmware", "VMware ESXi"),
    "005056": ("vmware", "VMware ESXi"),
    "000569": ("vmware", "VMware ESXi"),
    "001C14": ("vmware", "VMware ESXi"),
    "00155D": ("microsoft", "Microsoft Hyper-V"),
    # Cisco Systems
    "00000C": ("cisco", "Cisco Router"),
    "001BD5": ("cisco", "Cisco Router"),
    "00260B": ("cisco", "Cisco Router"),
    "58AC78": ("cisco", "Cisco Router"),
    "68CAE4": ("cisco", "Cisco Router"),
    "70CA9B": ("cisco", "Cisco Router"),
    "8478AC": ("cisco", "Cisco Router"),
    "B0AA77": ("cisco", "Cisco Router"),
    "F4CFE2": ("cisco", "Cisco Router"),
    # Juniper Networks
    "000585": ("juniper", "Juniper Junos"),
    "0010DB": ("juniper", "Juniper Junos"),
    "0019E2": ("juniper", "Juniper Junos"),
    "002688": ("juniper", "Juniper Junos"),
    "28C0DA": ("juniper", "Juniper Junos"),
    "3C6104": ("juniper", "Juniper Junos"),
    "54E032": ("juniper", "Juniper Junos"),
    "841888": ("juniper", "Juniper Junos"),
    "AC4BC8": ("juniper", "Juniper Junos"),
    "EC3873": ("juniper", "Juniper Junos"),
    # Arista Networks
    "001C73": ("arista", "Arista EOS"),
    "28993A": ("arista", "Arista EOS"),
    "444CA8": ("arista", "Arista EOS"),
    "7483EF": ("arista", "Arista EOS"),
    "948ED3": ("arista", "Arista EOS"),
    "C4CA2B": ("arista", "Arista EOS"),
    # Huawei
    "00E0FC": ("huawei", "Huawei VRP"),
    "04F938": ("huawei", "Huawei VRP"),
    "286ED4": ("huawei", "Huawei VRP"),
    "4846FB": ("huawei", "Huawei VRP"),
    "707BE8": ("huawei", "Huawei VRP"),
    "ACE215": ("huawei", "Huawei VRP"),
    "E0247F": ("huawei", "Huawei VRP"),
    # Nokia / Alcatel-Lucent
    "00164D": ("nokia", "Nokia SR OS"),
    "0020DA": ("nokia", "Nokia SR OS"),
    "189C5D": ("nokia", "Nokia SR OS"),
    "6854ED": ("nokia", "Nokia SR OS"),
    "D099D5": ("nokia", "Nokia SR OS"),
    "00E0B1": ("alcatel", "Alcatel-Lucent"),
    # Fortinet
    "00090F": ("fortinet", "FortiGate"),
    "085B0E": ("fortinet", "FortiGate"),
    "704CA5": ("fortinet", "FortiGate"),
    "906CAC": ("fortinet", "FortiGate"),
    "E81CBA": ("fortinet", "FortiGate"),
    # Ubiquiti
    "00156D": ("ubnt", "Ubiquiti EdgeRouter"),
    "0418D6": ("ubnt", "Ubiquiti EdgeRouter"),
    "24A43C": ("ubnt", "Ubiquiti EdgeRouter"),
    "44D9E7": ("ubnt", "Ubiquiti EdgeRouter"),
    "687251": ("ubnt", "Ubiquiti EdgeRouter"),
    "7483C2": ("ubnt", "Ubiquiti EdgeRouter"),
    "802AA8": ("ubnt", "Ubiquiti EdgeRouter"),
    "B4FBE4": ("ubnt", "Ubiquiti EdgeRouter"),
    "DC9FDB": ("ubnt", "Ubiquiti EdgeRouter"),
    "F09FC2": ("ubnt", "Ubiquiti EdgeRouter"),
    # Extreme & Brocade
    "000496": ("extreme", "Extreme Networks"),
    "C4F57C": ("extreme", "Extreme Networks"),
    "00E052": ("brocade", "Brocade / Foundry"),
    "00051E": ("brocade", "Brocade"),
    "001BED": ("brocade", "Brocade"),
    "748EF8": ("brocade", "Brocade"),
    # NVIDIA / Mellanox
    "0002C9": ("nvidia", "NVIDIA / Mellanox"),
    "248A07": ("nvidia", "NVIDIA / Mellanox"),
    "506B4B": ("nvidia", "NVIDIA / Mellanox"),
    "98039B": ("nvidia", "NVIDIA / Mellanox"),
    "B8CEF6": ("nvidia", "NVIDIA / Mellanox"),
    "E41D2D": ("nvidia", "NVIDIA / Mellanox"),
    # Intel NICs
    "001B21": ("intel", "Intel NIC"),
    "001517": ("intel", "Intel NIC"),
    "001E67": ("intel", "Intel NIC"),
    "3CFDFE": ("intel", "Intel NIC"),
    "6805CA": ("intel", "Intel NIC"),
    "90E2BA": ("intel", "Intel NIC"),
    "A0369F": ("intel", "Intel NIC"),
    "B49691": ("intel", "Intel NIC"),
    "D4F5EF": ("intel", "Intel NIC"),
    "F8F21E": ("intel", "Intel NIC"),
    # Broadcom, Solarflare, Generic NICs
    "001018": ("broadcom", "Broadcom NIC"),
    "000AF7": ("broadcom", "Broadcom NIC"),
    "B02628": ("broadcom", "Broadcom NIC"),
    "000F53": ("solarflare", "Solarflare NIC"),
    "00E04C": ("nic", "Realtek NIC"),
    "000743": ("nic", "Chelsio NIC"),
    # Supermicro, Dell, HPE, Edgecore, FS, Ericsson, Netgear
    "002590": ("supermicro", "Supermicro"),
    "AC1F6B": ("supermicro", "Supermicro"),
    "3CECEF": ("supermicro", "Supermicro"),
    "001422": ("dell", "Dell PowerEdge / OS10"),
    "D4AE52": ("dell", "Dell PowerEdge / OS10"),
    "F01FAF": ("dell", "Dell PowerEdge / OS10"),
    "001CC4": ("hpe", "HPE"),
    "00237D": ("hpe", "HPE"),
    "3C4A92": ("hpe", "HPE"),
    "9C8E99": ("hpe", "HPE"),
    "D89D67": ("hpe", "HPE"),
    "00E0EC": ("edgecore", "Edgecore"),
    "7072CF": ("edgecore", "Edgecore"),
    "8CEAE7": ("edgecore", "Edgecore"),
    "649D99": ("fs", "FS.com Switch"),
    "0001EC": ("ericsson", "Ericsson"),
    "00095B": ("netgear", "Netgear"),
    "C03F0E": ("netgear", "Netgear"),
}

_ONLINE_OUI_CACHE: dict[str, tuple[float, tuple[str, str]]] = {}
_ASN_COUNTRY_CACHE: dict[int, tuple[float, str]] = {}


def normalize_mac(mac: str) -> str:
    hex_only = re.sub(r"[^0-9A-Fa-f]", "", mac or "").upper()
    if len(hex_only) != 12:
        return ""
    return ":".join(hex_only[i : i + 2] for i in range(0, 12, 2))


_TR_ASCII_MAP = str.maketrans({
    "ç": "c", "Ç": "c",
    "ğ": "g", "Ğ": "g",
    "ı": "i", "İ": "i",
    "ö": "o", "Ö": "o",
    "ş": "s", "Ş": "s",
    "ü": "u", "Ü": "u",
})


def slugify_member_handle(shortname: str, asn: int, username: str = "") -> str:
    """Build a clean, readable, URL-safe member handle/username (e.g. 'osnet', 'yzsunucum', 'as212513')."""
    cand = (username or "").strip()
    if not cand or cand.isdigit():
        cand = (shortname or "").strip()
    s = cand.translate(_TR_ASCII_MAP).lower()
    s = s.replace("+", "-plus")
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    s = re.sub(r"-{2,}", "-", s)[:48].strip("-")
    if not s or s.isdigit():
        return f"as{int(asn or 0)}" if asn else "member"
    return s


def classify_vendor_text(text: str) -> tuple[str, str]:
    """Classify a freeform company/LLDP/board string into canonical (vendor_id, model)."""
    low = (text or "").lower()
    if not low.strip():
        return ("", "")
    rules = [
        (("mikrotik", "routeros", "routerboard", "ccr", "crs"), "mikrotik"),
        (("proxmox",), "proxmox"),
        (("ubuntu",), "ubuntu"),
        (("debian",), "debian"),
        (("vyos",), "vyos"),
        (("frrouting", "frr"), "frr"),
        (("bird",), "bird"),
        (("cisco", "ios-xr", "nx-os"), "cisco"),
        (("juniper", "junos"), "juniper"),
        (("arista", "eos"), "arista"),
        (("huawei", "vrp"), "huawei"),
        (("nokia", "sr os"), "nokia"),
        (("alcatel",), "alcatel"),
        (("fortinet", "fortigate", "fortios"), "fortinet"),
        (("ubiquiti", "ubnt", "edgerouter", "unifi"), "ubnt"),
        (("brocade", "foundry"), "brocade"),
        (("extreme",), "extreme"),
        (("vmware", "esxi"), "vmware"),
        (("xen", "xensource"), "xen"),
        (("qemu", "kvm", "libvirt", "red hat"), "kvm"),
        (("mellanox", "nvidia", "cumulus"), "nvidia"),
        (("dell", "force10"), "dell"),
        (("supermicro", "super micro"), "supermicro"),
        (("hewlett", "hpe", "aruba", "proliant", "hp enterprise"), "hpe"),
        (("intel",), "intel"),
        (("broadcom",), "broadcom"),
        (("solarflare",), "solarflare"),
        (("edgecore", "edge-core", "accton"), "edgecore"),
        (("fs.com", "fiberstore"), "fs"),
        (("ericsson",), "ericsson"),
        (("netgear",), "netgear"),
        (("microsoft", "hyper-v"), "microsoft"),
        (("apple",), "apple"),
        (("google",), "google"),
        (("realtek", "chelsio", "marvell", "qlogic", "emulex", "atheros"), "nic"),
        (("linux", "canonical"), "linux"),
    ]
    for keywords, vid in rules:
        if any(k in low for k in keywords):
            return (vid, text.strip()[:64])
    return ("nic", text.strip()[:64])


def detect_vendor_from_mac(mac: str, allow_online: bool = True) -> tuple[str, str]:
    """Resolve (router_vendor, router_model) from a MAC address using built-in OUI DB + LAA detection."""
    clean = normalize_mac(mac)
    if not clean:
        return ("", "")
    oui = clean.replace(":", "")[:6]
    if oui in _OUI_MAP:
        return _OUI_MAP[oui]

    # Check IEEE locally-administered bit (bit 1 of first octet, e.g. 02:xx, 06:xx, 0A:xx, 2A:xx...)
    first_byte = int(oui[:2], 16)
    if first_byte & 0x02:
        return ("private-localadmin", "Locally Administered MAC")

    if allow_online:
        now = time.time()
        cached = _ONLINE_OUI_CACHE.get(oui)
        if cached and (now - cached[0]) < 86400:
            return cached[1]
        try:
            url = f"https://api.maclookup.app/v2/macs/{oui}"
            req = urllib.request.Request(url, headers={"User-Agent": "OpenIX-OUI/5.2"})
            with urllib.request.urlopen(req, timeout=2.5) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                company = (data.get("company") or "").strip()
                if company:
                    vid, model = classify_vendor_text(company)
                    res = (vid or "nic", model or company[:64])
                    _ONLINE_OUI_CACHE[oui] = (now, res)
                    return res
        except Exception:
            pass

    return ("", "")


def resolve_asn_country(asn: int) -> str:
    """Resolve an ASN's 2-letter ISO-3166 country code via RIPEstat / RDAP (cached 24h)."""
    try:
        asn_num = int(asn)
    except Exception:
        return ""
    if asn_num <= 0:
        return ""

    now = time.time()
    cached = _ASN_COUNTRY_CACHE.get(asn_num)
    if cached and (now - cached[0]) < 86400:
        return cached[1]

    cc = ""
    # 1) Authoritative RIPEstat RIR delegated-stats country (covers RIPE, ARIN, APNIC, LACNIC, AFRINIC)
    try:
        url = f"https://stat.ripe.net/data/rir-stats-country/data.json?resource=AS{asn_num}"
        req = urllib.request.Request(url, headers={"User-Agent": "OpenIX-Geo/5.2"})
        with urllib.request.urlopen(req, timeout=3.5) as resp:
            data = json.loads(resp.read().decode("utf-8", errors="replace"))
            locs = (data.get("data") or {}).get("located_resources") or []
            if locs:
                cand = str(locs[0].get("location") or "").strip().upper()
                if len(cand) == 2 and cand.isalpha():
                    cc = cand
    except Exception:
        pass

    # 2) Fallback: RIPEstat as-overview holder trailing ", CC"
    if not cc:
        try:
            url = f"https://stat.ripe.net/data/as-overview/data.json?resource=AS{asn_num}"
            req = urllib.request.Request(url, headers={"User-Agent": "OpenIX-Geo/5.2"})
            with urllib.request.urlopen(req, timeout=3.0) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                holder = str((data.get("data") or {}).get("holder") or "").strip()
                m = re.search(r",\s*([A-Z]{2})$", holder)
                if m:
                    cc = m.group(1)
        except Exception:
            pass

    if cc:
        _ASN_COUNTRY_CACHE[asn_num] = (now, cc)
    return cc


def probe_mikrotik_peer_macs_and_neighbors(host: str, username: str, password: str, port: int = 22) -> dict[str, dict[str, str]]:
    """Query a MikroTik switch via SSH for ARP, IPv6 neighbor, and LLDP/CDP/MNDP neighbor tables.

    Returns a dict keyed by IP address -> {'mac': ..., 'platform': ..., 'board': ..., 'version': ..., 'identity': ...}.
    """
    import paramiko

    cli = paramiko.SSHClient()
    cli.set_missing_host_key_policy(paramiko.AutoAddPolicy())
    by_ip: dict[str, dict[str, str]] = {}
    try:
        cli.connect(
            hostname=host,
            port=int(port or 22),
            username=username,
            password=password,
            timeout=6.0,
            banner_timeout=6.0,
            auth_timeout=6.0,
            look_for_keys=False,
            allow_agent=False,
        )

        def _exec(cmd: str) -> str:
            _, so, _ = cli.exec_command(cmd, timeout=10.0)
            return so.read().decode("utf-8", errors="replace")

        # 1) IPv4 ARP table
        arp_out = _exec("/ip arp print terse without-paging")
        for line in arp_out.splitlines():
            ip_m = re.search(r"\baddress=([0-9.]+)", line)
            mac_m = re.search(r"\bmac-address=([0-9A-Fa-f:]{17})", line)
            if ip_m and mac_m:
                ip = ip_m.group(1).strip()
                by_ip.setdefault(ip, {})["mac"] = normalize_mac(mac_m.group(1))

        # 2) IPv6 Neighbor table
        nd_out = _exec("/ipv6 neighbor print terse without-paging")
        for line in nd_out.splitlines():
            ip_m = re.search(r"\baddress=([0-9a-fA-F:]+)", line)
            mac_m = re.search(r"\bmac-address=([0-9A-Fa-f:]{17})", line)
            if ip_m and mac_m:
                ip = ip_m.group(1).strip().lower()
                by_ip.setdefault(ip, {})["mac"] = normalize_mac(mac_m.group(1))

        # 3) LLDP / CDP / MNDP Neighbors (exact platform, board, OS version!)
        nbr_out = _exec("/ip neighbor print terse without-paging")
        for line in nbr_out.splitlines():
            mac_m = re.search(r"\bmac-address=([0-9A-Fa-f:]{17})", line)
            addr_m = re.search(r"\baddress=([0-9a-fA-F:.]+)", line)
            plat_m = re.search(r"\bplatform=([^\s]+(?:\s+[^\s=]+)*?)(?=\s+[a-z-]+=|\"|$)", line)
            board_m = re.search(r"\bboard=([^\s]+(?:\s+[^\s=]+)*?)(?=\s+[a-z-]+=|\"|$)", line)
            ver_m = re.search(r"\bversion=([^\s]+(?:\s+[^\s=]+)*?)(?=\s+[a-z-]+=|\"|$)", line)
            mac_val = normalize_mac(mac_m.group(1)) if mac_m else ""
            meta = {
                "platform": (plat_m.group(1).strip('" ') if plat_m else ""),
                "board": (board_m.group(1).strip('" ') if board_m else ""),
                "version": (ver_m.group(1).strip('" ') if ver_m else ""),
            }
            if addr_m:
                ip_k = addr_m.group(1).strip().lower()
                rec = by_ip.setdefault(ip_k, {})
                if mac_val:
                    rec["mac"] = mac_val
                rec.update({k: v for k, v in meta.items() if v})
            if mac_val:
                for rec in by_ip.values():
                    if rec.get("mac") == mac_val:
                        rec.update({k: v for k, v in meta.items() if v})
    finally:
        try:
            cli.close()
        except Exception:
            pass
    return by_ip
