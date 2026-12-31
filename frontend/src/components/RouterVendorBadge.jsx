import React, { useState } from "react";

export const ROUTER_VENDOR_OPTIONS = [
  { value: "", label: "Auto-detect from MAC / ARP (RA if unknown)" },
  { value: "mikrotik", label: "MikroTik (RouterOS)" },
  { value: "cisco", label: "Cisco (IOS / XR / NX-OS)" },
  { value: "juniper", label: "Juniper Networks (Junos)" },
  { value: "arista", label: "Arista Networks (EOS)" },
  { value: "nokia", label: "Nokia (SR OS)" },
  { value: "huawei", label: "Huawei (VRP)" },
  { value: "brocade", label: "Brocade (NetIron / SLX)" },
  { value: "extreme", label: "Extreme Networks" },
  { value: "fortinet", label: "Fortinet (FortiGate)" },
  { value: "ubnt", label: "Ubiquiti (EdgeOS / UniFi)" },
  { value: "proxmox", label: "Proxmox VE" },
  { value: "vmware", label: "VMware ESXi" },
  { value: "xen", label: "Xen Hypervisor" },
  { value: "supermicro", label: "Supermicro" },
  { value: "dell", label: "Dell (OS10 / PowerEdge)" },
  { value: "hpe", label: "HPE (Aruba / ProLiant)" },
  { value: "intel", label: "Intel NIC" },
  { value: "nvidia", label: "NVIDIA / Mellanox" },
  { value: "broadcom", label: "Broadcom NIC" },
  { value: "solarflare", label: "Solarflare / AMD NIC" },
  { value: "edgecore", label: "Edgecore" },
  { value: "fs", label: "FS.com" },
  { value: "alcatel", label: "Alcatel-Lucent" },
  { value: "ericsson", label: "Ericsson" },
  { value: "netgear", label: "Netgear" },
  { value: "nic", label: "Generic Hardware NIC" },
  { value: "private-localadmin", label: "Private / Locally Administered MAC" },
  { value: "random", label: "Random / Unknown (RA)" },
  { value: "nsa", label: "NSA / Appliance" },
  { value: "apple", label: "Apple" },
  { value: "microsoft", label: "Microsoft (Hyper-V)" },
  { value: "google", label: "Google" },
  { value: "linux", label: "Linux / x86" },
  { value: "debian", label: "Debian Linux" },
  { value: "ubuntu", label: "Ubuntu Server" },
  { value: "alma", label: "AlmaLinux" },
  { value: "centos", label: "CentOS / CentOS Stream" },
  { value: "rhel", label: "Red Hat Enterprise Linux (RHEL)" },
  { value: "opensuse", label: "openSUSE / SLES" },
  { value: "rocky", label: "Rocky Linux" },
  { value: "freebsd", label: "FreeBSD" },
  { value: "vyos", label: "VyOS" },
  { value: "sonic", label: "SONiC / Enterprise SONiC" },
  { value: "cumulus", label: "NVIDIA Cumulus Linux" },
  { value: "mellanox", label: "NVIDIA Mellanox ConnectX / BlueField DPU" },
  { value: "nvidia-gpu", label: "NVIDIA GPU (H100 / H200 / B200 / GPUDirect RDMA)" },
  { value: "frr", label: "FRRouting (FRR)" },
  { value: "bird", label: "BIRD" },
  { value: "opnsense", label: "OPNsense" },
  { value: "pfsense", label: "pfSense" },
  { value: "kvm", label: "KVM / QEMU" },
];

/* Bundled 48x48 authentic BGP-style PNG icons in /public/brand/vendors/*.png */
export const PNG_VENDOR_ICONS = new Set([
  "alcatel",
  "apple",
  "arista",
  "broadcom",
  "brocade",
  "cisco",
  "dell",
  "edgecore",
  "ericsson",
  "extreme",
  "fortinet",
  "fs",
  "google",
  "hpe",
  "huawei",
  "intel",
  "juniper",
  "microsoft",
  "mikrotik",
  "netgear",
  "nic",
  "nokia",
  "nsa",
  "nvidia",
  "private-localadmin",
  "proxmox",
  "random",
  "solarflare",
  "supermicro",
  "ubnt",
  "vmware",
  "xen",
]);

