import React from "react";

export const ROUTER_VENDOR_OPTIONS = [
  { value: "", label: "Auto-detect from MAC / ARP" },
  { value: "mikrotik", label: "MikroTik (RouterOS)" },
  { value: "proxmox", label: "Proxmox VE" },
  { value: "ubuntu", label: "Ubuntu" },
  { value: "debian", label: "Debian" },
  { value: "vyos", label: "VyOS" },
  { value: "frr", label: "FRRouting" },
  { value: "bird", label: "BIRD" },
  { value: "cisco", label: "Cisco" },
  { value: "juniper", label: "Juniper" },
  { value: "arista", label: "Arista" },
  { value: "huawei", label: "Huawei" },
  { value: "nokia", label: "Nokia" },
  { value: "fortinet", label: "Fortinet" },
  { value: "ubiquiti", label: "Ubiquiti" },
  { value: "extreme", label: "Extreme / Brocade" },
  { value: "vmware", label: "VMware ESXi" },
  { value: "kvm", label: "KVM / QEMU" },
  { value: "nvidia", label: "NVIDIA / Mellanox" },
  { value: "dell", label: "Dell" },
  { value: "supermicro", label: "Supermicro" },
  { value: "linux", label: "Linux / x86" },
];

const VENDOR_META = {
  proxmox: { label: "Proxmox VE", short: "Proxmox" },
  mikrotik: { label: "MikroTik", short: "MikroTik" },
  ubuntu: { label: "Ubuntu", short: "Ubuntu" },
  debian: { label: "Debian", short: "Debian" },
  vyos: { label: "VyOS", short: "VyOS" },
  frr: { label: "FRRouting", short: "FRR" },
  bird: { label: "BIRD", short: "BIRD" },
  cisco: { label: "Cisco", short: "Cisco" },
  juniper: { label: "Juniper", short: "Juniper" },
  arista: { label: "Arista", short: "Arista" },
  huawei: { label: "Huawei", short: "Huawei" },
  nokia: { label: "Nokia", short: "Nokia" },
  fortinet: { label: "Fortinet", short: "Fortinet" },
  ubiquiti: { label: "Ubiquiti", short: "Ubiquiti" },
  extreme: { label: "Extreme / Brocade", short: "Extreme" },
  vmware: { label: "VMware ESXi", short: "VMware" },
  kvm: { label: "KVM / QEMU", short: "KVM" },
  nvidia: { label: "NVIDIA / Mellanox", short: "NVIDIA" },
  dell: { label: "Dell", short: "Dell" },
  supermicro: { label: "Supermicro", short: "Supermicro" },
  linux: { label: "Linux / x86", short: "Linux" },
};

const VENDOR_ALIASES = {
  "proxmox-ve": "proxmox",
  pve: "proxmox",
  routeros: "mikrotik",
  routerboard: "mikrotik",
  "mikrotik-routeros": "mikrotik",
  "ubuntu-linux": "ubuntu",
  "debian-linux": "debian",
  vyatta: "vyos",
  frrouting: "frr",
  quagga: "frr",
  bird2: "bird",
  "bird-bgp": "bird",
  "cisco-ios": "cisco",
  "cisco-xr": "cisco",
  "cisco-nxos": "cisco",
  "ios-xr": "cisco",
  "nx-os": "cisco",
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
  centos: "linux",
  rocky: "linux",
  alma: "linux",
  redhat: "linux",
  rhel: "linux",
  alpine: "linux",
  freebsd: "linux",
  openbsd: "linux",
  opnsense: "linux",
  pfsense: "linux",
};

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
  for (const key of Object.keys(VENDOR_META)) {
    if (cleaned.includes(key)) return key;
  }
  return cleaned;
}

