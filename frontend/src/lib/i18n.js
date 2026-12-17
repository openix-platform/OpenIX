import React, { createContext, useCallback, useContext, useEffect, useState } from "react";

// spriteIdx maps each language to its exact cell in /flags/eu30-sprite.webp (6x5 grid)
// Order: English first, European languages prioritized, Turkish placed last (bottom-right)
export const EU_LANGS = [
  { code: "en", label: "EN", name: "English", spriteIdx: 1 },
  { code: "de", label: "DE", name: "Deutsch", spriteIdx: 2 },
  { code: "fr", label: "FR", name: "Français", spriteIdx: 3 },
  { code: "nl", label: "NL", name: "Nederlands", spriteIdx: 6 },
  { code: "es", label: "ES", name: "Español", spriteIdx: 4 },
  { code: "it", label: "IT", name: "Italiano", spriteIdx: 5 },
  { code: "pl", label: "PL", name: "Polski", spriteIdx: 8 },
  { code: "sv", label: "SV", name: "Svenska", spriteIdx: 12 },
  { code: "da", label: "DA", name: "Dansk", spriteIdx: 13 },
  { code: "fi", label: "FI", name: "Suomi", spriteIdx: 14 },
  { code: "no", label: "NO", name: "Norsk", spriteIdx: 15 },
  { code: "pt", label: "PT", name: "Português", spriteIdx: 7 },
  { code: "cs", label: "CS", name: "Čeština", spriteIdx: 9 },
  { code: "sk", label: "SK", name: "Slovenčina", spriteIdx: 10 },
  { code: "hu", label: "HU", name: "Magyar", spriteIdx: 11 },
  { code: "ro", label: "RO", name: "Română", spriteIdx: 20 },
  { code: "bg", label: "BG", name: "Български", spriteIdx: 21 },
  { code: "el", label: "EL", name: "Ελληνικά", spriteIdx: 22 },
  { code: "hr", label: "HR", name: "Hrvatski", spriteIdx: 23 },
  { code: "sl", label: "SL", name: "Slovenščina", spriteIdx: 24 },
  { code: "sr", label: "SR", name: "Српски", spriteIdx: 25 },
  { code: "bs", label: "BS", name: "Bosanski", spriteIdx: 26 },
  { code: "sq", label: "SQ", name: "Shqip", spriteIdx: 27 },
  { code: "et", label: "ET", name: "Eesti", spriteIdx: 17 },
  { code: "lv", label: "LV", name: "Latviešu", spriteIdx: 18 },
  { code: "lt", label: "LT", name: "Lietuvių", spriteIdx: 19 },
  { code: "is", label: "IS", name: "Íslenska", spriteIdx: 16 },
  { code: "mt", label: "MT", name: "Malti", spriteIdx: 29 },
  { code: "uk", label: "UK", name: "Українська", spriteIdx: 28 },
  { code: "tr", label: "TR", name: "Türkçe", spriteIdx: 0 },
];