const VENDOR_META = {
  mikrotik: { label: "MikroTik", short: "MikroTik", png: "mikrotik" },
  cisco: { label: "Cisco", short: "Cisco", png: "cisco" },
  juniper: { label: "Juniper Networks", short: "Juniper", png: "juniper" },
  arista: { label: "Arista Networks", short: "Arista", png: "arista" },
  nokia: { label: "Nokia", short: "Nokia", png: "nokia" },
  huawei: { label: "Huawei", short: "Huawei", png: "huawei" },
  brocade: { label: "Brocade", short: "Brocade", png: "brocade" },
  extreme: { label: "Extreme Networks", short: "Extreme", png: "extreme" },
  fortinet: { label: "Fortinet", short: "Fortinet", png: "fortinet" },
  ubnt: { label: "Ubiquiti", short: "Ubiquiti", png: "ubnt" },
  proxmox: { label: "Proxmox VE", short: "Proxmox", png: "proxmox" },
  vmware: { label: "VMware ESXi", short: "VMware", png: "vmware" },
  xen: { label: "Xen Hypervisor", short: "Xen", png: "xen" },
  supermicro: { label: "Supermicro", short: "Supermicro", png: "supermicro" },
  dell: { label: "Dell", short: "Dell", png: "dell" },
  hpe: { label: "HPE", short: "HPE", png: "hpe" },
  intel: { label: "Intel NIC", short: "Intel", png: "intel" },
  nvidia: { label: "NVIDIA / Mellanox", short: "NVIDIA", png: "nvidia" },
  broadcom: { label: "Broadcom NIC", short: "Broadcom", png: "broadcom" },
  solarflare: { label: "Solarflare NIC", short: "Solarflare", png: "solarflare" },
  edgecore: { label: "Edgecore", short: "Edgecore", png: "edgecore" },
  fs: { label: "FS.com", short: "FS.com", png: "fs" },
  alcatel: { label: "Alcatel-Lucent", short: "Alcatel", png: "alcatel" },
  ericsson: { label: "Ericsson", short: "Ericsson", png: "ericsson" },
  netgear: { label: "Netgear", short: "Netgear", png: "netgear" },
  nic: { label: "Hardware NIC", short: "NIC", png: "nic" },
  "private-localadmin": { label: "Private / Locally Administered", short: "Private LAA", png: "private-localadmin" },
  random: { label: "Unknown / Random MAC", short: "Unknown", png: "random" },
  nsa: { label: "NSA / Appliance", short: "NSA", png: "nsa" },
  apple: { label: "Apple", short: "Apple", png: "apple" },
  microsoft: { label: "Microsoft", short: "Microsoft", png: "microsoft" },
  google: { label: "Google", short: "Google", png: "google" },
  /* Software / OS platforms mapped to authentic NIC/platform icon or crisp badge */
  linux: { label: "Linux / x86", short: "Linux", png: "nic" },
  ubuntu: { label: "Ubuntu", short: "Ubuntu", png: "nic" },
  debian: { label: "Debian", short: "Debian", png: "nic" },
  freebsd: { label: "FreeBSD", short: "FreeBSD", png: "nic" },
  opnsense: { label: "OPNsense", short: "OPNsense", png: "nic" },
  pfsense: { label: "pfSense", short: "pfSense", png: "nic" },
  rocky: { label: "Rocky Linux", short: "Rocky", png: "nic" },
  alma: { label: "AlmaLinux", short: "AlmaLinux", png: "nic" },
  centos: { label: "CentOS / Stream", short: "CentOS", png: "nic" },
  rhel: { label: "Red Hat Enterprise Linux", short: "RHEL", png: "nic" },
  opensuse: { label: "openSUSE / SLES", short: "openSUSE", png: "nic" },
  sonic: { label: "SONiC NOS", short: "SONiC", png: "nic" },
  cumulus: { label: "NVIDIA Cumulus Linux", short: "Cumulus", png: "nvidia" },
  mellanox: { label: "NVIDIA Mellanox ConnectX / BlueField", short: "Mellanox", png: "nvidia" },
  "nvidia-gpu": { label: "NVIDIA GPU / GPUDirect RDMA", short: "NVIDIA GPU", png: "nvidia" },
  alpine: { label: "Alpine Linux", short: "Alpine", png: "nic" },
  vyos: { label: "VyOS", short: "VyOS", png: "nic" },
  frr: { label: "FRRouting", short: "FRR", png: "nic" },
  bird: { label: "BIRD", short: "BIRD", png: "nic" },
  kvm: { label: "KVM / QEMU", short: "KVM", png: "private-localadmin" },
};