function VendorGlyph({ vendorKey, className }) {
  switch (vendorKey) {
    case "proxmox":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M2.5 5.5L9 12L2.5 18.5H6.2L11.2 13.5C11.9 12.8 11.9 11.2 11.2 10.5L6.2 5.5H2.5Z"
            fill="#E57000"
          />
          <path
            d="M21.5 5.5L15 12L21.5 18.5H17.8L12.8 13.5C12.1 12.8 12.1 11.2 12.8 10.5L17.8 5.5H21.5Z"
            fill="#E57000"
          />
          <path
            d="M7.6 3.2L12 7.6L16.4 3.2H13.5L12 4.7L10.5 3.2H7.6Z"
            fill="currentColor"
            fillOpacity="0.82"
          />
          <path
            d="M7.6 20.8L12 16.4L16.4 20.8H13.5L12 19.3L10.5 20.8H7.6Z"
            fill="currentColor"
            fillOpacity="0.82"
          />
        </svg>
      );

    case "mikrotik":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3 18.6V5.8L12 13.3L21 5.8V18.6H17.9V11.8L12 16.7L6.1 11.8V18.6H3Z"
            fill="currentColor"
          />
          <path d="M12 2.8L14.3 5.1L12 7.4L9.7 5.1Z" fill="#10B981" />
          <rect x="3" y="19.6" width="18" height="1.9" rx="0.95" fill="#10B981" />
        </svg>
      );

    case "ubuntu":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="6.6"
            fill="none"
            stroke="#E95420"
            strokeWidth="2.4"
            strokeDasharray="10.2 3.62"
            strokeDashoffset="1.8"
          />
          <circle cx="4.5" cy="12" r="2.2" fill="#E95420" />
          <circle cx="15.8" cy="5.5" r="2.2" fill="#E95420" />
          <circle cx="15.8" cy="18.5" r="2.2" fill="#E95420" />
        </svg>
      );

    case "debian":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12.7 13.7C11.1 13.7 10.2 12.5 10.6 10.9C11 9.3 12.8 8.6 14.3 9.3C16.1 10.2 16.7 12.6 15.6 14.5C14.1 16.9 10.7 17.5 8.5 15.7C5.8 13.6 5.4 9.5 7.5 6.7C10 3.5 14.8 3.2 17.9 5.9C20.2 8 20.6 11.7 19.1 14.7C17.6 17.7 14.2 19.9 10.4 20.1"
            fill="none"
            stroke="#D70A53"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case "vyos":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 2.5L20 5.6V12.2C20 16.8 16.5 20.2 12 21.8C7.5 20.2 4 16.8 4 12.2V5.6L12 2.5Z"
            fill="#F59E0B"
            fillOpacity="0.16"
            stroke="#F59E0B"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M8.1 8.4L12 16.5L15.9 8.4"
            fill="none"
            stroke="#F59E0B"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "cisco":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="2.4" y="10.8" width="2.5" height="6.2" rx="1.25" fill="#049FD9" />
          <rect x="6.55" y="7.8" width="2.5" height="10.4" rx="1.25" fill="#049FD9" />
          <rect x="10.75" y="4.2" width="2.5" height="15.6" rx="1.25" fill="#049FD9" />
          <rect x="14.95" y="7.8" width="2.5" height="10.4" rx="1.25" fill="#049FD9" />
          <rect x="19.1" y="10.8" width="2.5" height="6.2" rx="1.25" fill="#049FD9" />
        </svg>
      );

    case "juniper":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 2.5L21.5 12L12 21.5L2.5 12L12 2.5Z"
            fill="#0D9488"
            fillOpacity="0.16"
            stroke="#0D9488"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M13.9 7.5V14.1C13.9 15.7 12.7 16.8 11.1 16.8C9.8 16.8 8.9 16 8.5 14.9"
            fill="none"
            stroke="#0D9488"
            strokeWidth="2.3"
            strokeLinecap="round"
          />
        </svg>
      );

    case "arista":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M2.6 16.8L8.4 7.2L13.3 14L16.4 9.5L21.4 16.8"
            fill="none"
            stroke="#2563EB"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M4.6 19.6C8.4 18.2 15.6 18.2 19.4 19.6"
            fill="none"
            stroke="#60A5FA"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case "huawei":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path d="M12 18.6C10.8 14.2 10.9 8.2 12 4C13.1 8.2 13.2 14.2 12 18.6Z" fill="#CF0A2C" />
          <path d="M11.1 18.8C8.3 15.1 6.3 10.6 5.5 6.4C8.4 9.3 10.4 13.9 11.1 18.8Z" fill="#E11D48" />
          <path d="M12.9 18.8C15.7 15.1 17.7 10.6 18.5 6.4C15.6 9.3 13.6 13.9 12.9 18.8Z" fill="#E11D48" />
          <path d="M10.4 19.2C6.8 17.5 3.9 14.9 2.3 12C5.4 12.8 8.3 15.4 10.4 19.2Z" fill="#CF0A2C" />
          <path d="M13.6 19.2C17.2 17.5 20.1 14.9 21.7 12C18.6 12.8 15.7 15.4 13.6 19.2Z" fill="#CF0A2C" />
        </svg>
      );

    case "nokia":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M4 18.5V5.5H7.6L16.4 14.1V5.5H20V18.5H16.4L7.6 9.9V18.5H4Z"
            fill="#2563EB"
          />
        </svg>
      );

    case "fortinet":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect x="9.5" y="2.5" width="5" height="3.4" rx="0.9" fill="#EE3124" />
          <rect x="9.5" y="18.1" width="5" height="3.4" rx="0.9" fill="#EE3124" />
          <rect x="2.5" y="9.5" width="3.4" height="5" rx="0.9" fill="#EE3124" />
          <rect x="18.1" y="9.5" width="3.4" height="5" rx="0.9" fill="#EE3124" />
          <rect x="4.5" y="4.5" width="3.8" height="3.8" rx="0.9" fill="#EE3124" />
          <rect x="15.7" y="4.5" width="3.8" height="3.8" rx="0.9" fill="#EE3124" />
          <rect x="4.5" y="15.7" width="3.8" height="3.8" rx="0.9" fill="#EE3124" />
          <rect x="15.7" y="15.7" width="3.8" height="3.8" rx="0.9" fill="#EE3124" />
        </svg>
      );

    case "ubiquiti":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M6.2 5.4V13.4C6.2 16.7 8.8 19.2 12 19.2C15.2 19.2 17.8 16.7 17.8 13.4V9.4"
            fill="none"
            stroke="#0559C9"
            strokeWidth="2.8"
            strokeLinecap="round"
          />
          <rect x="16" y="4" width="2.6" height="2.6" rx="0.5" fill="#38BDF8" />
          <rect x="19.1" y="6.6" width="2.3" height="2.3" rx="0.5" fill="#0559C9" />
        </svg>
      );

    case "vmware":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3.5"
            y="3.5"
            width="11.2"
            height="11.2"
            rx="2.3"
            fill="none"
            stroke="#64748B"
            strokeWidth="2.2"
          />
          <rect
            x="9.3"
            y="9.3"
            width="11.2"
            height="11.2"
            rx="2.3"
            fill="none"
            stroke="#0EA5E9"
            strokeWidth="2.2"
          />
        </svg>
      );

    case "kvm":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M12 3.2L20.5 7.8L12 12.4L3.5 7.8L12 3.2Z"
            fill="#8B5CF6"
            fillOpacity="0.25"
            stroke="#8B5CF6"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <path
            d="M3.5 12.2L12 16.8L20.5 12.2"
            fill="none"
            stroke="#8B5CF6"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3.5 16.4L12 21L20.5 16.4"
            fill="none"
            stroke="#A78BFA"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "frr":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="9"
            fill="#0284C7"
            fillOpacity="0.14"
            stroke="#0284C7"
            strokeWidth="1.9"
          />
          <path
            d="M7.2 9.4H16.2M14 7.1L16.5 9.4L14 11.7"
            fill="none"
            stroke="#0284C7"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M16.8 14.6H7.8M10 12.3L7.5 14.6L10 16.9"
            fill="none"
            stroke="#38BDF8"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );

    case "bird":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3 16.5L9.5 11L6.2 5.2L15.4 9.2L21 7.2L17.4 13.6C15.5 17 11.4 18.8 7.2 18.4L3 16.5Z"
            fill="#0EA5E9"
            fillOpacity="0.22"
            stroke="#0EA5E9"
            strokeWidth="1.9"
            strokeLinejoin="round"
          />
          <circle cx="15.2" cy="11.2" r="1.2" fill="#0EA5E9" />
        </svg>
      );

    case "extreme":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M5 4.8L12 12L5 19.2M19 4.8L12 12L19 19.2"
            fill="none"
            stroke="#9333EA"
            strokeWidth="2.8"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <circle cx="12" cy="12" r="2.2" fill="#C084FC" />
        </svg>
      );

    case "nvidia":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <path
            d="M3.2 12.2C5.4 8 9 6 12.6 6C16.2 6 19.2 8.2 21 12.2C18.8 16.2 15.6 18.2 12 18.2C8.4 18.2 5.2 16 3.2 12.2Z"
            fill="#76B900"
            fillOpacity="0.18"
            stroke="#76B900"
            strokeWidth="2"
            strokeLinejoin="round"
          />
          <circle cx="12.2" cy="12.1" r="2.9" fill="#76B900" />
        </svg>
      );

    case "dell":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <circle
            cx="12"
            cy="12"
            r="9.2"
            fill="#007DB8"
            fillOpacity="0.14"
            stroke="#007DB8"
            strokeWidth="2"
          />
          <path
            d="M8.4 14.5L13.5 9.4M9.8 15.9L14.9 10.8M11.2 17.3L16.3 12.2M7.8 13.8L11.8 17.8"
            fill="none"
            stroke="#007DB8"
            strokeWidth="2"
            strokeLinecap="round"
          />
        </svg>
      );

    case "supermicro":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3.2"
            y="4.5"
            width="17.6"
            height="5.4"
            rx="1.4"
            fill="#0284C7"
            fillOpacity="0.18"
            stroke="#0284C7"
            strokeWidth="1.8"
          />
          <rect
            x="3.2"
            y="14.1"
            width="17.6"
            height="5.4"
            rx="1.4"
            fill="#0284C7"
            fillOpacity="0.18"
            stroke="#0284C7"
            strokeWidth="1.8"
          />
          <circle cx="6.8" cy="7.2" r="1.2" fill="#EF4444" />
          <circle cx="6.8" cy="16.8" r="1.2" fill="#10B981" />
          <path d="M10.5 7.2H17.6M10.5 16.8H17.6" stroke="#0284C7" strokeWidth="1.9" strokeLinecap="round" />
        </svg>
      );

    case "linux":
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3"
            y="4.2"
            width="18"
            height="15.6"
            rx="2.6"
            fill="currentColor"
            fillOpacity="0.08"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <path
            d="M7.2 9.4L10.6 12.1L7.2 14.8"
            fill="none"
            stroke="#EAB308"
            strokeWidth="2.2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path d="M12.5 14.8H16.8" stroke="#EAB308" strokeWidth="2.2" strokeLinecap="round" />
        </svg>
      );

    default:
      return (
        <svg viewBox="0 0 24 24" className={className} aria-hidden="true">
          <rect
            x="3"
            y="8"
            width="18"
            height="8"
            rx="2"
            fill="currentColor"
            fillOpacity="0.1"
            stroke="currentColor"
            strokeWidth="1.9"
          />
          <circle cx="7.2" cy="12" r="1.2" fill="#10B981" />
          <circle cx="11" cy="12" r="1.2" fill="#0EA5E9" />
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

  const pillText = cleanModel
    ? cleanModel.length > 22
      ? `${cleanModel.slice(0, 20)}…`
      : cleanModel
    : meta.short;

  const isSm = size === "sm";

  if (compact) {
    return (
      <span
        data-no-translate="1"
        title={tooltip}
        aria-label={tooltip}
        className={`inline-flex items-center justify-center rounded border border-slate-200 bg-slate-50 text-slate-700 hover:border-slate-300 transition-colors align-middle shrink-0 ${
          isSm ? "h-6 w-6" : "h-5 w-5"
        }`}
      >
        <VendorGlyph vendorKey={key} className={isSm ? "h-4 w-4 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
      </span>
    );
  }

  return (
    <span
      data-no-translate="1"
      title={tooltip}
      className={`inline-flex items-center rounded border border-slate-200 bg-slate-50 font-medium text-slate-700 leading-none whitespace-nowrap align-middle shrink-0 ${
        isSm ? "h-6 px-2 gap-1.5 text-[11px] rounded-md" : "h-5 px-1.5 gap-1 text-[10px]"
      }`}
    >
      <VendorGlyph vendorKey={key} className={isSm ? "h-3.5 w-3.5 shrink-0" : "h-3.5 w-3.5 shrink-0"} />
      <span>{pillText}</span>
    </span>
  );
}