const TR = {
  "nav.dashboard": "Genel Bakış",
  "nav.members": "Üyeler & ASN",
  "nav.graphs": "Trafik Grafikleri",
  "nav.lg": "Looking Glass",
  "nav.matrix": "Peering Matrix",
  "nav.switches": "Switch & Portlar",
  "nav.patch": "Patch Panel",
  "nav.facilities": "Veri Merkezleri & Kabinler",
  "nav.vlans": "VLAN & IP Havuzları",
  "nav.audit_logs": "Denetim Kayıtları",
  "nav.rs": "Route Server & RPKI",
  "nav.ixf": "IX-F Export",
  "nav.tickets": "Destek Talepleri",
  "nav.apidocs": "API & Anahtarlar",
  "nav.policies": "Politikalar",
  "nav.guide": "Yönetici Kılavuzu",
  "nav.profile": "Profil",
  "nav.users": "Kullanıcılar & Roller",
  "nav.settings": "Ayarlar",
  "menu.exchange": "Portal & Destek",
  "menu.peering": "Peering & Ağ",
  "menu.admin": "Yönetici Paneli",
  "mob.home": "Özet",
  "mob.members": "Üyeler",
  "mob.graphs": "Grafikler",
  "mob.tools": "Araçlar",
  "mob.menu": "Menü",
  "dash.no_traffic_title": "Henüz gerçek trafik ölçümü yok",
  "dash.no_traffic_desc": "Canlı port sayaçlarını toplamak için Switch & Portlar bölümünden bir MikroTik RouterOS (SSH/REST) veya SNMP v2c cihazı bağlayın.",
  "dash.connect_sw": "Switch / Router Bağla →",
  "dash.no_members": "Henüz bağlı üye yok. Manuel ekleyin veya PeeringDB'den doğrudan içe aktarın.",
  "dash.go_members": "Üyelere Git →",
  "dash.no_switches": "Henüz bağlı fiziksel switch yok. Canlı telemetri için MikroTik veya SNMP v2c cihazı bağlayın.",
  "notif.title": "Uptime & Peering Bildirimleri",
  "notif.mark_all": "Tümünü okundu yap",
  "notif.empty": "Henüz kayıtlı bildirim yok.",
  "notif.configure": "Bildirim Kurallarını Yönet →",
  "profile.personal": "Kişisel & Kurumsal Profil",
  "profile.security": "Güvenlik & 2FA",
  "profile.manual": "Yönetici Kılavuzu",
  "auth.signin_title": "Oturum Aç",
  "auth.signin_sub": "Üye portalı hesabınıza giriş yapın.",
  "auth.email": "E-posta",
  "auth.password": "Parola",
  "auth.forgot": "Parolamı unuttum?",
  "auth.peeringdb_btn": "PeeringDB ile Oturum Aç",
  "auth.new_op": "Yeni ağ operatörü müsünüz?",
  "auth.register_link": "PeeringDB ile Kayıt Ol",
  "pol.peering": "Peering & Anti-Spam Politikası",
  "pol.user": "Kullanıcı Hesap Politikası",
  "pol.service": "Hizmet & MANRS Politikası",
  "pol.membership": "Üyelik Politikası",
  "pol.deletion": "Hesap Silme & GDPR Politikası",
  "tickets.title": "Canlı NOC Destek Talepleri",
  "tickets.sub": "ASN seçimi ve konu yönlendirmeli anlık operatör-NOC yazışması.",
  "tickets.new": "Yeni Destek Talebi",
  "tickets.empty": "Henüz destek talebi yok.",
  "profile.title": "Kişisel & Kurumsal Profil",
  "profile.sub": "Operatör kimliği, şirket logosu, çoklu ASN ve bildirim tercihleri.",
  "apidocs.title": "REST API & Kişisel API Anahtarları",
  "apidocs.sub": "Otomasyon için X-API-Key veya Bearer JWT ile güvenli erişim.",
  "top.live": "Canlı Akış",
  "top.languages": "Avrupa Dilleri (30)",
  "top.search_lang": "Dil ara...",
  "dash.title": "IXP Operasyon Özeti",
  "dash.sub": "Gerçek zamanlı peering trafiği, BGP oturumları, RPKI doğrulama ve switch fabric durumu.",
  "kpi.traffic": "Anlık Toplam Trafik",
  "kpi.p95": "95. Yüzdelik / Zirve",
  "kpi.members": "Aktif Üye / BGP",
  "kpi.rpki": "RPKI Geçerlilik",
  "kpi.capacity": "Toplam Port Kapasitesi",
  "chart.aggregate": "Toplam IXP Trafiği (Gbps)",
  "chart.top_members": "En Yüksek Trafikli Üyeler (Gbps)",
  "chart.in": "Gelen (In)",
  "chart.out": "Giden (Out)",
  "chart.p95": "95. Yüzdelik",
  "chart.peak": "Zirve",
  "chart.avg": "Ortalama",
  "chart.current": "Anlık",
  "btn.add_member": "Yeni Üye Ekle",
  "btn.add_switch": "Switch Ekle",
  "btn.add_patch": "Cross-Connect Ekle",
  "btn.request_peering": "Peering Talebi",
  "btn.save": "Kaydet",
  "btn.cancel": "İptal",
  "btn.copy": "Kopyala",
  "btn.copied": "Kopyalandı",
  "btn.download": "İndir",
  "btn.query": "Sorgula",
  "btn.back": "Geri Dön",
  "btn.signin": "Giriş Yap",
  "btn.signout": "Çıkış Yap",
  "gdpr.title": "Çerez Tercihleri (GDPR / KVKK)",
  "gdpr.text": "Oturum güvenliği için zorunlu çerezler ile dil ve tema tercihleri için isteğe bağlı işlevsel çerezler kullanıyoruz.",
  "gdpr.accept": "Tümünü Kabul Et",
  "gdpr.essential": "Yalnızca Zorunlu",
  "gdpr.settings": "Tercihler",
  "tbl.asn": "ASN",
  "tbl.member": "Üye / Kurum",
  "tbl.policy": "Politika",
  "tbl.port": "Switch / Port",
  "tbl.speed": "Hız",
  "tbl.ipv4": "IPv4 / IPv6",
  "tbl.rpki": "RPKI",
  "tbl.traffic": "Anlık Trafik",
  "tbl.status": "Durum",
  "tbl.actions": "İşlem",
  "lg.title": "BGP Looking Glass",
  "lg.sub": "Route Server yönlendirme tablosu, AS-Path, Communities ve RPKI ROA canlı sorgulama.",
  "lg.placeholder": "Prefix, ASN veya üye adı (örn. 192.0.2.0/24 veya AS64512)...",
  "matrix.title": "Peering Matrix",
  "matrix.sub": "Üyeler arası Route Server ve ikili (bilateral) peering matrisi.",
  "sw.title": "Switch Fabric & Optik Portlar",
  "sw.sub": "Fiziksel switch port dağılımı, optik sinyal seviyeleri (dBm) ve MAC güvenliği.",
  "pp.title": "Patch Panel & Cross-Connect",
  "pp.sub": "Veri merkezi kabin, fiber patch panel ve LOA kayıtları.",
  "rs.title": "Route Server & RPKI Güvenliği",
  "rs.sub": "BIRD 2 Route Server oturumları, Routinator/StayRTR ROA doğrulama ve IRRDB senkronizasyonu.",
  "ixf.title": "Euro-IX IX-F Member Export & REST API",
  "ixf.sub": "PeeringDB ve IXPDB uyumlu standart IX-F v1.0 JSON çıktısı.",
  "set.title": "IXP Kurulum Sihirbazı & Marka Ayarları",
  "set.sub": "White-label kimlik, Peering LAN, Route Server ve NOC bilgilerini tek ekrandan yönetin.",
  "common.loading": "Yükleniyor...",
  "common.search": "Ara...",
  "common.all": "Tümü",
  "common.no_data": "Kayıt bulunamadı.",
  "common.saved": "Ayarlar kaydedildi.",
};

