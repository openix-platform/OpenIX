#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""OpenIX v4.2.0 — Automatic Peer Router / Hypervisor / OS Vendor Fingerprinting Engine.

Detects connected IXP peer hardware/software platforms via:
1. IEEE MAC Address OUI prefix database (MikroTik, Proxmox VE, Cisco, Juniper, Arista, Huawei, Nokia,
   Fortinet, Ubiquiti, VMware, KVM/QEMU, Extreme, NVIDIA/Mellanox, Intel/Ubuntu/Linux, Dell, Supermicro, etc.)
2. MikroTik RouterOS live switch polling (/ip arp print, /ipv6 neighbor print, /ip neighbor print for LLDP/CDP/MNDP)
3. Cached fallback IEEE OUI lookup (maclookup.app) for unknown hardware OUIs
4. Manual admin/member override support (router_vendor + router_model)
"""
from __future__ import annotations

import json
import re
import time
import urllib.request
from typing import Any

# Canonical vendor catalog (used by both backend detector & frontend badge/select)
ROUTER_VENDORS: dict[str, dict[str, str]] = {
    "mikrotik": {"label": "MikroTik", "category": "RouterOS"},
    "proxmox": {"label": "Proxmox VE", "category": "Hypervisor"},
    "ubuntu": {"label": "Ubuntu", "category": "Linux Router"},
    "debian": {"label": "Debian", "category": "Linux Router"},
    "vyos": {"label": "VyOS", "category": "Router OS"},
    "frr": {"label": "FRRouting", "category": "Routing Daemon"},
    "bird": {"label": "BIRD", "category": "Routing Daemon"},
    "cisco": {"label": "Cisco", "category": "IOS / IOS-XR / NX-OS"},
    "juniper": {"label": "Juniper", "category": "Junos OS"},
    "arista": {"label": "Arista", "category": "EOS"},
    "huawei": {"label": "Huawei", "category": "VRP"},
    "nokia": {"label": "Nokia", "category": "SR OS"},
    "fortinet": {"label": "Fortinet", "category": "FortiOS"},
    "ubiquiti": {"label": "Ubiquiti", "category": "EdgeOS / UniFi"},
    "extreme": {"label": "Extreme / Brocade", "category": "ExtremeXOS / SLX"},
    "vmware": {"label": "VMware ESXi", "category": "Hypervisor"},
    "kvm": {"label": "KVM / QEMU", "category": "Virtual Router"},
    "nvidia": {"label": "NVIDIA / Mellanox", "category": "Cumulus / Spectrum"},
    "dell": {"label": "Dell", "category": "OS10 / PowerEdge"},
    "supermicro": {"label": "Supermicro", "category": "x86 Server"},
    "linux": {"label": "Linux / x86", "category": "Linux Router"},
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
    # QEMU / KVM / Libvirt
    "525400": ("kvm", "KVM / QEMU"),
    "00163E": ("kvm", "Xen / KVM"),
    # VMware ESXi
    "000C29": ("vmware", "VMware ESXi"),
    "005056": ("vmware", "VMware ESXi"),
    "000569": ("vmware", "VMware ESXi"),
    "001C14": ("vmware", "VMware ESXi"),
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
    # Fortinet
    "00090F": ("fortinet", "FortiGate"),
    "085B0E": ("fortinet", "FortiGate"),
    "704CA5": ("fortinet", "FortiGate"),
    "906CAC": ("fortinet", "FortiGate"),
    "E81CBA": ("fortinet", "FortiGate"),
    # Ubiquiti
    "00156D": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "0418D6": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "24A43C": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "44D9E7": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "687251": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "7483C2": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "802AA8": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "B4FBE4": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "DC9FDB": ("ubiquiti", "Ubiquiti EdgeRouter"),
    "F09FC2": ("ubiquiti", "Ubiquiti EdgeRouter"),
    # Extreme / Brocade
    "000496": ("extreme", "Extreme Networks"),
    "00E052": ("extreme", "Brocade / Extreme"),
    "748EF8": ("extreme", "Brocade / Extreme"),
    "C4F57C": ("extreme", "Extreme Networks"),
    # NVIDIA / Mellanox
    "0002C9": ("nvidia", "NVIDIA / Mellanox"),
    "248A07": ("nvidia", "NVIDIA / Mellanox"),
    "506B4B": ("nvidia", "NVIDIA / Mellanox"),
    "98039B": ("nvidia", "NVIDIA / Mellanox"),
    "B8CEF6": ("nvidia", "NVIDIA / Mellanox"),
    "E41D2D": ("nvidia", "NVIDIA / Mellanox"),
    # Intel NICs (typical Linux / Ubuntu / VyOS / FRR / BIRD x86 routers)
    "001B21": ("linux", "Intel NIC (Linux/x86)"),
    "3CFDFE": ("linux", "Intel NIC (Linux/x86)"),
    "6805CA": ("linux", "Intel NIC (Linux/x86)"),
    "90E2BA": ("linux", "Intel NIC (Linux/x86)"),
    "A0369F": ("linux", "Intel NIC (Linux/x86)"),
    "B49691": ("linux", "Intel NIC (Linux/x86)"),
    "D4F5EF": ("linux", "Intel NIC (Linux/x86)"),
    "F8F21E": ("linux", "Intel NIC (Linux/x86)"),
    # Supermicro & Dell
    "002590": ("supermicro", "Supermicro x86"),
    "AC1F6B": ("supermicro", "Supermicro x86"),
    "3CECEF": ("supermicro", "Supermicro x86"),
    "001422": ("dell", "Dell PowerEdge / OS10"),
    "D4AE52": ("dell", "Dell PowerEdge / OS10"),
    "F01FAF": ("dell", "Dell PowerEdge / OS10"),
}

_ONLINE_OUI_CACHE: dict[str, tuple[float, tuple[str, str]]] = {}


def normalize_mac(mac: str) -> str:
    hex_only = re.sub(r"[^0-9A-Fa-f]", "", mac or "").upper()
    if len(hex_only) != 12:
        return ""
    return ":".join(hex_only[i : i + 2] for i in range(0, 12, 2))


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
        (("nokia", "alcatel", "sr os"), "nokia"),
        (("fortinet", "fortigate", "fortios"), "fortinet"),
        (("ubiquiti", "edgerouter", "unifi"), "ubiquiti"),
        (("extreme", "brocade", "foundry"), "extreme"),
        (("vmware", "esxi"), "vmware"),
        (("qemu", "kvm", "libvirt", "red hat", "xen"), "kvm"),
        (("mellanox", "nvidia", "cumulus"), "nvidia"),
        (("dell",), "dell"),
        (("supermicro", "super micro"), "supermicro"),
        (("intel", "realtek", "broadcom", "linux", "canonical"), "linux"),
    ]
    for keywords, vid in rules:
        if any(k in low for k in keywords):
            return (vid, text.strip()[:64])
    return ("", text.strip()[:64])


def detect_vendor_from_mac(mac: str, allow_online: bool = True) -> tuple[str, str]:
    """Resolve (router_vendor, router_model) from a MAC address using built-in OUI DB + optional cached lookup."""
    clean = normalize_mac(mac)
    if not clean:
        return ("", "")
    oui = clean.replace(":", "")[:6]
    if oui in _OUI_MAP:
        return _OUI_MAP[oui]

    # Check locally-administered bit (bit 1 of first octet): common on Linux/KVM/Docker/WireGuard/Proxmox bridges
    first_byte = int(oui[:2], 16)
    if (first_byte & 0x02) and not allow_online:
        return ("linux", "Linux / Virtual NIC")

    if allow_online:
        now = time.time()
        cached = _ONLINE_OUI_CACHE.get(oui)
        if cached and (now - cached[0]) < 86400:
            return cached[1]
        try:
            url = f"https://api.maclookup.app/v2/macs/{oui}"
            req = urllib.request.Request(url, headers={"User-Agent": "OpenIX-OUI/4.2"})
            with urllib.request.urlopen(req, timeout=2.5) as resp:
                data = json.loads(resp.read().decode("utf-8", errors="replace"))
                company = (data.get("company") or "").strip()
                if company:
                    vid, model = classify_vendor_text(company)
                    if not vid:
                        vid = "linux" if (first_byte & 0x02) else ""
                    res = (vid, model or company[:64])
                    _ONLINE_OUI_CACHE[oui] = (now, res)
                    return res
        except Exception:
            pass

    if first_byte & 0x02:
        return ("linux", "Linux / Virtual NIC")
    return ("", "")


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
                # Also attach metadata to any IP sharing this MAC
                for rec in by_ip.values():
                    if rec.get("mac") == mac_val:
                        rec.update({k: v for k, v in meta.items() if v})
    finally:
        try:
            cli.close()
        except Exception:
            pass
    return by_ip