const VENDOR_ALIASES = {
  "proxmox-ve": "proxmox",
  pve: "proxmox",
  routeros: "mikrotik",
  routerboard: "mikrotik",
  "mikrotik-routeros": "mikrotik",
  ccr: "mikrotik",
  crs: "mikrotik",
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
  "alcatel-lucent": "alcatel",
  sros: "nokia",
  "sr-os": "nokia",
  fortigate: "fortinet",
  fortios: "fortinet",
  ubiquiti: "ubnt",
  unifi: "ubnt",
  edgerouter: "ubnt",
  edgeos: "ubnt",
  foundry: "brocade",
  "extreme-networks": "extreme",
  "extreme-brocade": "extreme",
  slx: "brocade",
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
  hp: "hpe",
  aruba: "hpe",
  "hp-enterprise": "hpe",
  "intel-nic": "intel",
  "broadcom-nic": "broadcom",
  "edge-core": "edgecore",
  accton: "edgecore",
  fiberstore: "fs",
  localadmin: "private-localadmin",
  "private-mac": "private-localadmin",
  laa: "private-localadmin",
  unknown: "random",
  "hyper-v": "microsoft",
  hyperv: "microsoft",
};

const MATCH_KEYS_ORDERED = Object.keys(VENDOR_META).sort((a, b) => {
  if (a === "nic" || a === "linux" || a === "random") return 1;
  if (b === "nic" || b === "linux" || b === "random") return -1;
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
  return "";
}

export function getVendorIconUrl(vendorKey) {
  const key = normalizeVendorKey(vendorKey);
  if (!key) return "/brand/vendors/random.png";
  const meta = VENDOR_META[key];
  const pngName = meta?.png || (PNG_VENDOR_ICONS.has(key) ? key : "random");
  return `/brand/vendors/${pngName}.png`;
}

export function VendorGlyph({ vendorKey, className = "h-4 w-4", title }) {
  const src = getVendorIconUrl(vendorKey);
  const [failed, setFailed] = useState(false);
  return (
    <img
      src={failed ? "/brand/vendors/random.png" : src}
      onError={() => setFailed(true)}
      alt={title || vendorKey || "Unknown device"}
      width={18}
      height={18}
      loading="lazy"
      decoding="async"
      className={`object-contain shrink-0 rounded-[2px] ${className}`}
    />
  );
}

/** Crisp ISO-2 Country Flag (bundled from /brand/flags/{CC}.png) */
export function CountryFlag({ country, size = "sm", className = "" }) {
  const cc = typeof country === "string" ? country.trim().toUpperCase().slice(0, 2) : "";
  const [failed, setFailed] = useState(false);
  if (!cc || cc.length !== 2 || !/^[A-Z]{2}$/.test(cc) || failed) return null;

  const dim = size === "md" ? "h-[15px] w-[22px]" : size === "xs" ? "h-[11px] w-[16px]" : "h-[13px] w-[19px]";
  return (
    <img
      src={`/brand/flags/${cc}.png`}
      onError={() => setFailed(true)}
      alt={cc}
      title={`Country: ${cc}`}
      width={20}
      height={14}
      loading="lazy"
      decoding="async"
      data-no-translate="1"
      className={`inline-block shrink-0 rounded-[2px] border border-slate-200/80 dark:border-slate-700/80 object-cover align-middle shadow-[0_0_0_0.5px_rgba(0,0,0,0.06)] ${dim} ${className}`}
    />
  );
}

/** Crisp BGP.tools-style green Route Server (`RS`) square icon */
export function RouteServerBadge({ active = false, size = "sm", className = "" }) {
  if (!active) return null;
  const dim =
    size === "md"
      ? "h-[18px] min-w-[20px] px-1 text-[10px]"
      : size === "xs"
      ? "h-[15px] min-w-[16px] px-0.5 text-[8.5px]"
      : "h-[17px] min-w-[18px] px-1 text-[9.5px]";
  return (
    <span
      data-no-translate="1"
      title="Connected to IXP Route Server (Multilateral Peering)"
      aria-label="Route Server Peer"
      className={`inline-flex items-center justify-center rounded-[3px] bg-[#2e7d5b] text-white font-mono font-extrabold tracking-tight leading-none align-middle shrink-0 select-none ${dim} ${className}`}
    >
      RS
    </span>
  );
}

/**
 * Compact BGP.tools-style horizontal icon strip: [Country Flag] [Router / NIC / RA Icon] [RS Badge]
 */
export function AsnIconStrip({ country, vendor, model, rsClient = false, size = "sm", showFallback = true }) {
  const key = normalizeVendorKey(vendor);
  const resolvedKey = key || (showFallback ? "random" : "");
  const meta = VENDOR_META[resolvedKey] || { label: "Unknown / Random Device", short: "Unknown" };
  const cleanModel = typeof model === "string" ? model.trim() : "";
  const tooltip = key
    ? cleanModel && !cleanModel.toLowerCase().includes(meta.short.toLowerCase())
      ? `${meta.label} — ${cleanModel}`
      : cleanModel || meta.label
    : "Unknown / Random Device (No MAC OUI detected)";
  const iconDim = size === "md" ? "h-[18px] w-[18px]" : size === "xs" ? "h-[15px] w-[15px]" : "h-[17px] w-[17px]";

  return (
    <span className="inline-flex items-center gap-1 align-middle shrink-0" data-no-translate="1">
      <CountryFlag country={country} size={size} />
      {resolvedKey && (
        <span
          title={tooltip}
          aria-label={tooltip}
          className="inline-flex items-center justify-center shrink-0 align-middle"
        >
          <VendorGlyph vendorKey={resolvedKey} className={iconDim} title={tooltip} />
        </span>
      )}
      <RouteServerBadge active={Boolean(rsClient)} size={size} />
    </span>
  );
}

export default function RouterVendorBadge({
  vendor,
  model,
  country,
  rsClient = false,
  compact = false,
  size = "xs",
  showFallback = true,
  showRs = false,
}) {
  const key = normalizeVendorKey(vendor);
  if (!key && !showFallback) return null;

  const resolvedKey = key || "random";
  const meta = VENDOR_META[resolvedKey] || {
    label: String(vendor || "Unknown / Random Device").trim(),
    short: String(vendor || "Unknown").trim(),
  };

  const cleanModel = typeof model === "string" ? model.trim() : "";
  const modelMentionsVendor =
    cleanModel &&
    (cleanModel.toLowerCase().includes(meta.short.toLowerCase()) ||
      cleanModel.toLowerCase().includes(meta.label.toLowerCase()));

  const tooltip = !key
    ? "Unknown / Random Device (No vendor OUI detected)"
    : cleanModel
    ? modelMentionsVendor
      ? cleanModel
      : `${meta.label} — ${cleanModel}`
    : meta.label;

  const trimmedModel = cleanModel.length > 18 ? `${cleanModel.slice(0, 16)}…` : cleanModel;
  const isSm = size === "sm";

  if (compact) {
    return (
      <span className="inline-flex items-center gap-1 align-middle shrink-0" data-no-translate="1">
        {country ? <CountryFlag country={country} size={isSm ? "sm" : "xs"} /> : null}
        <span
          title={tooltip}
          aria-label={tooltip}
          className="inline-flex items-center justify-center align-middle shrink-0"
        >
          <VendorGlyph
            vendorKey={resolvedKey}
            className={isSm ? "h-[18px] w-[18px]" : "h-[16px] w-[16px]"}
            title={tooltip}
          />
        </span>
        {showRs ? <RouteServerBadge active={Boolean(rsClient)} size={isSm ? "sm" : "xs"} /> : null}
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 align-middle shrink-0" data-no-translate="1">
      {country ? <CountryFlag country={country} size={isSm ? "sm" : "xs"} /> : null}
      <span
        title={tooltip}
        className={`rv-vendor-badge inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/80 font-semibold text-slate-800 dark:text-slate-100 leading-none whitespace-nowrap align-middle shrink-0 transition-colors ${
          isSm ? "h-6 px-1.5 gap-1.5 text-[11px]" : "h-5 px-1.5 gap-1 text-[10.5px]"
        }`}
      >
        <VendorGlyph
          vendorKey={resolvedKey}
          className={isSm ? "h-4 w-4" : "h-3.5 w-3.5"}
          title={tooltip}
        />
        {key ? (
          cleanModel ? (
            <>
              {!modelMentionsVendor && <span>{meta.short}</span>}
              <span className="font-mono font-medium opacity-75">{trimmedModel}</span>
            </>
          ) : (
            <span>{meta.short}</span>
          )
        ) : (
          <span className="font-mono text-[10px] opacity-70">RA</span>
        )}
      </span>
      {showRs ? <RouteServerBadge active={Boolean(rsClient)} size={isSm ? "sm" : "xs"} /> : null}
    </span>
  );
}