const EN = {
  "nav.dashboard": "Overview",
  "nav.members": "Members & ASN",
  "nav.graphs": "Traffic Graphs",
  "nav.lg": "Looking Glass",
  "nav.matrix": "Peering Matrix",
  "nav.switches": "Switches & Ports",
  "nav.patch": "Patch Panels",
  "nav.facilities": "Facilities & Racks",
  "nav.vlans": "VLANs & IP Pools",
  "nav.audit_logs": "Audit Logs",
  "nav.rs": "Route Servers & RPKI",
  "nav.ixf": "IX-F Export",
  "nav.tickets": "Support Tickets",
  "nav.apidocs": "API & Keys",
  "nav.policies": "Policies",
  "nav.guide": "Admin Guide",
  "nav.profile": "Profile",
  "nav.users": "Users & Roles",
  "nav.settings": "Settings",
  "menu.exchange": "Exchange & Support",
  "menu.peering": "Peering & Network",
  "menu.admin": "Admin Console",
  "mob.home": "Home",
  "mob.members": "Members",
  "mob.graphs": "Graphs",
  "mob.tools": "Tools",
  "mob.menu": "Menu",
  "dash.no_traffic_title": "No measured traffic data yet",
  "dash.no_traffic_desc": "Connect a MikroTik RouterOS (SSH/REST) or SNMP v2c switch under Switches & Ports to collect live port counters.",
  "dash.connect_sw": "Connect Switch / Router →",
  "dash.no_members": "No members connected yet. Add members manually or import directly from PeeringDB.",
  "dash.go_members": "Go to Members →",
  "dash.no_switches": "No physical switches connected yet. Connect a MikroTik or SNMP v2c switch to start live telemetry.",
  "notif.title": "Uptime & Peering Alerts",
  "notif.mark_all": "Mark all read",
  "notif.empty": "No alerts recorded yet.",
  "notif.configure": "Configure Alert Rules →",
  "profile.personal": "Personal & Corporate Profile",
  "profile.security": "Security & 2FA",
  "profile.manual": "Admin Manual",
  "auth.signin_title": "Sign In",
  "auth.signin_sub": "Access your exchange portal account.",
  "auth.email": "Email",
  "auth.password": "Password",
  "auth.forgot": "Forgot password?",
  "auth.peeringdb_btn": "Continue with PeeringDB OAuth2",
  "auth.new_op": "New network operator?",
  "auth.register_link": "Register with PeeringDB",
  "pol.peering": "Peering Request & Anti-Spam Policy",
  "pol.user": "User Account Policy",
  "pol.service": "Exchange Service & MANRS Policy",
  "pol.membership": "Membership Policy",
  "pol.deletion": "Account Deletion & GDPR Erasure Policy",
  "tickets.title": "Live NOC Support Tickets",
  "tickets.sub": "Real-time operator-to-NOC messaging with ASN selection and subject routing.",
  "tickets.new": "New Support Ticket",
  "tickets.empty": "No support tickets yet.",
  "profile.title": "Personal & Corporate Profile",
  "profile.sub": "Manage your operator identity, company logo, multiple ASNs, and notification preferences.",
  "apidocs.title": "REST API & Personal API Keys",
  "apidocs.sub": "Authenticate programmatic automation with X-API-Key or Bearer JWT.",
  "top.live": "Live Feed",
  "top.languages": "European Languages (30)",
  "top.search_lang": "Search language...",
  "dash.title": "IXP Operations Overview",
  "dash.sub": "Real-time peering traffic, BGP sessions, RPKI validation, and switch fabric health.",
  "kpi.traffic": "Live Aggregate Traffic",
  "kpi.p95": "95th Percentile / Peak",
  "kpi.members": "Active Members / BGP",
  "kpi.rpki": "RPKI Valid Ratio",
  "kpi.capacity": "Provisioned Capacity",
  "chart.aggregate": "Aggregate IXP Traffic (Gbps)",
  "chart.top_members": "Top Members by Traffic (Gbps)",
  "chart.in": "Inbound (In)",
  "chart.out": "Outbound (Out)",
  "chart.p95": "95th Percentile",
  "chart.peak": "Peak",
  "chart.avg": "Average",
  "chart.current": "Current",
  "btn.add_member": "Add Member",
  "btn.add_switch": "Add Switch",
  "btn.add_patch": "Add Cross-Connect",
  "btn.request_peering": "Request Peering",
  "btn.save": "Save",
  "btn.cancel": "Cancel",
  "btn.copy": "Copy",
  "btn.copied": "Copied",
  "btn.download": "Download",
  "btn.query": "Query",
  "btn.back": "Back",
  "btn.signin": "Sign In",
  "btn.signout": "Sign Out",
  "gdpr.title": "Cookie Preferences (GDPR)",
  "gdpr.text": "We use strictly necessary cookies for authentication and optional functional cookies for language and theme preferences.",
  "gdpr.accept": "Accept All",
  "gdpr.essential": "Essential Only",
  "gdpr.settings": "Preferences",
  "tbl.asn": "ASN",
  "tbl.member": "Member / Organization",
  "tbl.policy": "Policy",
  "tbl.port": "Switch / Port",
  "tbl.speed": "Speed",
  "tbl.ipv4": "IPv4 / IPv6",
  "tbl.rpki": "RPKI",
  "tbl.traffic": "Live Traffic",
  "tbl.status": "Status",
  "tbl.actions": "Action",
  "lg.title": "BGP Looking Glass",
  "lg.sub": "Live Route Server RIB lookup with AS-Path, Communities, and RPKI ROA validation.",
  "lg.placeholder": "Prefix, ASN, or member name (e.g. 192.0.2.0/24 or AS64512)...",
  "matrix.title": "Peering Matrix",
  "matrix.sub": "Route Server and bilateral peering matrix across connected networks.",
  "sw.title": "Switch Fabric & Optical Ports",
  "sw.sub": "Physical switch port allocation, optical Rx/Tx levels (dBm), and MAC security.",
  "pp.title": "Patch Panels & Cross-Connects",
  "pp.sub": "Facility cabinet inventory, fiber patch panels, and LOA tracking.",
  "rs.title": "Route Servers & RPKI Security",
  "rs.sub": "BIRD 2 Route Server sessions, Routinator/StayRTR ROA validation, and IRRDB sync.",
  "ixf.title": "Euro-IX IX-F Member Export & REST API",
  "ixf.sub": "Standard IX-F v1.0 JSON schema compatible with PeeringDB and IXPDB.",
  "set.title": "IXP Setup Wizard & White-Label Settings",
  "set.sub": "Configure exchange branding, Peering LAN, Route Servers, and NOC contacts.",
  "common.loading": "Loading...",
  "common.search": "Search...",
  "common.all": "All",
  "common.no_data": "No records found.",
  "common.saved": "Settings saved.",
};

