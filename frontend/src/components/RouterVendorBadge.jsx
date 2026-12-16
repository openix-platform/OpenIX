import React from "react";

export const ROUTER_VENDOR_OPTIONS = [
  { value: "", label: "Auto-detect from MAC / ARP" },
  { value: "mikrotik", label: "MikroTik (RouterOS)" },
  { value: "cisco", label: "Cisco (IOS / XR / NX-OS)" },
  { value: "juniper", label: "Juniper Networks (Junos)" },
  { value: "arista", label: "Arista Networks (EOS)" },
  { value: "huawei", label: "Huawei (VRP)" },
  { value: "nokia", label: "Nokia (SR OS)" },
  { value: "fortinet", label: "Fortinet (FortiGate)" },
  { value: "ubiquiti", label: "Ubiquiti (EdgeOS / UniFi)" },
  { value: "extreme", label: "Extreme / Brocade" },
  { value: "vyos", label: "VyOS" },
  { value: "frr", label: "FRRouting (FRR)" },
  { value: "bird", label: "BIRD Internet Routing Daemon" },
  { value: "linux", label: "Linux / x86" },
  { value: "ubuntu", label: "Ubuntu" },
  { value: "debian", label: "Debian" },
  { value: "rocky", label: "Rocky Linux" },
  { value: "alma", label: "AlmaLinux" },
  { value: "alpine", label: "Alpine Linux" },
  { value: "freebsd", label: "FreeBSD" },
  { value: "opnsense", label: "OPNsense" },
  { value: "pfsense", label: "pfSense" },
  { value: "proxmox", label: "Proxmox VE" },
  { value: "vmware", label: "VMware ESXi" },
  { value: "kvm", label: "KVM / QEMU" },
  { value: "nvidia", label: "NVIDIA / Mellanox" },
  { value: "dell", label: "Dell" },
  { value: "supermicro", label: "Supermicro" },
];

const VENDOR_META = {
  mikrotik: { label: "MikroTik", short: "MikroTik", accent: "#293239" },
  proxmox: { label: "Proxmox VE", short: "Proxmox", accent: "#E57000" },
  linux: { label: "Linux / x86", short: "Linux", accent: "#EAB308" },
  ubuntu: { label: "Ubuntu", short: "Ubuntu", accent: "#E95420" },
  debian: { label: "Debian", short: "Debian", accent: "#D70A53" },
  freebsd: { label: "FreeBSD", short: "FreeBSD", accent: "#AB2B28" },
  opnsense: { label: "OPNsense", short: "OPNsense", accent: "#D94F00" },
  pfsense: { label: "pfSense", short: "pfSense", accent: "#1D4ED8" },
  rocky: { label: "Rocky Linux", short: "Rocky", accent: "#10B981" },
  alma: { label: "AlmaLinux", short: "AlmaLinux", accent: "#0069DA" },
  alpine: { label: "Alpine Linux", short: "Alpine", accent: "#0D597F" },
  vyos: { label: "VyOS", short: "VyOS", accent: "#F59E0B" },
  frr: { label: "FRRouting", short: "FRR", accent: "#0284C7" },
  bird: { label: "BIRD", short: "BIRD", accent: "#0EA5E9" },
  cisco: { label: "Cisco", short: "Cisco", accent: "#049FD9" },
  juniper: { label: "Juniper Networks", short: "Juniper", accent: "#0B5D6B" },
  arista: { label: "Arista Networks", short: "Arista", accent: "#1D4ED8" },
  huawei: { label: "Huawei", short: "Huawei", accent: "#CF0A2C" },
  nokia: { label: "Nokia", short: "Nokia", accent: "#005AFF" },
  fortinet: { label: "Fortinet", short: "Fortinet", accent: "#EE3124" },
  ubiquiti: { label: "Ubiquiti", short: "Ubiquiti", accent: "#0559C9" },
  extreme: { label: "Extreme / Brocade", short: "Extreme", accent: "#7C3AED" },
  vmware: { label: "VMware ESXi", short: "VMware", accent: "#0EA5E9" },
  kvm: { label: "KVM / QEMU", short: "KVM", accent: "#7C3AED" },
  nvidia: { label: "NVIDIA / Mellanox", short: "NVIDIA", accent: "#76B900" },
  dell: { label: "Dell", short: "Dell", accent: "#007DB8" },
  supermicro: { label: "Supermicro", short: "Supermicro", accent: "#0284C7" },
};

