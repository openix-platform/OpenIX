#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""Production-ready Multi-Vendor BGP Route Server & Peering Config Generator.
Supports: BIRD 2, FRRouting (Debian/Ubuntu/AlmaLinux/CentOS/RHEL/openSUSE/Rocky/SONiC/Cumulus),
MikroTik RouterOS v6/v7, Juniper Junos (Modern & Legacy), Cisco IOS-XR/XE/NX-OS, Arista EOS,
Fortinet FortiOS, Nokia SR OS/SR Linux, Dell OS10, HPE Aruba/Comware, Huawei VRP & NVIDIA Mellanox / GPU Fabric.
"""
import datetime
import ipaddress
import re


def _extract_prefixlen(cidr_str: str, default_len: int) -> int:
    raw = (cidr_str or "").strip()
    if not raw:
        return default_len
    try:
        return ipaddress.ip_network(raw, strict=False).prefixlen
    except ValueError:
        if "/" in raw:
            try:
                return int(raw.split("/", 1)[1].strip())
            except ValueError:
                pass
        return default_len


def generate_config(vendor: str, member: dict, settings: dict) -> str:
    asn = member["asn"]
    full_name = (member.get("name") or f"AS{asn}").strip()
    name = (member.get("shortname") or full_name).strip()
    ipv4 = (member.get("ipv4") or "").strip()
    ipv6 = (member.get("ipv6") or "").strip()
    max4 = int(member.get("max_prefix_v4") or 500)
    max6 = int(member.get("max_prefix_v6") or 100)
    as_set = (member.get("irr_as_set") or "").strip() or f"AS{asn}"
    ixp_asn = settings.get("ixp_asn") or 64512
    ixp_short = (settings.get("ixp_shortname") or "IXP").strip()
    ixp_slug = ixp_short.lower().replace(" ", "-")
    rs1_v4 = (settings.get("rs1_ipv4") or "192.0.2.253").strip()
    rs1_v6 = (settings.get("rs1_ipv6") or "2001:db8::253").strip()
    rs2_v4 = (settings.get("rs2_ipv4") or "").strip()
    rs2_v6 = (settings.get("rs2_ipv6") or "").strip()
    vlan_id = int(settings.get("vlan_id") or 100)
    v4_mask = _extract_prefixlen(settings.get("peering_lan_v4") or "", 24)
    v6_mask = _extract_prefixlen(settings.get("peering_lan_v6") or "", 64)
    port_name = (member.get("port_name") or "").strip() or "Ethernet1/1"
    mac = (member.get("mac_address") or "").strip() or "52:54:00:00:00:01"
    v = (vendor or "").lower()

    if v == "bird2":
        blocks = [
            f"# {ixp_short} BIRD 2 Route Server Peer Configuration",
            f"# Member: {full_name} (AS{asn}) | IRR: {as_set}",
            "",
        ]
        if ipv4:
            blocks.append(
                f"""protocol bgp pb_as{asn}_v4 from rs_client_v4 {{
    description "{name} (AS{asn}) IPv4";
    neighbor {ipv4} as {asn};
    ipv4 {{
        import limit {max4} action block;
        import filter {{
            if (roa_check(roa_v4, net, bgp_path.last) = ROA_INVALID) then reject "RPKI ROA_INVALID";
            if !irr_prefix_ok_as{asn}_v4() then reject "IRRDB REJECT";
            accept;
        }};
        export where bgp_next_hop != {ipv4};
    }};
}}"""
            )
        if ipv6:
            blocks.append(
                f"""protocol bgp pb_as{asn}_v6 from rs_client_v6 {{
    description "{name} (AS{asn}) IPv6";
    neighbor {ipv6} as {asn};
    ipv6 {{
        import limit {max6} action block;
        import filter {{
            if (roa_check(roa_v6, net, bgp_path.last) = ROA_INVALID) then reject "RPKI ROA_INVALID";
            if !irr_prefix_ok_as{asn}_v6() then reject "IRRDB REJECT";
            accept;
        }};
        export where bgp_next_hop != {ipv6};
    }};
}}"""
            )
        if not ipv4 and not ipv6:
            blocks.append("# No Peering LAN IPv4 or IPv6 address assigned to this member yet.")
        return "\n\n".join(b for b in blocks if b is not None).replace("\n\n\n", "\n\n").rstrip() + "\n"

    if v == "mikrotik":
        lines = [
            f"# {ixp_short} MikroTik RouterOS v7 Peering Configuration",
            f"# Member: {full_name} (AS{asn}) | Peering VLAN: {vlan_id}",
            "",
            "/interface vlan",
            f"add interface=sfp-sfpplus1 name=vlan-{ixp_slug} vlan-id={vlan_id}",
        ]
        if ipv4:
            lines.extend([
                "",
                "/ip address",
                f'add address={ipv4}/{v4_mask} interface=vlan-{ixp_slug} comment="{ixp_short} Peering LAN IPv4"',
            ])
        if ipv6:
            lines.extend([
                "",
                "/ipv6 address",
                f'add address={ipv6}/{v6_mask} interface=vlan-{ixp_slug} advertise=no comment="{ixp_short} Peering LAN IPv6"',
            ])

        router_id_part = f" router-id={ipv4}" if ipv4 else ""
        lines.extend([
            "",
            "/routing bgp template",
            f"add name={ixp_slug}-rs as={asn}{router_id_part} multihop=no",
        ])

        conns = []
        if ipv4 and rs1_v4:
            conns.append(
                f"add name={ixp_slug}-rs1-v4 template={ixp_slug}-rs \\\n"
                f"    remote.address={rs1_v4} remote.as={ixp_asn} \\\n"
                f"    local.address={ipv4} local.role=ebgp \\\n"
                f"    address-families=ip \\\n"
                f'    comment="{ixp_short} Route Server 1 (IPv4)"'
            )
        if ipv6 and rs1_v6:
            conns.append(
                f"add name={ixp_slug}-rs1-v6 template={ixp_slug}-rs \\\n"
                f"    remote.address={rs1_v6} remote.as={ixp_asn} \\\n"
                f"    local.address={ipv6} local.role=ebgp \\\n"
                f"    address-families=ipv6 \\\n"
                f'    comment="{ixp_short} Route Server 1 (IPv6)"'
            )
        if ipv4 and rs2_v4:
            conns.append(
                f"add name={ixp_slug}-rs2-v4 template={ixp_slug}-rs \\\n"
                f"    remote.address={rs2_v4} remote.as={ixp_asn} \\\n"
                f"    local.address={ipv4} local.role=ebgp \\\n"
                f"    address-families=ip \\\n"
                f'    comment="{ixp_short} Route Server 2 (IPv4)"'
            )
        if ipv6 and rs2_v6:
            conns.append(
                f"add name={ixp_slug}-rs2-v6 template={ixp_slug}-rs \\\n"
                f"    remote.address={rs2_v6} remote.as={ixp_asn} \\\n"
                f"    local.address={ipv6} local.role=ebgp \\\n"
                f"    address-families=ipv6 \\\n"
                f'    comment="{ixp_short} Route Server 2 (IPv6)"'
            )

        if conns:
            lines.extend(["", "/routing bgp connection"])
            for idx, c in enumerate(conns):
                if idx > 0:
                    lines.append("")
                lines.append(c)
        else:
            lines.extend(["", "# No Peering LAN IPv4 or IPv6 address assigned for BGP sessions yet."])

        return "\n".join(lines) + "\n"

    if v == "frr":
        lines = [
            f"! {ixp_short} FRRouting (FRR) Route Server Peer Configuration",
            f"! Member: {full_name} (AS{asn}) | IRR: {as_set}",
            "",
        ]
        if not ipv4 and not ipv6:
            lines.append("! No Peering LAN IPv4 or IPv6 address assigned to this member yet.")
            return "\n".join(lines) + "\n"

        lines.append(f"router bgp {ixp_asn}")
        if ipv4:
            lines.extend([
                f" neighbor {ipv4} remote-as {asn}",
                f" neighbor {ipv4} description {name} (AS{asn}) IPv4",
                f" neighbor {ipv4} route-server-client",
            ])
        if ipv6:
            lines.extend([
                f" neighbor {ipv6} remote-as {asn}",
                f" neighbor {ipv6} description {name} (AS{asn}) IPv6",
                f" neighbor {ipv6} route-server-client",
            ])
        if ipv4:
            lines.extend([
                " !",
                " address-family ipv4 unicast",
                f"  neighbor {ipv4} activate",
                f"  neighbor {ipv4} maximum-prefix {max4}",
                f"  neighbor {ipv4} route-map RM-IN-AS{asn}-V4 in",
                " exit-address-family",
            ])
        if ipv6:
            lines.extend([
                " !",
                " address-family ipv6 unicast",
                f"  neighbor {ipv6} activate",
                f"  neighbor {ipv6} maximum-prefix {max6}",
                f"  neighbor {ipv6} route-map RM-IN-AS{asn}-V6 in",
                " exit-address-family",
            ])
        lines.append("!")
        return "\n".join(lines) + "\n"

    if v in ("juniper", "junos", "juniper_modern"):
        v4_block = f"        family inet {{ address {ipv4}/{v4_mask}; }}\n" if ipv4 else ""
        v6_block = f"        family inet6 {{ address {ipv6}/{v6_mask}; }}\n" if ipv6 else ""
        peers_v4 = f"            neighbor {rs1_v4} {{ description \"{ixp_short} RS1 IPv4\"; peer-as {ixp_asn}; }}\n" if (ipv4 and rs1_v4) else ""
        if ipv4 and rs2_v4:
            peers_v4 += f"            neighbor {rs2_v4} {{ description \"{ixp_short} RS2 IPv4\"; peer-as {ixp_asn}; }}\n"
        peers_v6 = f"            neighbor {rs1_v6} {{ description \"{ixp_short} RS1 IPv6\"; peer-as {ixp_asn}; }}\n" if (ipv6 and rs1_v6) else ""
        if ipv6 and rs2_v6:
            peers_v6 += f"            neighbor {rs2_v6} {{ description \"{ixp_short} RS2 IPv6\"; peer-as {ixp_asn}; }}\n"
        return (
            f"# {ixp_short} Juniper Junos (Modern Hierarchical) Peering Configuration\n"
            f"# Member: {full_name} (AS{asn}) | VLAN: {vlan_id}\n\n"
            f"interfaces {{\n    {port_name} {{\n        vlan-tagging;\n        unit {vlan_id} {{\n"
            f"            description \"{ixp_short} Peering LAN (AS{asn})\";\n            vlan-id {vlan_id};\n"
            f"{v4_block}{v6_block}        }}\n    }}\n}}\n"
            f"protocols {{\n    bgp {{\n        group {ixp_slug}-rs-v4 {{\n            type external;\n            local-as {asn};\n{peers_v4}        }}\n"
            f"        group {ixp_slug}-rs-v6 {{\n            type external;\n            local-as {asn};\n{peers_v6}        }}\n    }}\n}}\n"
        )

    if v in ("juniper_legacy", "junos_legacy", "junos_set"):
        lines = [
            f"# {ixp_short} Juniper Junos (Legacy / Set-Style CLI) Peering Configuration",
            f"# Member: {full_name} (AS{asn}) | VLAN: {vlan_id}",
            f"set interfaces {port_name} vlan-tagging",
            f"set interfaces {port_name} unit {vlan_id} vlan-id {vlan_id}",
            f'set interfaces {port_name} unit {vlan_id} description "{ixp_short} Peering LAN"',
        ]
        if ipv4:
            lines.append(f"set interfaces {port_name} unit {vlan_id} family inet address {ipv4}/{v4_mask}")
        if ipv6:
            lines.append(f"set interfaces {port_name} unit {vlan_id} family inet6 address {ipv6}/{v6_mask}")
        lines.append(f"set routing-options autonomous-system {asn}")
        if ipv4 and rs1_v4:
            lines.append(f"set protocols bgp group {ixp_slug}-rs type external")
            lines.append(f"set protocols bgp group {ixp_slug}-rs neighbor {rs1_v4} peer-as {ixp_asn}")
        if ipv6 and rs1_v6:
            lines.append(f"set protocols bgp group {ixp_slug}-rs neighbor {rs1_v6} peer-as {ixp_asn}")
        lines.append("commit and-quit")
        return "\n".join(lines) + "\n"

    if v in ("cisco", "cisco_xr", "cisco_ios", "cisco_nxos"):
        lines = [
            f"! {ixp_short} Cisco IOS-XR / IOS-XE / NX-OS Peering Configuration",
            f"! Member: {full_name} (AS{asn}) | VLAN: {vlan_id}",
            f"interface {port_name}.{vlan_id}",
            f" description {ixp_short} | AS{asn} | {name}",
            f" encapsulation dot1q {vlan_id}",
        ]
        if ipv4:
            lines.append(f" ipv4 address {ipv4}/{v4_mask}")
        if ipv6:
            lines.append(f" ipv6 address {ipv6}/{v6_mask}")
        lines.extend([" no shutdown", "!", f"router bgp {asn}"])
        if ipv4 and rs1_v4:
            lines.extend([f" neighbor {rs1_v4}", f"  remote-as {ixp_asn}", f"  description {ixp_short} RS1 IPv4", "  address-family ipv4 unicast", f"   maximum-prefix {max4}", "  !"])
        if ipv6 and rs1_v6:
            lines.extend([f" neighbor {rs1_v6}", f"  remote-as {ixp_asn}", f"  description {ixp_short} RS1 IPv6", "  address-family ipv6 unicast", f"   maximum-prefix {max6}", "  !"])
        lines.append("!")
        return "\n".join(lines) + "\n"

    if v in ("fortinet", "fortigate", "fortios"):
        lines = [
            f"# {ixp_short} Fortinet FortiGate / FortiOS Peering Configuration",
            f"# Member: {full_name} (AS{asn}) | VLAN: {vlan_id}",
            "config system interface",
            f'    edit "vlan-{ixp_slug}"',
            f'        set interface "{port_name}"',
            f"        set vlanid {vlan_id}",
        ]
        if ipv4:
            lines.append(f"        set ip {ipv4}/{v4_mask}")
        if ipv6:
            lines.extend(["        config ipv6", f"            set ip6-address {ipv6}/{v6_mask}", "        end"])
        lines.extend(["    next", "end", "", "config router bgp", f"    set as {asn}", "    config neighbor"])
        if ipv4 and rs1_v4:
            lines.extend([f'        edit "{rs1_v4}"', f"            set remote-as {ixp_asn}", "            set ebgp-enforce-multihop disable", "        next"])
        if ipv6 and rs1_v6:
            lines.extend([f'        edit "{rs1_v6}"', f"            set remote-as {ixp_asn}", "            set activate6 enable", "        next"])
        lines.extend(["    end", "end"])
        return "\n".join(lines) + "\n"

    if v in ("nokia", "sros", "srlinux"):
        lines = [
            f"# {ixp_short} Nokia SR OS / SR Linux Peering Configuration",
            f"# Member: {full_name} (AS{asn}) | VLAN: {vlan_id}",
            f'/configure router Base interface "{ixp_slug}-lan" port {port_name}:{vlan_id}',
        ]
        if ipv4:
            lines.append(f'/configure router Base interface "{ixp_slug}-lan" address {ipv4}/{v4_mask}')
        if ipv6:
            lines.append(f'/configure router Base interface "{ixp_slug}-lan" ipv6 address {ipv6}/{v6_mask}')
        lines.append(f'/configure router Base autonomous-system {asn}')
        if ipv4 and rs1_v4:
            lines.append(f'/configure router Base bgp group "{ixp_slug}-rs" neighbor {rs1_v4} peer-as {ixp_asn}')
        if ipv6 and rs1_v6:
            lines.append(f'/configure router Base bgp group "{ixp_slug}-rs" neighbor {rs1_v6} peer-as {ixp_asn}')
        return "\n".join(lines) + "\n"

    if v in ("dell", "dell_os10", "powerswitch", "hpe", "aruba", "comware", "huawei", "vrp"):
        label = "Dell OS10 / PowerSwitch" if v.startswith(("dell", "power")) else ("HPE Aruba AOS-CX / Comware" if v in ("hpe", "aruba", "comware") else "Huawei VRP")
        lines = [
            f"! {ixp_short} {label} Switch & BGP Peering Configuration",
            f"! Member: {full_name} (AS{asn}) | Port: {port_name} | VLAN: {vlan_id}",
            f"vlan {vlan_id}",
            f" description {ixp_short}-PEERING-LAN",
            "!",
            f"interface {port_name}",
            f" description {ixp_short} | AS{asn} | {name}",
            " no shutdown",
            f" switchport access vlan {vlan_id}",
            "!",
            f"router bgp {asn}",
        ]
        if ipv4 and rs1_v4:
            lines.append(f" neighbor {rs1_v4} remote-as {ixp_asn}")
        if ipv6 and rs1_v6:
            lines.append(f" neighbor {rs1_v6} remote-as {ixp_asn}")
        lines.append("!")
        return "\n".join(lines) + "\n"

    if v in ("mellanox", "mellanox_nvidia", "nvidia", "linux_mellanox", "debian", "ubuntu", "almalinux", "centos", "rhel", "opensuse"):
        lines = [
            f"# {ixp_short} Linux OS (Debian/Ubuntu/AlmaLinux/CentOS/RHEL/openSUSE) + NVIDIA Mellanox ConnectX / BlueField / GPUDirect RDMA",
            f"# Member: {full_name} (AS{asn}) | VLAN: {vlan_id} | NIC: {port_name}",
            f"ip link add link {port_name} name {port_name}.{vlan_id} type vlan id {vlan_id}",
            f"ip link set dev {port_name}.{vlan_id} mtu 1500 up",
        ]
        if ipv4:
            lines.append(f"ip addr add {ipv4}/{v4_mask} dev {port_name}.{vlan_id}")
        if ipv6:
            lines.append(f"ip -6 addr add {ipv6}/{v6_mask} dev {port_name}.{vlan_id}")
        lines.extend([
            "# Optional: Mellanox ConnectX / BlueField hardware offload & RoCEv2 ECN tuning",
            f"ethtool -K {port_name} rx on tx on gro on lro off 2>/dev/null || true",
            "# Pair with BIRD 2 or FRRouting (FRR) for Route Server BGP sessions:",
            f"# RS1 IPv4: {rs1_v4} (AS{ixp_asn}) | RS1 IPv6: {rs1_v6} (AS{ixp_asn})",
        ])
        return "\n".join(lines) + "\n"

    # Arista EOS switch port & MAC security
    return f"""! {ixp_short} Arista EOS Switch Port Configuration