// Native European overrides for major languages (all 30 supported cleanly with EN fallback)
const EU_PARTIAL = {
  de: {
    "nav.dashboard": "Übersicht", "nav.members": "Mitglieder & ASN", "nav.graphs": "Verkehrsgrafiken",
    "nav.lg": "Looking Glass", "nav.matrix": "Peering-Matrix", "nav.switches": "Switches & Ports",
    "nav.patch": "Patchfelder", "nav.facilities": "Rechenzentren & Racks", "nav.vlans": "VLANs & IP-Pools",
    "nav.audit_logs": "Audit-Protokolle", "nav.rs": "Route-Server & RPKI", "nav.ixf": "IX-F Export & API",
    "nav.settings": "Einrichtung & Einstellungen", "top.live": "Live-Daten", "top.languages": "Europäische Sprachen (30)",
    "dash.title": "IXP-Betriebsübersicht", "kpi.traffic": "Aktueller Gesamtverkehr", "kpi.members": "Aktive Mitglieder / BGP",
    "btn.add_member": "Mitglied hinzufügen", "btn.save": "Speichern", "btn.query": "Abfragen",
  },
  fr: {
    "nav.dashboard": "Vue d'ensemble", "nav.members": "Membres & ASN", "nav.graphs": "Graphiques de trafic",
    "nav.lg": "Looking Glass", "nav.matrix": "Matrice Peering", "nav.switches": "Switches & Ports",
    "nav.patch": "Panneaux de brassage", "nav.facilities": "Datacenters & Baies", "nav.vlans": "VLANs & Pools IP",
    "nav.audit_logs": "Journaux d'audit", "nav.rs": "Route Servers & RPKI", "nav.ixf": "Export IX-F & API",
    "nav.settings": "Configuration & Paramètres", "top.live": "Flux en direct", "top.languages": "Langues européennes (30)",
    "dash.title": "Aperçu des opérations IXP", "kpi.traffic": "Trafic agrégé en direct", "kpi.members": "Membres actifs / BGP",
    "btn.add_member": "Ajouter un membre", "btn.save": "Enregistrer", "btn.query": "Rechercher",
  },
  es: {
    "nav.dashboard": "Resumen", "nav.members": "Miembros y ASN", "nav.graphs": "Gráficos de tráfico",
    "nav.lg": "Looking Glass", "nav.matrix": "Matriz Peering", "nav.switches": "Switches y Puertos",
    "nav.patch": "Paneles de parcheo", "nav.rs": "Route Servers y RPKI", "nav.ixf": "Exportación IX-F y API",
    "nav.settings": "Configuración", "top.live": "En vivo", "top.languages": "Idiomas europeos (30)",
    "dash.title": "Resumen de operaciones IXP", "kpi.traffic": "Tráfico total en vivo", "btn.save": "Guardar",
  },
  it: {
    "nav.dashboard": "Panoramica", "nav.members": "Membri e ASN", "nav.graphs": "Grafici traffico",
    "nav.switches": "Switch e Porte", "nav.settings": "Configurazione", "top.live": "In diretta",
    "dash.title": "Panoramica operativa IXP", "btn.save": "Salva",
  },
  nl: {
    "nav.dashboard": "Overzicht", "nav.members": "Leden & ASN", "nav.graphs": "Verkeersgrafieken",
    "nav.switches": "Switches & Poorten", "nav.settings": "Instellingen", "top.live": "Live",
    "dash.title": "IXP-operatieoverzicht", "btn.save": "Opslaan",
  },
  pl: {
    "nav.dashboard": "Przegląd", "nav.members": "Członkowie i ASN", "nav.graphs": "Wykresy ruchu",
    "nav.switches": "Przełączniki i porty", "nav.settings": "Ustawienia", "top.live": "Na żywo",
    "dash.title": "Przegląd operacji IXP", "btn.save": "Zapisz",
  },
  hr: {
    "nav.dashboard": "Pregled", "nav.members": "Članovi i ASN", "nav.graphs": "Grafovi prometa",
    "nav.switches": "Preklopnici i portovi", "nav.settings": "Postavke", "top.live": "Uživo",
    "dash.title": "Pregled IXP operacija", "btn.save": "Spremi",
  },
  el: {
    "nav.dashboard": "Επισκόπηση", "nav.members": "Μέλη & ASN", "nav.graphs": "Γραφήματα κίνησης",
    "nav.switches": "Switches & Θύρες", "nav.settings": "Ρυθμίσεις", "top.live": "Ζωντανά",
    "dash.title": "Επισκόπηση λειτουργίας IXP", "btn.save": "Αποθήκευση",
  },
  uk: {
    "nav.dashboard": "Огляд", "nav.members": "Учасники та ASN", "nav.graphs": "Графіки трафіку",
    "nav.switches": "Комутатори та порти", "nav.settings": "Налаштування", "top.live": "Наживо",
    "dash.title": "Огляд операцій IXP", "btn.save": "Зберегти",
  },
};