const VENDOR_ALIASES = {
  "proxmox-ve": "proxmox",
  pve: "proxmox",
  routeros: "mikrotik",
  routerboard: "mikrotik",
  "mikrotik-routeros": "mikrotik",
  ccr: "mikrotik",
  "ubuntu-linux": "ubuntu",
  "debian-linux": "debian",
  "rocky-linux": "rocky",
  rockylinux: "rocky",
  "alma-linux": "alma",
  almalinux: "alma",
  "alpine-linux": "alpine",
  alpinelinux: "alpine",
  "freebsd-os": "freebsd",
  openbsd: "freebsd",
  netbsd: "freebsd",
  "opn-sense": "opnsense",
  "pf-sense": "pfsense",
  vyatta: "vyos",
  frrouting: "frr",
  quagga: "frr",
  bird2: "bird",
  bird3: "bird",
  "bird-bgp": "bird",
  "cisco-ios": "cisco",
  "cisco-xr": "cisco",
  "cisco-nxos": "cisco",
  "ios-xr": "cisco",
  "nx-os": "cisco",
  asr: "cisco",
  junos: "juniper",
  "juniper-networks": "juniper",
  "arista-eos": "arista",
  "arista-networks": "arista",
  "huawei-vrp": "huawei",
  alcatel: "nokia",
  "alcatel-lucent": "nokia",
  sros: "nokia",
  "sr-os": "nokia",
  fortigate: "fortinet",
  fortios: "fortinet",
  ubnt: "ubiquiti",
  unifi: "ubiquiti",
  edgerouter: "ubiquiti",
  edgeos: "ubiquiti",
  brocade: "extreme",
  foundry: "extreme",
  "extreme-networks": "extreme",
  "extreme-brocade": "extreme",
  slx: "extreme",
  esxi: "vmware",
  "vmware-esxi": "vmware",
  qemu: "kvm",
  libvirt: "kvm",
  "kvm-qemu": "kvm",
  mellanox: "nvidia",
  cumulus: "nvidia",
  "nvidia-mellanox": "nvidia",
  "dell-emc": "dell",
  force10: "dell",
  "super-micro": "supermicro",
  x86: "linux",
  "linux-x86": "linux",
  tux: "linux",
  centos: "linux",
  redhat: "linux",
  rhel: "linux",
  fedora: "linux",
  suse: "linux",
  opensuse: "linux",
  arch: "linux",
};

const MATCH_KEYS_ORDERED = Object.keys(VENDOR_META).sort((a, b) => {
  if (a === "linux") return 1;
  if (b === "linux") return -1;
  return b.length - a.length;
});

export function normalizeVendorKey(raw) {
  if (!raw || typeof raw !== "string") return "";
  const cleaned = raw
    .trim()
    .toLowerCase()
    .replace(/[\s_/]+/g, "-")
    .replace(/[^a-z0-9-]/g, "");
  if (!cleaned) return "";
  if (VENDOR_META[cleaned]) return cleaned;
  if (VENDOR_ALIASES[cleaned]) return VENDOR_ALIASES[cleaned];
  for (const key of MATCH_KEYS_ORDERED) {
    if (cleaned.includes(key)) return key;
  }
  return cleaned;
}