! Member: {full_name} (AS{asn}) | Port: {port_name}

interface {port_name}
   description {ixp_short} | AS{asn} | {name}
   no shutdown
   switchport access vlan {vlan_id}
   switchport mode access
   switchport port-security
   switchport port-security maximum 2
   switchport port-security mac-address {mac}
   storm-control broadcast level 1
   storm-control multicast level 1
   no lldp transmit
   no cdp enable
   sflow enable
!
"""


def _safe_desc(text: str) -> str:
    return re.sub(r'["\r\n]+', " ", (text or "").strip())


def generate_full_rs_config(vendor: str, members: list[dict], settings: dict) -> str:
    """Generates a complete production Route Server configuration bundle for BIRD 2, MikroTik RouterOS v7, or FRR."""
    v = (vendor or "bird2").strip().lower()
    active_clients = sorted(
        [
            m for m in (members or [])
            if int(m.get("rs_client") or 0) == 1
            and (m.get("status") or "active").strip().lower() == "active"
        ],
        key=lambda m: int(m.get("asn") or 0),
    )

    ixp_asn = int(settings.get("ixp_asn") or 64512)
    ixp_short = (settings.get("ixp_shortname") or "OpenIX").strip()
    ixp_name = (settings.get("ixp_name") or ixp_short).strip()
    ixp_slug = re.sub(r"[^a-z0-9-]+", "-", ixp_short.lower()).strip("-") or "openix"
    rs1_v4 = (settings.get("rs1_ipv4") or "192.0.2.253").strip()
    rs1_v6 = (settings.get("rs1_ipv6") or "2001:db8::253").strip()
    vlan_id = int(settings.get("vlan_id") or 100)
    lan_v4 = (settings.get("peering_lan_v4") or "").strip()
    lan_v6 = (settings.get("peering_lan_v6") or "").strip()
    generated_at = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d %H:%M:%S UTC")

    # Ensure valid IPv4 router-id for BIRD / FRR / MikroTik
    try:
        ipaddress.IPv4Address(rs1_v4)
        router_id = rs1_v4
    except ValueError:
        router_id = "192.0.2.253"

    if v == "bird2":
        blocks = [
            f"# ============================================================================",
            f"# {ixp_name} ({ixp_short}) — Production BIRD 2 Route Server Configuration",
            f"# Exchange ASN: AS{ixp_asn} | VLAN: {vlan_id} | Active RS Clients: {len(active_clients)}",
            f"# Peering LAN IPv4: {lan_v4 or 'N/A'} | IPv6: {lan_v6 or 'N/A'}",
            f"# Generated: {generated_at}",
            f"# ============================================================================",
            "",
            "log syslog all;",
            f"router id {router_id};",
            f"define IXP_ASN = {ixp_asn};",
            "",
            "protocol device {",
            "    scan time 10;",
            "}",
            "",
            "roa4 table roa_v4;",
            "roa6 table roa_v6;",
            "",
            "protocol rpki rpki_validator {",
            "    roa4 { table roa_v4; };",
            "    roa6 { table roa_v6; };",
            '    remote "127.0.0.1" port 8282;',
            "    retry keep 90;",
            "    refresh keep 900;",
            "    expire 172800;",
            "}",
            "",
            "# RFC 6811 RPKI Origin Validation, Bogon Filtering & RFC 7999 RTBH Helpers",
            "define BOGON_PREFIXES_V4 = [",
            "    0.0.0.0/8+, 10.0.0.0/8+, 100.64.0.0/10+, 127.0.0.0/8+,",
            "    169.254.0.0/16+, 172.16.0.0/12+, 192.0.0.0/24+, 192.0.2.0/24+,",
            "    192.168.0.0/16+, 198.18.0.0/15+, 198.51.100.0/24+, 203.0.113.0/24+,",
            "    224.0.0.0/4+, 240.0.0.0/4+",
            "];",
            "",
            "define BOGON_PREFIXES_V6 = [",
            "    ::/8+, 0100::/64+, 2001:2::/48+, 2001:10::/28+, 2001:db8::/32+,",
            "    2002::/16+, 3ffe::/16+, fc00::/7+, fe80::/10+, fec0::/10+, ff00::/8+",
            "];",
            "",
            "function is_rtbh_community() {",
            "    if ((65535, 666) ~ bgp_community || (IXP_ASN, 666, 0) ~ bgp_large_community) then return true;",
            "    return false;",
            "}",
            "",
            "filter rpki_reject_invalid_v4 {",
            "    if (net ~ BOGON_PREFIXES_V4) then reject \"Bogon IPv4 prefix rejected\";",
            "    if (bgp_path.len > 64) then reject \"AS_PATH length exceeded\";",
            "    # RFC 7999 RTBH exception for /32 host routes tagged with BLACKHOLE community",
            "    if (net.len = 32) then {",
            "        if (is_rtbh_community() && roa_check(roa_v4, net, bgp_path.last) != ROA_INVALID) then {",
            "            # Optional: rewrite bgp_next_hop to dedicated IXP IPv4 blackhole next-hop (e.g. bgp_next_hop = 192.0.2.66;)",
            "            # Note: if covering ROA has maxLength < 32, operators may additionally check supernet ROA coverage.",
            "            bgp_community.add((65535, 666));",
            "            bgp_community.add((65535, 65281)); # RFC 1997 NO_EXPORT",
            "            accept;",
            "        }",
            "        reject \"IPv4 /32 rejected (requires RFC 7999 BLACKHOLE community and non-INVALID RPKI)\";",
            "    }",
            "    if (net.len < 8 || net.len > 24) then reject \"Prefix length out of policy (8..24)\";",
            "    if (roa_check(roa_v4, net, bgp_path.last_nonaggregated) = ROA_INVALID) then reject \"RFC 6811 RPKI ROA_INVALID\";",
            "    accept;",
            "}",
            "",
            "filter rpki_reject_invalid_v6 {",
            "    if (net ~ BOGON_PREFIXES_V6) then reject \"Bogon IPv6 prefix rejected\";",
            "    if (bgp_path.len > 64) then reject \"AS_PATH length exceeded\";",
            "    # RFC 7999 RTBH exception for /128 host routes tagged with BLACKHOLE community",
            "    if (net.len = 128) then {",
            "        if (is_rtbh_community() && roa_check(roa_v6, net, bgp_path.last) != ROA_INVALID) then {",
            "            # Optional: rewrite bgp_next_hop to dedicated IXP IPv6 blackhole next-hop (e.g. bgp_next_hop = 2001:db8::66;)",
            "            # Note: if covering ROA has maxLength < 128, operators may additionally check supernet ROA coverage.",
            "            bgp_community.add((65535, 666));",
            "            bgp_community.add((65535, 65281)); # RFC 1997 NO_EXPORT",
            "            accept;",
            "        }",
            "        reject \"IPv6 /128 rejected (requires RFC 7999 BLACKHOLE community and non-INVALID RPKI)\";",
            "    }",
            "    if (net.len < 12 || net.len > 48) then reject \"Prefix length out of policy (12..48)\";",
            "    if (roa_check(roa_v6, net, bgp_path.last_nonaggregated) = ROA_INVALID) then reject \"RFC 6811 RPKI ROA_INVALID\";",
            "    accept;",
            "}",
            "",
            "template bgp rs_client {",
            "    local as IXP_ASN;",
            "    rs client;",
            "    passive on;",
            "    interpret communities on;",
            "    hold time 90;",
            "    keepalive time 30;",
            "    graceful restart on;",
            "}",
            "",
            "template bgp rs_client_v4 from rs_client {",
            "    ipv4 {",
            "        import filter rpki_reject_invalid_v4;",
            "        export all;",
            "    };",
            "}",
            "",
            "template bgp rs_client_v6 from rs_client {",
            "    ipv6 {",
            "        import filter rpki_reject_invalid_v6;",
            "        export all;",
            "    };",
            "}",
            "",
            "# ----------------------------------------------------------------------------",
            f"# Active Route Server Clients ({len(active_clients)})",
            "# ----------------------------------------------------------------------------",
        ]
        peer_count = 0
        for m in active_clients:
            asn = int(m["asn"])
            short = _safe_desc(m.get("shortname") or m.get("name") or f"AS{asn}")
            ipv4 = (m.get("ipv4") or "").strip()
            ipv6 = (m.get("ipv6") or "").strip()
            max4 = int(m.get("max_prefix_v4") or 500)
            max6 = int(m.get("max_prefix_v6") or 100)
            as_set = _safe_desc(m.get("irr_as_set") or f"AS{asn}")
            if not ipv4 and not ipv6:
                continue
            blocks.append("")
            blocks.append(f"# Member: {short} (AS{asn}) | IRR: {as_set}")
            if ipv4:
                peer_count += 1
                blocks.extend([
                    f"protocol bgp pb_as{asn}_v4 from rs_client_v4 {{",
                    f'    description "{short} (AS{asn}) IPv4";',
                    f"    neighbor {ipv4} as {asn};",
                    "    ipv4 {",
                    f"        import limit {max4} action block;",
                    "        import filter rpki_reject_invalid_v4;",
                    f"        export where bgp_next_hop != {ipv4};",
                    "    };",
                    "}",
                ])
            if ipv6:
                peer_count += 1
                blocks.extend([
                    f"protocol bgp pb_as{asn}_v6 from rs_client_v6 {{",
                    f'    description "{short} (AS{asn}) IPv6";',
                    f"    neighbor {ipv6} as {asn};",
                    "    ipv6 {",
                    f"        import limit {max6} action block;",
                    "        import filter rpki_reject_invalid_v6;",
                    f"        export where bgp_next_hop != {ipv6};",
                    "    };",
                    "}",
                ])
        if peer_count == 0:
            blocks.extend(["", "# No active Route Server clients with assigned Peering LAN IPs found."])
        return "\n".join(blocks) + "\n"

    if v == "mikrotik":
        lines = [
            f"# ============================================================================",
            f"# {ixp_name} ({ixp_short}) — Production MikroTik RouterOS v7 Route Server",
            f"# Exchange ASN: AS{ixp_asn} | VLAN: {vlan_id} | Active RS Clients: {len(active_clients)}",
            f"# Generated: {generated_at}",
            f"# ============================================================================",
            "",
            "/routing rpki",
            f"add address=127.0.0.1 group={ixp_slug}-rpki port=8282 refresh-timer=15m expire-timer=2d",
            "",
            "/routing filter rule",
            f'add chain={ixp_slug}-rs-in rule="if (rpki invalid) {{ reject }} else {{ accept }}" comment="RFC 6811 RPKI ROA Invalid Drop"',
            "",
            "/routing bgp template",
            f"add name={ixp_slug}-rs-server as={ixp_asn} router-id={router_id} multihop=no hold-time=1m30s keepalive-time=30s",
            "",
            "/routing bgp connection",
        ]
        peer_count = 0
        for m in active_clients:
            asn = int(m["asn"])
            short = _safe_desc(m.get("shortname") or m.get("name") or f"AS{asn}")
            ipv4 = (m.get("ipv4") or "").strip()
            ipv6 = (m.get("ipv6") or "").strip()
            if ipv4:
                peer_count += 1
                local_v4 = f" local.address={rs1_v4}" if rs1_v4 else ""
                lines.append(
                    f"add name={ixp_slug}-as{asn}-v4 template={ixp_slug}-rs-server "
                    f"remote.address={ipv4} remote.as={asn}{local_v4} local.role=ebgp-rs "
                    f"address-families=ip input.filter={ixp_slug}-rs-in "
                    f'comment="AS{asn} {short} IPv4"'
                )
            if ipv6:
                peer_count += 1
                local_v6 = f" local.address={rs1_v6}" if rs1_v6 else ""
                lines.append(
                    f"add name={ixp_slug}-as{asn}-v6 template={ixp_slug}-rs-server "
                    f"remote.address={ipv6} remote.as={asn}{local_v6} local.role=ebgp-rs "
                    f"address-families=ipv6 input.filter={ixp_slug}-rs-in "
                    f'comment="AS{asn} {short} IPv6"'
                )
        if peer_count == 0:
            lines.append("# No active Route Server clients with assigned Peering LAN IPs found.")
        return "\n".join(lines) + "\n"

    # FRRouting (FRR) full Route Server bundle
    lines = [
        f"! ============================================================================",
        f"! {ixp_name} ({ixp_short}) — Production FRRouting (FRR) Route Server",
        f"! Exchange ASN: AS{ixp_asn} | VLAN: {vlan_id} | Active RS Clients: {len(active_clients)}",
        f"! Generated: {generated_at}",
        f"! ============================================================================",
        "!",
        "rpki",
        " rpki polling_period 900",
        " rpki cache 127.0.0.1 8282 preference 1",
        "exit",
        "!",
        "route-map RM-RPKI-IN deny 10",
        " match rpki invalid",
        "exit",
        "route-map RM-RPKI-IN permit 20",
        "exit",
        "!",
        f"router bgp {ixp_asn}",
        f" bgp router-id {router_id}",
        " no bgp ebgp-requires-policy",
        " no bgp enforce-first-as",
        " bgp log-neighbor-changes",
    ]

    v4_peers: list[tuple[int, str, str, int]] = []
    v6_peers: list[tuple[int, str, str, int]] = []
    for m in active_clients:
        asn = int(m["asn"])
        short = _safe_desc(m.get("shortname") or m.get("name") or f"AS{asn}")
        ipv4 = (m.get("ipv4") or "").strip()
        ipv6 = (m.get("ipv6") or "").strip()
        max4 = int(m.get("max_prefix_v4") or 500)
        max6 = int(m.get("max_prefix_v6") or 100)
        if ipv4:
            v4_peers.append((asn, short, ipv4, max4))
            lines.extend([
                f" neighbor {ipv4} remote-as {asn}",
                f" neighbor {ipv4} description {short} (AS{asn}) IPv4",
                f" neighbor {ipv4} route-server-client",
            ])
        if ipv6:
            v6_peers.append((asn, short, ipv6, max6))
            lines.extend([
                f" neighbor {ipv6} remote-as {asn}",
                f" neighbor {ipv6} description {short} (AS{asn}) IPv6",
                f" neighbor {ipv6} route-server-client",
            ])

    if not v4_peers and not v6_peers:
        lines.append(" ! No active Route Server clients with assigned Peering LAN IPs found.")
    else:
        if v4_peers:
            lines.extend([" !", " address-family ipv4 unicast"])
            for asn, _short, ipv4, max4 in v4_peers:
                lines.extend([
                    f"  neighbor {ipv4} activate",
                    f"  neighbor {ipv4} route-server-client",
                    f"  neighbor {ipv4} maximum-prefix {max4}",
                    f"  neighbor {ipv4} route-map RM-RPKI-IN in",
                ])
            lines.append(" exit-address-family")
        if v6_peers:
            lines.extend([" !", " address-family ipv6 unicast"])
            for asn, _short, ipv6, max6 in v6_peers:
                lines.extend([
                    f"  neighbor {ipv6} activate",
                    f"  neighbor {ipv6} route-server-client",
                    f"  neighbor {ipv6} maximum-prefix {max6}",
                    f"  neighbor {ipv6} route-map RM-RPKI-IN in",
                ])
            lines.append(" exit-address-family")

    lines.extend(["exit", "!", "end"])
    return "\n".join(lines) + "\n"