const I18nCtx = createContext(null);

function _readSavedLang() {
  try {
    const ls = localStorage.getItem("openix_lang_v2");
    if (ls && EU_LANGS.some((l) => l.code === ls)) return ls;
    const m = document.cookie.match(/(?:^|;\s*)openix_lang=([a-z]{2})/);
    if (m && EU_LANGS.some((l) => l.code === m[1])) return m[1];
  } catch { /* ignore */ }
  return "en";
}

const _ORIG_TEXT = new WeakMap();
const _LAST_APPLIED = new WeakMap();
const _ORIG_ATTR = new WeakMap();
const _LAST_APPLIED_ATTR = new WeakMap();

function _normalize(s) {
  return (s || "").replace(/\s+/g, " ").trim();
}

function _applyPhraseMapToNode(root, lang, phrases) {
  if (!root) return;
  const skipTags = new Set(["SCRIPT", "STYLE", "CODE", "PRE", "SVG", "TEXTAREA"]);
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          if (skipTags.has(node.tagName) || node.getAttribute("data-no-translate") === "1") {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_SKIP;
        }
        const raw = node.nodeValue || "";
        if (!raw.trim()) return NodeFilter.FILTER_SKIP;
        return NodeFilter.FILTER_ACCEPT;
      },
    }
  );
  let node;
  while ((node = walker.nextNode())) {
    const raw = node.nodeValue || "";
    if (!_ORIG_TEXT.has(node) || (_LAST_APPLIED.has(node) && raw !== _LAST_APPLIED.get(node))) {
      _ORIG_TEXT.set(node, raw);
    }
    const orig = _ORIG_TEXT.get(node);
    if (lang === "en") {
      if (node.nodeValue !== orig) node.nodeValue = orig;
      _LAST_APPLIED.set(node, orig);
      continue;
    }
    const norm = _normalize(orig);
    const hit = phrases[norm];
    if (hit) {
      const lead = orig.match(/^\s*/)?.[0] || "";
      const trail = orig.match(/\s*$/)?.[0] || "";
      const nextVal = `${lead}${hit}${trail}`;
      if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
      _LAST_APPLIED.set(node, nextVal);
    } else {
      if (node.nodeValue !== orig) node.nodeValue = orig;
      _LAST_APPLIED.set(node, orig);
    }
  }

  // Translate placeholder & title attributes (skipping data-no-translate subtrees)
  const els = root.querySelectorAll("[placeholder],[title]");
  els.forEach((el) => {
    if (el.closest("[data-no-translate='1']")) return;
    let saved = _ORIG_ATTR.get(el);
    let lastApplied = _LAST_APPLIED_ATTR.get(el);
    if (!saved) {
      saved = {};
      _ORIG_ATTR.set(el, saved);
    }
    if (!lastApplied) {
      lastApplied = {};
      _LAST_APPLIED_ATTR.set(el, lastApplied);
    }
    ["placeholder", "title"].forEach((attr) => {
      const curVal = el.getAttribute(attr);
      if (curVal === null) {
        delete saved[attr];
        delete lastApplied[attr];
        return;
      }
      if (!(attr in saved) || (attr in lastApplied && curVal !== lastApplied[attr])) {
        saved[attr] = curVal;
      }
      const origVal = saved[attr];
      if (!origVal) return;
      if (lang === "en") {
        if (curVal !== origVal) el.setAttribute(attr, origVal);
        lastApplied[attr] = origVal;
        return;
      }
      const hit = phrases[_normalize(origVal)];
      if (hit) {
        if (curVal !== hit) el.setAttribute(attr, hit);
        lastApplied[attr] = hit;
      } else {
        if (curVal !== origVal) el.setAttribute(attr, origVal);
        lastApplied[attr] = origVal;
      }
    });
  });
}