export function VendorGlyph({ vendorKey, className }) {
  switch (vendorKey) {
    case "linux":
      /* Authentic Tux Penguin silhouette: dark body, white belly, eyes, orange beak & webbed feet */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          {/* Body, head & side flippers */}
          <path
            d="M12 2.2C9.2 2.2 7.5 4.2 7.5 7.2C7.5 8.5 6.8 9.9 5.5 11.4C4.2 12.9 3.6 14.4 4.3 15.2C4.9 15.9 6.0 15.3 6.8 14.4C6.9 16.9 8.1 19.1 10.2 19.8H13.8C15.9 19.1 17.1 16.9 17.2 14.4C18.0 15.3 19.1 15.9 19.7 15.2C20.4 14.4 19.8 12.9 18.5 11.4C17.2 9.9 16.5 8.5 16.5 7.2C16.5 4.2 14.8 2.2 12 2.2Z"
            fill="#18181B"
            stroke="#64748B"
            strokeWidth="0.65"
            strokeLinejoin="round"
          />
          {/* White belly */}
          <ellipse cx="12" cy="14.3" rx="4.25" ry="4.95" fill="#FFFFFF" />
          {/* Eyes */}
          <ellipse cx="10.1" cy="6.65" rx="1.25" ry="1.5" fill="#FFFFFF" />
          <ellipse cx="13.9" cy="6.65" rx="1.25" ry="1.5" fill="#FFFFFF" />
          <circle cx="10.45" cy="6.75" r="0.65" fill="#09090B" />
          <circle cx="13.55" cy="6.75" r="0.65" fill="#09090B" />
          {/* Golden-orange beak */}
          <path
            d="M9.4 8.7C10.4 7.9 13.6 7.9 14.6 8.7C13.9 10.1 12.9 10.8 12 10.8C11.1 10.8 10.1 10.1 9.4 8.7Z"
            fill="#F59E0B"
            stroke="#D97706"
            strokeWidth="0.45"
            strokeLinejoin="round"
          />
          {/* Left & right splayed orange webbed feet */}
          <path
            d="M6.2 19.6C5.6 18.7 6.8 17.9 8.2 18.2L10.4 18.9C10.9 19.1 10.9 20.1 10.3 20.5C9.0 21.3 6.8 21.1 6.2 19.6Z"
            fill="#F59E0B"
            stroke="#D97706"
            strokeWidth="0.45"
          />
          <path
            d="M17.8 19.6C18.4 18.7 17.2 17.9 15.8 18.2L13.6 18.9C13.1 19.1 13.1 20.1 13.7 20.5C15.0 21.3 17.2 21.1 17.8 19.6Z"
            fill="#F59E0B"
            stroke="#D97706"
            strokeWidth="0.45"
          />
        </svg>
      );

    case "ubuntu":
      /* Authentic Ubuntu Circle of Friends on official #E95420 disc */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.6" fill="#E95420" />
          {/* White friendship ring */}
          <circle cx="12" cy="12" r="5.1" fill="none" stroke="#FFFFFF" strokeWidth="2.15" />
          {/* Three radial separator cuts opposite the three heads (0 deg, 120 deg, 240 deg) */}
          <line x1="15.2" y1="12" x2="19.2" y2="12" stroke="#E95420" strokeWidth="1.65" />
          <line x1="10.4" y1="9.2" x2="8.4" y2="5.7" stroke="#E95420" strokeWidth="1.65" />
          <line x1="10.4" y1="14.8" x2="8.4" y2="18.3" stroke="#E95420" strokeWidth="1.65" />
          {/* Three white head nodes (180 deg, -60 deg, +60 deg) with crisp orange halo */}
          <circle cx="5.9" cy="12" r="1.85" fill="#FFFFFF" stroke="#E95420" strokeWidth="1.0" />
          <circle cx="15.05" cy="6.7" r="1.85" fill="#FFFFFF" stroke="#E95420" strokeWidth="1.0" />
          <circle cx="15.05" cy="17.3" r="1.85" fill="#FFFFFF" stroke="#E95420" strokeWidth="1.0" />
        </svg>
      );

    case "debian":
      /* Authentic Debian crimson open-spiral swirl (#D70A53) */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M13.6 13.7C12.3 13.8 11.1 13.1 10.9 11.8C10.7 10.4 11.8 9.2 13.3 9.2C15.1 9.2 16.3 10.7 16.1 12.6C15.9 15.1 13.6 16.8 10.9 16.5C7.6 16.1 5.5 12.9 6.2 9.4C7.0 5.4 11.1 2.9 15.2 3.9C19.2 4.9 21.4 9.0 20.1 13.2C18.9 17.0 15.4 19.9 10.9 21.1C10.3 21.2 9.8 20.8 10.0 20.2C10.2 19.7 10.7 19.5 11.3 19.3C14.7 18.2 17.5 15.7 18.3 12.6C19.2 9.5 17.6 6.4 14.7 5.7C11.7 5.0 8.7 6.8 8.1 9.8C7.6 12.3 9.1 14.4 11.2 14.6C13.0 14.8 14.3 13.7 14.4 12.3C14.5 11.2 13.8 10.5 13.0 10.6C12.3 10.7 12.0 11.3 12.3 11.9C12.5 12.3 13.1 12.5 13.6 12.4C14.1 12.3 14.3 13.6 13.6 13.7Z"
            fill="#D70A53"
          />
          {/* Subtle lower-left Debian swirl whisker accent */}
          <path
            d="M7.5 18.1C5.2 16.3 3.8 13.4 4.1 10.1"
            fill="none"
            stroke="#D70A53"
            strokeWidth="1.5"
            strokeLinecap="round"
            strokeOpacity="0.82"
          />
        </svg>
      );

    case "freebsd":
      /* Authentic FreeBSD crimson orb with twin devil horns */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          {/* Left & right curved horns */}
          <path
            d="M7.6 8.3C4.8 6.4 3.5 3.6 4.7 2.4C5.8 1.8 7.5 3.6 9.5 6.4Z"
            fill="#AB2B28"
          />
          <path
            d="M16.4 8.3C19.2 6.4 20.5 3.6 19.3 2.4C18.2 1.8 16.5 3.6 14.5 6.4Z"
            fill="#AB2B28"
          />
          {/* Crimson sphere */}
          <circle cx="12" cy="13.4" r="7.6" fill="#CC2927" />
          {/* Specular highlight crescent */}
          <path
            d="M8.3 10.4C9.5 8.9 11.6 8.3 13.7 8.8C11.9 9.5 10.2 10.8 9.2 12.5C8.5 11.9 8.1 11.1 8.3 10.4Z"
            fill="#FCA5A5"
            fillOpacity="0.65"
          />
        </svg>
      );

    case "opnsense":
      /* Authentic OPNsense bold orange angular broken-frame O emblem */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3.2 8.2V4.2C3.2 3.6 3.6 3.2 4.2 3.2H15.8L12.6 6.6H6.8V12.4L3.2 15.8V8.2Z"
            fill="#D94F00"
          />
          <path
            d="M20.8 15.8V19.8C20.8 20.4 20.4 20.8 19.8 20.8H8.2L11.4 17.4H17.2V11.6L20.8 8.2V15.8Z"
            fill="#D94F00"
          />
          <path d="M17.2 6.6L20.8 3.2V6.6H17.2Z" fill="#EA580C" />
          <path d="M6.8 17.4L3.2 20.8V17.4H6.8Z" fill="#EA580C" />
        </svg>
      );

    case "pfsense":
      /* Authentic pfSense firewall shield with geometric pf mark */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 2.2L20.4 5.4V12.3C20.4 17.1 16.9 20.6 12 22.1C7.1 20.6 3.6 17.1 3.6 12.3V5.4L12 2.2Z"
            fill="#0F2A56"
            stroke="#2563EB"
            strokeWidth="1.2"
          />
          {/* Stylized bold 'p' + 'f' firewall bars */}
          <path
            d="M7.2 16.6V8.4H10.4C11.9 8.4 12.8 9.3 12.8 10.6C12.8 11.9 11.9 12.8 10.4 12.8H8.9V16.6H7.2ZM8.9 11.4H10.2C10.8 11.4 11.1 11.1 11.1 10.6C11.1 10.1 10.8 9.8 10.2 9.8H8.9V11.4Z"
            fill="#FFFFFF"
          />
          <path
            d="M14.0 16.6V8.4H17.5V9.9H15.7V11.7H17.2V13.1H15.7V16.6H14.0Z"
            fill="#60A5FA"
          />
          <rect x="14.0" y="7.0" width="3.5" height="1.1" rx="0.55" fill="#EF4444" />
        </svg>
      );

    case "rocky":
      /* Authentic Rocky Linux emerald circle with geometric white mountain peak cutout */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle cx="12" cy="12" r="10.4" fill="#10B981" />
          <path
            d="M4.2 17.3L12.7 8.4L16.2 12.0L18.4 9.7L21.0 12.4C19.6 17.9 14.3 21.5 8.5 20.4C6.8 20.0 5.3 18.9 4.2 17.3Z"
            fill="#FFFFFF"
          />
          <path
            d="M7.8 20.4L12.7 15.1L16.4 19.0C13.8 20.9 10.5 21.4 7.8 20.4Z"
            fill="#10B981"
          />
        </svg>
      );

    case "alma":
      /* Authentic AlmaLinux 5-petal colorful pinwheel emblem */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path d="M12 12L10.3 3.4C11.4 2.7 13.0 2.7 14.1 3.6L12 12Z" fill="#FF4649" />
          <path d="M12 12L20.1 8.1C21.1 9.1 21.3 10.7 20.6 11.9L12 12Z" fill="#FFBF00" />
          <path d="M12 12L18.2 18.9C17.4 20.1 15.9 20.6 14.6 20.1L12 12Z" fill="#86DA2F" />
          <path d="M12 12L7.0 19.5C5.7 19.0 4.8 17.7 5.0 16.3L12 12Z" fill="#00B4D8" />
          <path d="M12 12L3.5 9.6C3.7 8.2 4.8 7.0 6.2 6.9L12 12Z" fill="#0069DA" />
          <circle cx="12" cy="12" r="2.2" fill="#FFFFFF" />
        </svg>
      );

    case "alpine":
      /* Authentic Alpine Linux deep-blue faceted diamond with crisp white twin Alpine peaks */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 2.2L20.8 7.2V16.8L12 21.8L3.2 16.8V7.2L12 2.2Z"
            fill="#0D597F"
          />
          <path
            d="M5.6 16.0L10.4 8.5L13.5 13.4L15.3 10.6L18.6 16.0H16.2L15.3 14.4L14.4 16.0H12.5L10.4 12.2L8.0 16.0H5.6Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case "mikrotik":
      /* Authentic iconic MikroTik stylized geometric slanted M emblem + RouterOS signal dot */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          {/* Distinctive slanted-wing geometric MikroTik M */}
          <path
            d="M2.2 19.2L5.0 6.6C5.2 5.6 6.1 5.0 7.1 5.0H8.1C8.8 5.0 9.4 5.4 9.8 6.0L12.0 10.6L14.2 6.0C14.6 5.4 15.2 5.0 15.9 5.0H16.9C17.9 5.0 18.8 5.6 19.0 6.6L21.8 19.2H18.4L16.3 9.7L13.3 15.8C13.0 16.4 12.5 16.7 12.0 16.7C11.5 16.7 11.0 16.4 10.7 15.8L7.7 9.7L5.6 19.2H2.2Z"
            fill="currentColor"
          />
          {/* RouterOS crisp signal diamond/dot nestled above center valley */}
          <circle cx="12" cy="4.2" r="1.65" fill="#0EA5E9" />
          {/* Subtle grounded baseline accent */}
          <rect x="7.8" y="19.8" width="8.4" height="1.5" rx="0.75" fill="currentColor" fillOpacity="0.45" />
        </svg>
      );

    case "cisco":
      /* Authentic Cisco 9-bar Golden Gate Bridge silhouette (#049FD9) */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="1.4" y="11.4" width="1.55" height="5.4" rx="0.775" fill="#049FD9" />
          <rect x="3.85" y="8.6" width="1.55" height="9.0" rx="0.775" fill="#049FD9" />
          <rect x="6.3" y="4.2" width="1.55" height="15.6" rx="0.775" fill="#049FD9" />
          <rect x="8.75" y="8.6" width="1.55" height="9.0" rx="0.775" fill="#049FD9" />
          <rect x="11.2" y="11.4" width="1.55" height="5.4" rx="0.775" fill="#049FD9" />
          <rect x="13.65" y="8.6" width="1.55" height="9.0" rx="0.775" fill="#049FD9" />
          <rect x="16.1" y="4.2" width="1.55" height="15.6" rx="0.775" fill="#049FD9" />
          <rect x="18.55" y="8.6" width="1.55" height="9.0" rx="0.775" fill="#049FD9" />
          <rect x="21.0" y="11.4" width="1.55" height="5.4" rx="0.775" fill="#049FD9" />
        </svg>
      );

    case "juniper":
      /* Authentic Juniper Networks deep teal/navy geometric crest + stylized J + lime network node */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="2.4" y="2.4" width="19.2" height="19.2" rx="4.5" fill="#0B5D6B" />
          {/* Crisp geometric J mark */}
          <path
            d="M14.3 6.8V13.8C14.3 15.8 12.9 17.2 10.9 17.2C9.2 17.2 7.9 16.2 7.5 14.7"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="2.55"
            strokeLinecap="round"
          />
          <line x1="11.6" y1="6.8" x2="16.3" y2="6.8" stroke="#FFFFFF" strokeWidth="2.1" strokeLinecap="round" />
          {/* Juniper signature lime-green network node */}
          <circle cx="17.2" cy="16.8" r="2.1" fill="#84B135" />
        </svg>
      );

    case "arista":
      /* Authentic Arista Networks angular A mountain crest with horizontal bar */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          {/* Main bold angular A peak */}
          <path
            d="M2.6 18.6L10.8 4.4C11.3 3.5 12.7 3.5 13.2 4.4L21.4 18.6H17.6L12.0 8.6L6.4 18.6H2.6Z"
            fill="#1D4ED8"
          />
          {/* Secondary inner depth facet */}
          <path
            d="M12.0 8.6L14.5 13.1H9.5L12.0 8.6Z"
            fill="#60A5FA"
            fillOpacity="0.45"
          />
          {/* Crisp Arista horizontal crossbar */}
          <rect x="6.8" y="14.2" width="10.4" height="2.3" rx="0.9" fill="#0F2A5F" />
          <rect x="6.8" y="14.2" width="10.4" height="1.0" rx="0.5" fill="#38BDF8" fillOpacity="0.75" />
        </svg>
      );

    case "huawei":
      /* Authentic Huawei 8-petal symmetrical crimson fan flower (#CF0A2C) */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          {/* Inner pair (±13 deg) */}
          <path d="M11.6 18.4C10.1 13.5 9.1 8.4 9.7 4.4C11.1 7.2 11.7 12.7 11.6 18.4Z" fill="#CF0A2C" />
          <path d="M12.4 18.4C13.9 13.5 14.9 8.4 14.3 4.4C12.9 7.2 12.3 12.7 12.4 18.4Z" fill="#CF0A2C" />
          {/* Mid-inner pair (±36 deg) */}
          <path d="M11.0 18.7C8.1 14.8 5.9 10.6 5.5 6.4C8.1 8.8 10.0 13.4 11.0 18.7Z" fill="#E11D48" />
          <path d="M13.0 18.7C15.9 14.8 18.1 10.6 18.5 6.4C15.9 8.8 14.0 13.4 13.0 18.7Z" fill="#E11D48" />
          {/* Mid-outer pair (±60 deg) */}
          <path d="M10.4 19.2C6.8 16.8 3.9 13.8 2.6 10.4C5.6 11.4 8.5 14.8 10.4 19.2Z" fill="#CF0A2C" />
          <path d="M13.6 19.2C17.2 16.8 20.1 13.8 21.4 10.4C18.4 11.4 15.5 14.8 13.6 19.2Z" fill="#CF0A2C" />
          {/* Outer lower fan pair (±82 deg) */}
          <path d="M10.1 19.8C6.6 19.6 3.5 18.5 1.8 16.4C4.7 16.1 7.7 17.5 10.1 19.8Z" fill="#B91C1C" />
          <path d="M13.9 19.8C17.4 19.6 20.5 18.5 22.2 16.4C19.3 16.1 16.3 17.5 13.9 19.8Z" fill="#B91C1C" />
        </svg>
      );

    case "proxmox":
      /* Authentic Proxmox VE orange opposing dual chevrons + vertical dark/light chevrons */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M2.2 5.4L8.8 12L2.2 18.6H6.2L11.2 13.6C12.0 12.8 12.0 11.2 11.2 10.4L6.2 5.4H2.2Z"
            fill="#E57000"
          />
          <path
            d="M21.8 5.4L15.2 12L21.8 18.6H17.8L12.8 13.6C12.0 12.8 12.0 11.2 12.8 10.4L17.8 5.4H21.8Z"
            fill="#E57000"
          />
          <path
            d="M7.2 2.8L12 7.6L16.8 2.8H13.6L12 4.4L10.4 2.8H7.2Z"
            fill="currentColor"
          />
          <path
            d="M7.2 21.2L12 16.4L16.8 21.2H13.6L12 19.6L10.4 21.2H7.2Z"
            fill="currentColor"
          />
        </svg>
      );

    case "nokia":
      /* Crisp geometric Nokia N mark */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3.6 18.8V5.2H7.4L16.6 14.2V5.2H20.4V18.8H16.6L7.4 9.8V18.8H3.6Z"
            fill="#005AFF"
          />
        </svg>
      );

    case "fortinet":
      /* Authentic Fortinet 8-block crimson ring grid (#EE3124) */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="9.4" y="2.4" width="5.2" height="3.5" rx="0.85" fill="#EE3124" />
          <rect x="9.4" y="18.1" width="5.2" height="3.5" rx="0.85" fill="#EE3124" />
          <rect x="2.4" y="9.4" width="3.5" height="5.2" rx="0.85" fill="#EE3124" />
          <rect x="18.1" y="9.4" width="3.5" height="5.2" rx="0.85" fill="#EE3124" />
          <rect x="4.4" y="4.4" width="3.9" height="3.9" rx="0.85" fill="#EE3124" />
          <rect x="15.7" y="4.4" width="3.9" height="3.9" rx="0.85" fill="#EE3124" />
          <rect x="4.4" y="15.7" width="3.9" height="3.9" rx="0.85" fill="#EE3124" />
          <rect x="15.7" y="15.7" width="3.9" height="3.9" rx="0.85" fill="#EE3124" />
        </svg>
      );

    case "ubiquiti":
      /* Authentic Ubiquiti blue U with pixel-dissolve squares */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M5.8 5.2V13.4C5.8 16.8 8.6 19.4 12.0 19.4C15.4 19.4 18.2 16.8 18.2 13.4V9.8"
            fill="none"
            stroke="#0559C9"
            strokeWidth="3.0"
            strokeLinecap="round"
          />
          <rect x="15.6" y="4.2" width="2.7" height="2.7" rx="0.5" fill="#38BDF8" />
          <rect x="18.9" y="6.8" width="2.4" height="2.4" rx="0.5" fill="#0559C9" />
          <rect x="18.9" y="3.2" width="1.9" height="1.9" rx="0.4" fill="#60A5FA" />
        </svg>
      );

    case "extreme":
      /* Authentic Extreme Networks geometric purple crest */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="2.8" y="2.8" width="18.4" height="18.4" rx="4.2" fill="#6C2BD9" />
          <path
            d="M7.6 7.4H16.4V9.9H10.5V10.9H15.4V13.2H10.5V14.2H16.6V16.7H7.6V7.4Z"
            fill="#FFFFFF"
          />
        </svg>
      );

    case "vyos":
      /* Crisp VyOS amber routing shield + bold V */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 2.4L20.2 5.6V12.2C20.2 16.9 16.7 20.4 12 22.0C7.3 20.4 3.8 16.9 3.8 12.2V5.6L12 2.4Z"
            fill="#F59E0B"
            fillOpacity="0.18"
            stroke="#F59E0B"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M8.0 8.2L12 16.8L16.0 8.2"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "frr":
      /* Crisp FRRouting BGP route-exchange emblem */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="9.2"
            fill="#0284C7"
            fillOpacity="0.16"
            stroke="#0284C7"
            strokeWidth="1.9"
          />
          <path
            d="M7.0 9.2H16.2M13.8 6.8L16.5 9.2L13.8 11.6"
            fill="none"
            stroke="#0284C7"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M17.0 14.8H7.8M10.2 12.4L7.5 14.8L10.2 17.2"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2.1"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "bird":
      /* Crisp BIRD routing daemon geometric bird silhouette */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M2.8 16.6L9.4 11.0L6.0 5.0L15.4 9.1L21.2 7.0L17.4 13.7C15.4 17.2 11.3 19.0 7.1 18.6L2.8 16.6Z"
            fill="#0EA5E9"
            fillOpacity="0.24"
            stroke="#0EA5E9"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="15.3" cy="11.2" r="1.25" fill="#0EA5E9" />
        </svg>
      );

    case "vmware":
      /* Authentic VMware interlocking rounded squares */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3.2"
            y="3.2"
            width="11.4"
            height="11.4"
            rx="2.4"
            fill="none"
            stroke="#64748B"
            strokeWidth="2.3"
          />
          <rect
            x="9.4"
            y="9.4"
            width="11.4"
            height="11.4"
            rx="2.4"
            fill="none"
            stroke="#0EA5E9"
            strokeWidth="2.3"
          />
        </svg>
      );

    case "kvm":
      /* Crisp KVM/QEMU isometric virtualization stack */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 3.0L20.6 7.7L12 12.4L3.4 7.7L12 3.0Z"
            fill="#7C3AED"
            fillOpacity="0.26"
            stroke="#7C3AED"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M3.4 12.2L12 16.9L20.6 12.2"
            fill="none"
            stroke="#7C3AED"
            strokeWidth="2.0"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3.4 16.5L12 21.1L20.6 16.5"
            fill="none"
            stroke="#A78BFA"
            strokeWidth="2.0"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "nvidia":
      /* Authentic NVIDIA green spiral-eye emblem (#76B900) */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="2.4" y="4.2" width="19.2" height="15.6" rx="3.4" fill="#76B900" />
          <path
            d="M5.2 12.1C7.0 9.0 9.8 7.5 12.8 7.6C15.9 7.7 18.1 9.6 19.2 12.1C17.6 14.9 15.1 16.5 12.2 16.4C9.5 16.3 7.6 14.8 6.8 12.6C8.1 10.6 10.2 9.6 12.4 9.8C14.3 10.0 15.6 11.1 16.1 12.4C14.9 13.9 13.3 14.5 11.7 14.2C10.5 13.9 9.7 13.0 9.6 11.9C10.5 11.2 11.7 11.0 12.7 11.5"
            fill="none"
            stroke="#FFFFFF"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "dell":
      /* Authentic Dell blue ring with tilted E */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="9.4"
            fill="#007DB8"
            fillOpacity="0.14"
            stroke="#007DB8"
            strokeWidth="2.1"
          />
          <path
            d="M8.5 14.5L13.5 9.5M9.9 15.9L14.9 10.9M11.3 17.3L16.3 12.3M7.9 13.9L11.9 17.9"
            fill="none"
            stroke="#007DB8"
            strokeWidth="2.1"
            strokeLinecap="round"
          />
        </svg>
      );

    case "supermicro":
      /* Crisp Supermicro dual-U rack blade emblem */
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3.0"
            y="4.3"
            width="18.0"
            height="5.6"
            rx="1.4"
            fill="#0284C7"
            fillOpacity="0.18"
            stroke="#0284C7"
            strokeWidth="1.8"
          />
          <rect
            x="3.0"
            y="14.1"
            width="18.0"
            height="5.6"
            rx="1.4"
            fill="#0284C7"
            fillOpacity="0.18"
            stroke="#0284C7"
            strokeWidth="1.8"
          />
          <circle cx="6.8" cy="7.1" r="1.2" fill="#EF4444" />
          <circle cx="6.8" cy="16.9" r="1.2" fill="#10B981" />
          <path d="M10.5 7.1H17.8M10.5 16.9H17.8" stroke="#0284C7" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3"
            y="7.8"
            width="18"
            height="8.4"
            rx="2.1"
            fill="currentColor"
            fillOpacity="0.12"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <circle cx="7.2" cy="12" r="1.25" fill="#10B981" />
          <circle cx="11" cy="12" r="1.25" fill="#0EA5E9" />
          <path d="M14.8 12H17.6" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );
  }
}

export default function RouterVendorBadge({ vendor, model, compact = false, size = "xs" }) {
  const key = normalizeVendorKey(vendor);
  if (!key) return null;

  const meta = VENDOR_META[key] || {
    label: String(vendor).trim(),
    short: String(vendor).trim(),
    accent: "#64748B",
  };

  const cleanModel = typeof model === "string" ? model.trim() : "";
  const modelMentionsVendor =
    cleanModel &&
    (cleanModel.toLowerCase().includes(meta.short.toLowerCase()) ||
      cleanModel.toLowerCase().includes(meta.label.toLowerCase()));

  const tooltip = cleanModel
    ? modelMentionsVendor
      ? cleanModel
      : `${meta.label} — ${cleanModel}`
    : meta.label;

  const trimmedModel =
    cleanModel.length > 18 ? `${cleanModel.slice(0, 16)}…` : cleanModel;

  const isSm = size === "sm";
  const accentStyle = { "--rv-accent": meta.accent || "#64748B" };

  if (compact) {
    return (
      <span
        data-no-translate="1"
        title={tooltip}
        aria-label={tooltip}
        style={accentStyle}
        className={`rv-vendor-badge inline-flex items-center justify-center rounded-md border border-slate-200 bg-slate-50 text-slate-800 transition-colors align-middle shrink-0 ${
          isSm ? "h-7 w-7" : "h-6 w-6"
        }`}
      >
        <VendorGlyph
          vendorKey={key}
          className={isSm ? "h-[18px] w-[18px] shrink-0" : "h-4 w-4 shrink-0"}
        />
      </span>
    );
  }

  return (
    <span
      data-no-translate="1"
      title={tooltip}
      style={accentStyle}
      className={`rv-vendor-badge inline-flex items-center rounded-md border border-slate-200 bg-slate-50 font-semibold text-slate-800 leading-none whitespace-nowrap align-middle shrink-0 transition-colors ${
        isSm ? "h-7 px-2.5 gap-1.5 text-[11.5px]" : "h-6 px-2 gap-1.5 text-[11px]"
      }`}
    >
      <VendorGlyph vendorKey={key} className="h-[18px] w-[18px] shrink-0" />
      {cleanModel ? (
        modelMentionsVendor ? (
          <span>{cleanModel.length > 24 ? `${cleanModel.slice(0, 22)}…` : cleanModel}</span>
        ) : (
          <span className="inline-flex items-center gap-1">
            <span>{meta.short}</span>
            <span className="opacity-70 font-medium">{trimmedModel}</span>
          </span>
        )
      ) : (
        <span>{meta.short}</span>
      )}
    </span>
  );
}