export function I18nProvider({ children }) {
  const [lang, setLangState] = useState(_readSavedLang);
  const [extraDicts, setExtraDicts] = useState({});

  const loadLocale = useCallback((code) => {
    if (code === "en") return;
    fetch(`/locales/${code}.json?v=10`)
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (data) setExtraDicts((prev) => ({ ...prev, [code]: data }));
      })
      .catch(() => {});
  }, []);

  const setLang = useCallback((code) => {
    try {
      localStorage.setItem("openix_lang_v2", code);
      document.cookie = `openix_lang=${code}; path=/; max-age=31536000; SameSite=Lax`;
    } catch { /* ignore */ }
    document.documentElement.lang = code;
    setLangState(code);
    loadLocale(code);
  }, [loadLocale]);

  useEffect(() => {
    document.documentElement.lang = lang;
    if (lang !== "en" && !extraDicts[lang]) {
      loadLocale(lang);
    }
  }, [lang, extraDicts, loadLocale]);

  // Automatic, deterministic full-DOM phrase translation (60ms debounced + early [data-no-translate='1'] skip)
  useEffect(() => {
    const root = document.getElementById("root") || document.body;
    const dict = extraDicts[lang] || {};
    const phrases = dict._phrases || {};

    let timerId = null;
    let rafId = null;
    let applying = false;
    let obs = null;
    const execute = () => {
      rafId = requestAnimationFrame(() => {
        applying = true;
        try {
          _applyPhraseMapToNode(root, lang, phrases);
          if (obs) obs.takeRecords();
        } finally {
          applying = false;
        }
      });
    };
    const schedule = () => {
      if (applying) return;
      if (timerId) clearTimeout(timerId);
      timerId = setTimeout(execute, 60);
    };

    obs = new MutationObserver(schedule);
    obs.observe(root, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ["placeholder", "title"],
    });
    execute();
    return () => {
      obs.disconnect();
      if (timerId) clearTimeout(timerId);
      if (rafId) cancelAnimationFrame(rafId);
    };
  }, [lang, extraDicts]);

  const t = useCallback(
    (key) => {
      if (lang === "en") return EN[key] ?? key;
      if (lang === "tr") return extraDicts.tr?.[key] ?? extraDicts.tr?._phrases?.[key] ?? TR[key] ?? EN[key] ?? key;
      return extraDicts[lang]?.[key] ?? extraDicts[lang]?._phrases?.[key] ?? EU_PARTIAL[lang]?.[key] ?? EN[key] ?? key;
    },
    [lang, extraDicts]
  );

  return React.createElement(I18nCtx.Provider, { value: { lang, setLang, t } }, children);
}

export const useI18n = () => useContext(I18nCtx);
