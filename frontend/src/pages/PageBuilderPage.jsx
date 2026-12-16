import React, { useEffect, useState } from "react";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Check,
  Columns,
  ExternalLink,
  FilePlus2,
  FileText,
  Globe,
  HelpCircle,
  Image as ImageIcon,
  Layers,
  LayoutTemplate,
  ListChecks,
  MapPin,
  Menu as MenuIcon,
  Monitor,
  Moon,
  MousePointerClick,
  Palette,
  PanelBottom,
  Plus,
  RotateCcw,
  Save,
  Smartphone,
  Sparkles,
  Sun,
  Tablet,
  Trash2,
  Type,
  Upload,
  Users,
} from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { EU_LANGS, useI18n } from "../lib/i18n";
import { useAlerts } from "../lib/alerts";
import CmsBlockRenderer from "../components/CmsBlockRenderer";

const HOMEPAGE_THEMES = [
  { id: "editorial-slider", name: "1. Editorial Hero Slider", desc: "Full-bleed 6-slide showcase & classic European IXP cards" },
  { id: "swiss-enterprise", name: "2. Swiss Enterprise Grid", desc: "Architectural split hero, hairline borders & crisp white/slate grid" },
  { id: "bento-modern", name: "3. Modern Bento Cards", desc: "Modular rounded Bento hero + spotlight cards & floating surfaces" },
  { id: "minimal-carrier", name: "4. Minimal Telecom Carrier", desc: "Executive dark-navy typography & refined borderless rhythm" },
];

const WIDGET_PALETTE = [
  { type: "hero_slider", label: "Hero Slider (6 Slides)", icon: LayoutTemplate },
  { type: "hero_banner", label: "Hero Banner", icon: Sparkles },
  { type: "rich_text", label: "Heading & Text", icon: Type },
  { type: "feature_grid", label: "Feature Cards Grid", icon: Layers },
  { type: "service_cards", label: "Service Offerings", icon: ListChecks },
  { type: "stats_bar", label: "Live Stats Strip", icon: Activity },
  { type: "steps_roadmap", label: "4-Step Roadmap", icon: ListChecks },
  { type: "live_networks", label: "Live ASN Directory", icon: Users },
  { type: "live_pops", label: "Live PoP Hubs", icon: MapPin },
  { type: "live_traffic_widget", label: "Live Traffic Graph", icon: Activity },
  { type: "cta_banner", label: "CTA Banner", icon: MousePointerClick },
  { type: "image_card", label: "Image / Media Card", icon: ImageIcon },
  { type: "button_group", label: "Action Buttons (Login/Reg)", icon: MousePointerClick },
  { type: "faq_accordion", label: "FAQ Accordion", icon: HelpCircle },
];

function makeUid(prefix = "blk") {
  return `${prefix}-${Math.random().toString(36).slice(2, 8)}`;
}

function defaultPropsForType(type) {
  switch (type) {
    case "hero_slider":
      return {
        slides: [
          {
            image: "/slides/slide-1.webp?v=2",
            tab: "Exchange",
            tab_tr: "Arabağlantı",
            eyebrow: "Carrier-Neutral Internet Exchange",
            eyebrow_tr: "Taşıyıcıdan Bağımsız IXP",
            title: "Direct Regional Interconnection",
            title_tr: "Doğrudan Bölgesel Arabağlantı",
            desc: "High-performance local traffic exchange with 1G–400G optical ports.",
            desc_tr: "1G–400G optik portlarla düşük gecikmeli yerel trafik değişimi.",
            ctaPrimary: "Connect Network",
            ctaPrimary_tr: "Ağınızı Bağlayın",
            primaryHref: "/register",
            ctaSecondary: "Connected Networks",
            ctaSecondary_tr: "Bağlı Ağlar",
            secondaryHref: "#networks",
          },
        ],
      };
    case "hero_banner":
      return {
        eyebrow: "Interconnection",
        eyebrow_tr: "Arabağlantı",
        title: "Build Resilient Regional Peering",
        title_tr: "Güçlü Bölgesel Peering Altyapısı",
        desc: "Connect your Autonomous System directly to regional ISPs, clouds, and content networks.",
        desc_tr: "Otonom sisteminizi bölgesel ISS, bulut ve içerik ağlarına doğrudan bağlayın.",
        image: "/slides/slide-2.webp?v=2",
        ctaPrimary: "Connect Network",
        ctaPrimary_tr: "Ağınızı Bağlayın",
        primaryHref: "/register",
        ctaSecondary: "Member Sign In",
        ctaSecondary_tr: "Üye Girişi",
        secondaryHref: "/login",
      };
    case "rich_text":
      return {
        eyebrow: "Overview",
        eyebrow_tr: "Genel Bakış",
        title: "Custom Content Section",
        title_tr: "Özel İçerik Bölümü",
        body: "Write your exchange story, technical overview, or regional interconnection details here.",
        body_tr: "Kurumsal metninizi, duyurunuzu veya arabağlantı bilgilerinizi buradan düzenleyin.",
        align: "left",
      };
    case "feature_grid":
      return {
        eyebrow: "Key Advantages",
        eyebrow_tr: "Öne Çıkanlar",
        title: "Built for Network Operators",
        title_tr: "Ağ Operatörleri İçin Tasarlandı",
        cols: 3,
        items: [
          { icon: "zap", title: "Low Latency", title_tr: "Düşük Gecikme", desc: "Direct local paths without transit hops.", desc_tr: "Transit atlaması olmadan doğrudan yerel trafik." },
          { icon: "shield", title: "MANRS Security", title_tr: "MANRS Güvenliği", desc: "Automated RPKI ROA invalid-drop filtering.", desc_tr: "Otomatik RPKI ROA doğrulaması ve temiz altyapı." },
          { icon: "headphones", title: "24/7 NOC Desk", title_tr: "7/24 NOC Desteği", desc: "Direct specialist engineering response.", desc_tr: "Uzman mühendislik ekibiyle kesintisiz destek." },
        ],
      };
    case "service_cards":
      return {
        eyebrow: "Services",
        eyebrow_tr: "Hizmetler",
        title: "Interconnection Portfolio",
        title_tr: "Arabağlantı Hizmetlerimiz",
        ctaLabel: "Request Port",
        ctaLabel_tr: "Başvuru Yap",
        ctaHref: "/register",
        items: [
          { tag: "PUBLIC", tag_tr: "ÇOKLU PEERING", icon: "network", title: "Public Peering", title_tr: "Public Peering", desc: "Reach all connected ASNs over a single port.", desc_tr: "Tek port ile tüm bağlı ağlara doğrudan ulaşın.", points: ["1G – 400G optical ports", "Route Server access"], points_tr: ["1G – 400G optik portlar", "Route Server erişimi"] },
          { tag: "PRIVATE", tag_tr: "ÖZEL PNI", icon: "waypoints", title: "Private Interconnect", title_tr: "Özel Arabağlantı (PNI)", desc: "Isolated point-to-point Layer-2 VLAN.", desc_tr: "İkili anlaşmalar için izole Layer-2 bağlantı.", points: ["Dedicated VLAN", "Zero contention"], points_tr: ["Özel VLAN kanalı", "Garantili performans"] },
        ],
      };
    case "stats_bar":
      return { showLiveCounts: true, showBadges: true, portSpeedLabel: "1G – 400G", nocLabel: "24/7" };
    case "steps_roadmap":
      return {
        eyebrow: "Onboarding",
        eyebrow_tr: "Katılım Süreci",
        title: "Connect in 4 Steps",
        title_tr: "4 Adımda Bağlanın",
        steps: [
          { num: "01", title: "Apply Online", title_tr: "Başvuru", desc: "Sign in with PeeringDB.", desc_tr: "PeeringDB ile başvurun." },
          { num: "02", title: "Select Port", title_tr: "Port Seçimi", desc: "Pick 1G to 400G.", desc_tr: "1G – 400G hız seçin." },
          { num: "03", title: "LOA & Patch", title_tr: "LOA & Fiber", desc: "Complete SMF-LC cross-connect.", desc_tr: "Fiber bağlantınızı tamamlayın." },
          { num: "04", title: "Go Live", title_tr: "Canlı Peering", desc: "Start exchanging traffic.", desc_tr: "Trafik değişimine başlayın." },
        ],
      };
    case "live_networks":
      return { eyebrow: "Directory", eyebrow_tr: "Üye Listesi", title: "Connected Networks", title_tr: "Bağlı Ağlar", subtitle: "Live active ASNs on this exchange.", subtitle_tr: "Aktif otonom sistemler listesi." };
    case "live_pops":
      return { eyebrow: "Locations", eyebrow_tr: "Lokasyonlar", title: "Points of Presence", title_tr: "Bağlantı Noktaları", subtitle: "Regional fiber interconnection hubs.", subtitle_tr: "Bölgesel veri merkezi düğümlerimiz." };
    case "live_traffic_widget":
      return {
        eyebrow: "Live Fabric Telemetry",
        eyebrow_tr: "Canlı Ağ Telemetrisi",
        title: "Aggregate Network Traffic",
        title_tr: "Genel Ağ Trafiği",
        subtitle: "Real-time combined throughput across all active interfaces.",
        subtitle_tr: "Tüm aktif arayüzlerden geçen anlık toplam ağ trafiği.",
        metric_scope: "all",
        metric_type: "bits",
        default_range: "24h",
        selected_interfaces: [],
        switch_id: "",
        member_id: "",
        showStats: true,
        showRangePicker: true,
        showDirectoryCta: true,
      };
    case "cta_banner":
      return { title: "Ready to Peer With Us?", title_tr: "Ağınızı Bağlamaya Hazır mısınız?", subtitle: "Apply online or contact our 24/7 NOC desk by email.", subtitle_tr: "Online başvuru yapın veya NOC ekibimize e-posta gönderin.", primaryLabel: "Connect Network", primaryLabel_tr: "Ağınızı Bağlayın", primaryHref: "/register", showEmail: true };
    case "image_card":
      return { image: "/slides/slide-3.webp?v=2", caption: "High-density single-mode optical infrastructure", caption_tr: "Yüksek yoğunluklu tek modlu fiber altyapı", href: "" };
    case "button_group":
      return {
        align: "left",
        buttons: [
          { label: "Connect Network", label_tr: "Ağınızı Bağlayın", href: "/register", variant: "primary" },
          { label: "Member Sign In", label_tr: "Üye Girişi", href: "/login", variant: "secondary" },
        ],
      };
    case "faq_accordion":
      return {
        title: "Frequently Asked Questions",
        title_tr: "Sıkça Sorulan Sorular",
        items: [
          { q: "What do I need to connect?", q_tr: "Bağlanmak için neler gereklidir?", a: "A public ASN, active PeeringDB record, and an optical cross-connect at one of our PoPs.", a_tr: "Genel bir ASN, güncel PeeringDB kaydı ve PoP noktalarımızdan birinde optik çapraz bağlantı yeterlidir." },
          { q: "Which port speeds are supported?", q_tr: "Hangi port hızları desteklenir?", a: "1G, 10G, 25G, 40G, 100G, and 400G SMF-LC ports with LACP aggregation.", a_tr: "1G, 10G, 25G, 40G, 100G ve 400G SMF-LC optik portlar ve LACP desteklenir." },
        ],
      };
    default:
      return {};
  }
}

export default function PageBuilderPage() {
  const { lang: appLang } = useI18n();
  const { swal, toast } = useAlerts();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [leftTab, setLeftTab] = useState("elements"); // elements | pages | menu | theme | footer
  const [editLang, setEditLang] = useState(appLang || "en");
  const [viewport, setViewport] = useState("desktop"); // desktop | tablet | mobile
  const [canvasDark, setCanvasDark] = useState(false);

  const [pages, setPages] = useState([]);
  const [activePageId, setActivePageId] = useState(null);
  const [design, setDesign] = useState({});
  const [navigation, setNavigation] = useState({ menus: [] });
  const [footer, setFooter] = useState({ columns: [] });
  const [overview, setOverview] = useState(null);
  const [trafficSources, setTrafficSources] = useState({ switches: [], interfaces: [], members: [] });
  const [ifaceSearch, setIfaceSearch] = useState("");

  const [selected, setSelected] = useState(null); // { kind: 'section', secId } | { kind: 'block', secId, colIdx, blockId }
  const [newPageTitle, setNewPageTitle] = useState("");
  const [newPageSlug, setNewPageSlug] = useState("");

  const loadAll = async () => {
    setLoading(true);
    try {
      const [st, ov, ts] = await Promise.all([
        apiGet("/admin/cms/state"),
        apiGet("/public/overview").catch(() => null),
        apiGet("/admin/cms/traffic-sources").catch(() => ({ switches: [], interfaces: [], members: [] })),
      ]);
      setPages(st.pages || []);
      setDesign(st.design || {});
      setNavigation(st.navigation || { menus: [] });
      setFooter(st.footer || { columns: [] });
      setOverview(ov);
      setTrafficSources(ts || { switches: [], interfaces: [], members: [] });
      if (!activePageId && st.pages?.length > 0) {
        const home = st.pages.find((p) => p.is_homepage) || st.pages[0];
        setActivePageId(home.id);
      }
    } catch (ex) {
      swal({ icon: "error", title: "Failed to load Page Builder", text: ex.message });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activePage = pages.find((p) => p.id === activePageId) || pages[0] || null;
  const layout = activePage?.layout || [];

  const updateActiveLayout = (updater) => {
    if (!activePage) return;
    setPages((prev) =>
      prev.map((pg) => (pg.id === activePage.id ? { ...pg, layout: updater(pg.layout || []) } : pg))
    );
  };

  const fieldKey = (base) => (editLang === "en" ? base : `${base}_${editLang}`);

  /* ---------------- Section & Kanban Block Mutations ---------------- */
  const addSection = (colCount = 1, bg = "white") => {
    const newSec = {
      id: makeUid("sec"),
      anchor: "",
      bg,
      padding: "normal",
      columns: Array.from({ length: colCount }, () => []),
    };
    updateActiveLayout((arr) => [...arr, newSec]);
    setSelected({ kind: "section", secId: newSec.id });
  };

  const setSectionCols = (secId, colCount) => {
    updateActiveLayout((arr) =>
      arr.map((s) => {
        if (s.id !== secId) return s;
        const cur = s.columns || [[]];
        if (colCount === cur.length) return s;
        if (colCount > cur.length) {
          return { ...s, columns: [...cur, ...Array.from({ length: colCount - cur.length }, () => [])] };
        }
        const kept = cur.slice(0, colCount).map((c) => [...c]);
        const overflow = cur.slice(colCount).flat();
        kept[colCount - 1] = [...kept[colCount - 1], ...overflow];
        return { ...s, columns: kept };
      })
    );
  };

  const moveSection = (secId, dir) => {
    updateActiveLayout((arr) => {
      const idx = arr.findIndex((s) => s.id === secId);
      const next = dir === "up" ? idx - 1 : idx + 1;
      if (idx < 0 || next < 0 || next >= arr.length) return arr;
      const copy = [...arr];
      [copy[idx], copy[next]] = [copy[next], copy[idx]];
      return copy;
    });
  };

  const deleteSection = (secId) => {
    updateActiveLayout((arr) => arr.filter((s) => s.id !== secId));
    setSelected(null);
  };

  const addBlock = (type, target = null) => {
    const blk = { id: makeUid("blk"), type, props: defaultPropsForType(type) };
    updateActiveLayout((arr) => {
      if (target) {
        return arr.map((s) => {
          if (s.id !== target.secId) return s;
          const cols = (s.columns || [[]]).map((c) => [...c]);
          const ci = Math.min(target.colIdx, cols.length - 1);
          cols[ci].splice(target.blockIdx ?? cols[ci].length, 0, blk);
          return { ...s, columns: cols };
        });
      }
      if (selected?.secId) {
        return arr.map((s) => {
          if (s.id !== selected.secId) return s;
          const cols = (s.columns || [[]]).map((c) => [...c]);
          const ci = Math.min(selected.colIdx || 0, cols.length - 1);
          cols[ci].push(blk);
          return { ...s, columns: cols };
        });
      }
      const newSec = {
        id: makeUid("sec"),
        anchor: "",
        bg: type === "hero_slider" || type === "cta_banner" ? "dark" : "white",
        padding: type === "hero_slider" ? "none" : "normal",
        columns: [[blk]],
      };
      return [...arr, newSec];
    });
    toast({ icon: "success", title: "Block Added", text: type });
  };

  const moveBlock = (secId, colIdx, blockId, dir) => {
    updateActiveLayout((arr) =>
      arr.map((s) => {
        if (s.id !== secId) return s;
        const cols = (s.columns || [[]]).map((c) => [...c]);
        const bIdx = cols[colIdx]?.findIndex((b) => b.id === blockId) ?? -1;
        if (bIdx < 0) return s;
        const [blk] = cols[colIdx].splice(bIdx, 1);

        if (dir === "up") {
          cols[colIdx].splice(Math.max(0, bIdx - 1), 0, blk);
        } else if (dir === "down") {
          cols[colIdx].splice(Math.min(cols[colIdx].length, bIdx + 1), 0, blk);
        } else if (dir === "left") {
          const targetCol = Math.max(0, colIdx - 1);
          cols[targetCol].push(blk);
          setSelected({ kind: "block", secId, colIdx: targetCol, blockId });
        } else if (dir === "right") {
          if (cols.length < 4 && colIdx === cols.length - 1) {
            cols.push([blk]);
            setSelected({ kind: "block", secId, colIdx: cols.length - 1, blockId });
          } else {
            const targetCol = Math.min(cols.length - 1, colIdx + 1);
            cols[targetCol].push(blk);
            setSelected({ kind: "block", secId, colIdx: targetCol, blockId });
          }
        }
        return { ...s, columns: cols };
      })
    );
  };

  const handleDropBlock = (payload, target) => {
    if (!payload || !target) return;
    if (payload.kind === "new") {
      addBlock(payload.type, target);
      return;
    }
    if (payload.kind === "existing") {
      updateActiveLayout((arr) => {
        let extracted = null;
        const stripped = arr.map((s) => {
          if (s.id !== payload.secId) return s;
          const cols = (s.columns || [[]]).map((c, ci) => {
            if (ci !== payload.colIdx) return c;
            return c.filter((b) => {
              if (b.id === payload.blockId) {
                extracted = b;
                return false;
              }
              return true;
            });
          });
          return { ...s, columns: cols };
        });
        if (!extracted) return arr;
        return stripped.map((s) => {
          if (s.id !== target.secId) return s;
          const cols = (s.columns || [[]]).map((c) => [...c]);
          const ci = Math.min(target.colIdx, cols.length - 1);
          cols[ci].splice(Math.min(target.blockIdx ?? cols[ci].length, cols[ci].length), 0, extracted);
          return { ...s, columns: cols };
        });
      });
      setSelected({ kind: "block", secId: target.secId, colIdx: target.colIdx, blockId: payload.blockId });
    }
  };

  const deleteBlock = (secId, colIdx, blockId) => {
    updateActiveLayout((arr) =>
      arr.map((s) =>
        s.id !== secId
          ? s
          : { ...s, columns: (s.columns || [[]]).map((c, ci) => (ci === colIdx ? c.filter((b) => b.id !== blockId) : c)) }
      )
    );
    setSelected(null);
  };

  const duplicateBlock = (secId, colIdx, blockId) => {
    updateActiveLayout((arr) =>
      arr.map((s) => {
        if (s.id !== secId) return s;
        const cols = (s.columns || [[]]).map((c, ci) => {
          if (ci !== colIdx) return c;
          const idx = c.findIndex((b) => b.id === blockId);
          if (idx < 0) return c;
          const clone = JSON.parse(JSON.stringify(c[idx]));
          clone.id = makeUid("blk");
          const out = [...c];
          out.splice(idx + 1, 0, clone);
          return out;
        });
        return { ...s, columns: cols };
      })
    );
  };

  const updateSelectedBlockProps = (patch) => {
    if (!selected || selected.kind !== "block") return;
    updateActiveLayout((arr) =>
      arr.map((s) => {
        if (s.id !== selected.secId) return s;
        return {
          ...s,
          columns: (s.columns || [[]]).map((c, ci) =>
            ci !== selected.colIdx
              ? c
              : c.map((b) => (b.id === selected.blockId ? { ...b, props: { ...(b.props || {}), ...patch } } : b))
          ),
        };
      })
    );
  };

  const uploadMedia = async (file, onUrl) => {
    if (!file) return;
    const fd = new FormData();
    fd.append("file", file);
    try {
      const res = await fetch("/api/v1/admin/cms/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd,
      });
      const d = await res.json();
      if (!res.ok) throw new Error(d.detail || "Upload failed");
      onUrl(d.url);
      toast({ icon: "success", title: "Image Uploaded" });
    } catch (ex) {
      swal({ icon: "error", title: "Upload Failed", text: ex.message });
    }
  };

  /* ---------------- Persistence ---------------- */
  const saveAll = async () => {
    setSaving(true);
    try {
      if (activePage) {
        await apiSend(`/admin/cms/pages/${activePage.id}`, "PUT", {
          title: activePage.title,
          slug: activePage.slug,
          seo_title: activePage.seo_title || "",
          seo_description: activePage.seo_description || "",
          is_published: activePage.is_published,
          layout: activePage.layout,
        });
      }
      await apiSend("/admin/cms/config", "PUT", { design, navigation, footer });
      toast({ icon: "success", title: "Published Live", text: "Page layout, theme, menu & footer saved." });
    } catch (ex) {
      swal({ icon: "error", title: "Save Failed", text: ex.message });
    } finally {
      setSaving(false);
    }
  };

  const createPage = async (e) => {
    e.preventDefault();
    if (!newPageTitle.trim()) return;
    try {
      const res = await apiSend("/admin/cms/pages", "POST", {
        title: newPageTitle.trim(),
        slug: (newPageSlug || newPageTitle).trim(),
        is_published: true,
      });
      setPages((prev) => [...prev, res.page]);
      setActivePageId(res.page.id);
      setNewPageTitle("");
      setNewPageSlug("");
      toast({ icon: "success", title: "Page Created", text: `/p/${res.page.slug}` });
    } catch (ex) {
      swal({ icon: "error", title: "Create Page Failed", text: ex.message });
    }
  };

  const deletePage = async (pg) => {
    try {
      await apiSend(`/admin/cms/pages/${pg.id}`, "DELETE");
      const rest = pages.filter((x) => x.id !== pg.id);
      setPages(rest);
      if (activePageId === pg.id && rest[0]) setActivePageId(rest[0].id);
      toast({ icon: "success", title: "Page Deleted" });
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  const resetDefaults = async () => {
    try {
      await apiSend("/admin/cms/reset", "POST", {});
      await loadAll();
      toast({ icon: "success", title: "Reset Complete", text: "Restored default OpenIX template." });
    } catch (ex) {
      swal({ icon: "error", title: "Reset Failed", text: ex.message });
    }
  };

  /* ---------------- Selected Element Lookup ---------------- */
  const selSec = selected ? layout.find((s) => s.id === selected.secId) : null;
  const selBlock =
    selected?.kind === "block" && selSec
      ? (selSec.columns?.[selected.colIdx] || []).find((b) => b.id === selected.blockId)
      : null;

  if (loading) {
    return <div className="py-16 text-center text-xs text-slate-500">Loading Visual Page Builder...</div>;
  }

  const liveUrl = activePage?.is_homepage ? "/" : `/p/${activePage?.slug || ""}`;
  const canvasWidthCls = viewport === "mobile" ? "max-w-[390px]" : viewport === "tablet" ? "max-w-[768px]" : "max-w-full";

  return (
    <div className="space-y-3 text-xs">
      {/* Elementor-Style Top Studio Toolbar */}
      <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-sm">
        <div className="flex flex-wrap items-center gap-2">
          <span className="font-bold text-slate-900 flex items-center gap-1.5">
            <LayoutTemplate className="h-4 w-4 text-emerald-700" /> Page Builder
          </span>
          <select
            value={activePage?.id || ""}
            onChange={(e) => { setActivePageId(Number(e.target.value)); setSelected(null); }}
            className="h-8 rounded-md border border-slate-200 bg-slate-50 px-2.5 font-semibold text-slate-800"
          >
            {pages.map((pg) => (
              <option key={pg.id} value={pg.id}>
                {pg.title} ({pg.is_homepage ? "/" : `/p/${pg.slug}`})
              </option>
            ))}
          </select>

          {/* 30-Language Content Editor Selector */}
          <div className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-slate-50 px-2 h-8">
            <Globe className="h-3.5 w-3.5 text-emerald-700" />
            <select
              value={editLang}
              onChange={(e) => setEditLang(e.target.value)}
              className="bg-transparent font-semibold text-slate-800 focus:outline-none"
              title="Editing Language"
            >
              {EU_LANGS.map((l) => (
                <option key={l.code} value={l.code}>{l.label} — {l.name}</option>
              ))}
            </select>
          </div>
        </div>

        {/* Center Viewport & Color Mode Preview Toggles */}
        <div className="flex items-center gap-1.5">
          <div className="inline-flex rounded-md border border-slate-200 bg-slate-50 p-0.5">
            {[
              { id: "desktop", icon: Monitor },
              { id: "tablet", icon: Tablet },
              { id: "mobile", icon: Smartphone },
            ].map((vp) => {
              const Icon = vp.icon;
              return (
                <button
                  key={vp.id}
                  type="button"
                  onClick={() => setViewport(vp.id)}
                  className={`p-1.5 rounded ${viewport === vp.id ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-200/70"}`}
                  title={vp.id}
                >
                  <Icon className="h-3.5 w-3.5" />
                </button>
              );
            })}
          </div>
          <button
            type="button"
            onClick={() => setCanvasDark((v) => !v)}
            className="h-8 w-8 rounded-md border border-slate-200 bg-white flex items-center justify-center text-slate-700 hover:bg-slate-50"
            title="Toggle Canvas Light/Dark Preview"
          >
            {canvasDark ? <Sun className="h-3.5 w-3.5 text-amber-500" /> : <Moon className="h-3.5 w-3.5" />}
          </button>
        </div>

        {/* Right Actions */}
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={resetDefaults} className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-600 hover:bg-slate-50">
            <RotateCcw className="h-3.5 w-3.5" /> Reset
          </button>
          <a href={liveUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-50">
            <ExternalLink className="h-3.5 w-3.5" /> View Live
          </a>
          <button
            type="button"
            onClick={saveAll}
            disabled={saving}
            className="inline-flex items-center gap-1.5 rounded-md bg-emerald-700 hover:bg-emerald-800 px-3.5 py-1.5 font-semibold text-white shadow-sm disabled:opacity-50"
          >
            <Save className="h-3.5 w-3.5" /> {saving ? "Saving..." : "Save & Publish"}
          </button>
        </div>
      </div>

      {/* 3-Pane Elementor Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-3 items-start">
        {/* LEFT PANE: Widgets / Pages / Menu / 4 Themes / Footer */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 bg-white overflow-hidden shadow-sm">
          <div className="grid grid-cols-5 border-b border-slate-200 bg-slate-50 text-[10px] font-bold">
            {[
              { id: "elements", icon: Plus, label: "Blocks" },
              { id: "pages", icon: FileText, label: "Pages" },
              { id: "menu", icon: MenuIcon, label: "Menu" },
              { id: "theme", icon: Palette, label: "Themes" },
              { id: "footer", icon: PanelBottom, label: "Footer" },
            ].map((tb) => {
              const Icon = tb.icon;
              return (
                <button
                  key={tb.id}
                  type="button"
                  onClick={() => setLeftTab(tb.id)}
                  className={`py-2.5 flex flex-col items-center gap-1 border-b-2 transition-colors ${
                    leftTab === tb.id ? "border-emerald-700 text-emerald-700 bg-white" : "border-transparent text-slate-500 hover:text-slate-900"
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tb.label}</span>
                </button>
              );
            })}
          </div>

          <div className="p-3 max-h-[72vh] overflow-y-auto space-y-3">
            {/* TAB 1: WIDGET PALETTE & KANBAN SECTIONS */}
            {leftTab === "elements" && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Add Kanban Section</div>
                  <div className="grid grid-cols-4 gap-1.5">
                    {[1, 2, 3, 4].map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => addSection(n)}
                        className="rounded-md border border-slate-200 bg-slate-50 hover:border-emerald-500 hover:bg-emerald-50 py-1.5 font-mono font-semibold text-slate-700"
                      >
                        {n} Col
                      </button>
                    ))}
                  </div>
                </div>
                <div className="space-y-1.5 pt-2 border-t border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Drag or Click Element</div>
                  <div className="grid grid-cols-2 gap-1.5">
                    {WIDGET_PALETTE.map((w) => {
                      const Icon = w.icon;
                      return (
                        <button
                          key={w.type}
                          type="button"
                          draggable
                          onDragStart={(e) => {
                            e.dataTransfer.setData("application/openix-block", JSON.stringify({ kind: "new", type: w.type }));
                          }}
                          onClick={() => addBlock(w.type)}
                          className="rounded-lg border border-slate-200 bg-white hover:border-emerald-500 hover:bg-emerald-50/40 p-2.5 text-left flex flex-col gap-1.5 transition-colors cursor-grab"
                        >
                          <Icon className="h-4 w-4 text-emerald-700" />
                          <span className="text-[11px] font-semibold text-slate-800 leading-tight">{w.label}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </>
            )}

            {/* TAB 2: MULTI-PAGE CMS MANAGER */}
            {leftTab === "pages" && (
              <div className="space-y-4">
                <form onSubmit={createPage} className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="font-bold text-slate-800 flex items-center gap-1.5"><FilePlus2 className="h-3.5 w-3.5 text-emerald-700" /> Create New Page</div>
                  <input value={newPageTitle} onChange={(e) => setNewPageTitle(e.target.value)} placeholder="Page Title (e.g. About Us)" className="w-full h-8 rounded border border-slate-200 bg-white px-2.5" />
                  <input value={newPageSlug} onChange={(e) => setNewPageSlug(e.target.value)} placeholder="Slug (e.g. about)" className="w-full h-8 rounded border border-slate-200 bg-white px-2.5 font-mono" />
                  <button type="submit" className="w-full rounded-md bg-emerald-700 hover:bg-emerald-800 py-1.5 font-semibold text-white">Add Page</button>
                </form>

                <div className="space-y-1.5">
                  {pages.map((pg) => (
                    <div
                      key={pg.id}
                      className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 ${
                        pg.id === activePage?.id ? "border-emerald-600 bg-emerald-50/50" : "border-slate-200 bg-white"
                      }`}
                    >
                      <button type="button" onClick={() => setActivePageId(pg.id)} className="text-left min-w-0 flex-1">
                        <div className="font-bold text-slate-900 truncate">{pg.title}</div>
                        <div className="text-[10px] font-mono text-slate-500">{pg.is_homepage ? "/ (Homepage)" : `/p/${pg.slug}`}</div>
                      </button>
                      {!pg.is_homepage && (
                        <button type="button" onClick={() => deletePage(pg)} className="p-1 text-red-500 hover:bg-red-50 rounded">
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 3: HEADER MEGA-MENU & LOGIN/REGISTER BUTTONS */}
            {leftTab === "menu" && (
              <div className="space-y-4">
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                  <div className="font-bold text-slate-800">Header Login &amp; Register Buttons</div>
                  <label className="flex items-center justify-between">
                    <span>Show Sign In Button</span>
                    <input type="checkbox" checked={navigation.show_login_btn !== false} onChange={(e) => setNavigation({ ...navigation, show_login_btn: e.target.checked })} className="accent-emerald-700" />
                  </label>
                  <input value={navigation[fieldKey("login_btn_label")] ?? navigation.login_btn_label ?? ""} onChange={(e) => setNavigation({ ...navigation, [fieldKey("login_btn_label")]: e.target.value })} placeholder="Sign In label" className="w-full h-8 rounded border border-slate-200 bg-white px-2" />
                  <input value={navigation.login_btn_href || "/login"} onChange={(e) => setNavigation({ ...navigation, login_btn_href: e.target.value })} placeholder="/login" className="w-full h-8 rounded border border-slate-200 bg-white px-2 font-mono" />

                  <label className="flex items-center justify-between pt-2 border-t border-slate-200">
                    <span>Show Register Button</span>
                    <input type="checkbox" checked={navigation.show_register_btn !== false} onChange={(e) => setNavigation({ ...navigation, show_register_btn: e.target.checked })} className="accent-emerald-700" />
                  </label>
                  <input value={navigation[fieldKey("register_btn_label")] ?? navigation.register_btn_label ?? ""} onChange={(e) => setNavigation({ ...navigation, [fieldKey("register_btn_label")]: e.target.value })} placeholder="Connect Network label" className="w-full h-8 rounded border border-slate-200 bg-white px-2" />
                  <input value={navigation.register_btn_href || "/register"} onChange={(e) => setNavigation({ ...navigation, register_btn_href: e.target.value })} placeholder="/register" className="w-full h-8 rounded border border-slate-200 bg-white px-2 font-mono" />
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Mega-Menu Groups</span>
                    <button
                      type="button"
                      onClick={() =>
                        setNavigation({
                          ...navigation,
                          menus: [...(navigation.menus || []), { id: makeUid("menu"), label: "New Menu", label_tr: "Yeni Menü", items: [] }],
                        })
                      }
                      className="rounded bg-emerald-700 text-white px-2 py-1 text-[10px] font-semibold"
                    >
                      + Group
                    </button>
                  </div>

                  {(navigation.menus || []).map((grp, gIdx) => (
                    <div key={grp.id || gIdx} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-2">
                      <div className="flex items-center gap-1.5">
                        <input
                          value={grp[fieldKey("label")] ?? grp.label ?? ""}
                          onChange={(e) => {
                            const menus = [...(navigation.menus || [])];
                            menus[gIdx] = { ...menus[gIdx], [fieldKey("label")]: e.target.value };
                            setNavigation({ ...navigation, menus });
                          }}
                          className="flex-1 h-7 rounded border border-slate-200 px-2 font-bold"
                        />
                        <button
                          type="button"
                          onClick={() => setNavigation({ ...navigation, menus: (navigation.menus || []).filter((_, i) => i !== gIdx) })}
                          className="p-1 text-red-500 hover:bg-red-50 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>

                      <div className="space-y-1.5 pl-2 border-l-2 border-slate-100">
                        {(grp.items || []).map((it, iIdx) => (
                          <div key={it.id || iIdx} className="space-y-1 rounded bg-slate-50 p-1.5">
                            <div className="flex items-center gap-1">
                              <input
                                value={it[fieldKey("label")] ?? it.label ?? ""}
                                onChange={(e) => {
                                  const menus = [...(navigation.menus || [])];
                                  const items = [...(menus[gIdx].items || [])];
                                  items[iIdx] = { ...items[iIdx], [fieldKey("label")]: e.target.value };
                                  menus[gIdx] = { ...menus[gIdx], items };
                                  setNavigation({ ...navigation, menus });
                                }}
                                placeholder="Link Label"
                                className="flex-1 h-7 rounded border border-slate-200 bg-white px-1.5 text-[11px]"
                              />
                              <button
                                type="button"
                                onClick={() => {
                                  const menus = [...(navigation.menus || [])];
                                  menus[gIdx] = { ...menus[gIdx], items: (menus[gIdx].items || []).filter((_, k) => k !== iIdx) };
                                  setNavigation({ ...navigation, menus });
                                }}
                                className="p-1 text-red-500"
                              >
                                <Trash2 className="h-3 w-3" />
                              </button>
                            </div>
                            <input
                              value={it.href || ""}
                              onChange={(e) => {
                                const menus = [...(navigation.menus || [])];
                                const items = [...(menus[gIdx].items || [])];
                                items[iIdx] = { ...items[iIdx], href: e.target.value };
                                menus[gIdx] = { ...menus[gIdx], items };
                                setNavigation({ ...navigation, menus });
                              }}
                              placeholder="/p/about or /#services"
                              className="w-full h-7 rounded border border-slate-200 bg-white px-1.5 font-mono text-[10px]"
                            />
                          </div>
                        ))}
                        <button
                          type="button"
                          onClick={() => {
                            const menus = [...(navigation.menus || [])];
                            const items = [...(menus[gIdx].items || []), { id: makeUid("mi"), label: "New Link", label_tr: "Yeni Bağlantı", href: "/", icon: "layers", external: false }];
                            menus[gIdx] = { ...menus[gIdx], items };
                            setNavigation({ ...navigation, menus });
                          }}
                          className="text-[10px] font-semibold text-emerald-700 hover:underline"
                        >
                          + Add Menu Link
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* TAB 4: 4 HOMEPAGE THEME MODELS & BRAND PALETTE */}
            {leftTab === "theme" && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">4 Homepage Theme Models</div>
                  {HOMEPAGE_THEMES.map((tm) => {
                    const active = (design.homepage_theme || "editorial-slider") === tm.id;
                    return (
                      <button
                        key={tm.id}
                        type="button"
                        onClick={() => setDesign({ ...design, homepage_theme: tm.id })}
                        className={`w-full rounded-lg border p-2.5 text-left transition-colors ${
                          active ? "border-emerald-600 bg-emerald-50" : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="font-bold text-slate-900">{tm.name}</span>
                          {active && <Check className="h-3.5 w-3.5 text-emerald-700" />}
                        </div>
                        <div className="text-[11px] text-slate-500 mt-0.5">{tm.desc}</div>
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">Colors &amp; Corners</div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Primary Color</label>
                      <input type="color" value={design.primary_color || "#047857"} onChange={(e) => setDesign({ ...design, primary_color: e.target.value })} className="h-8 w-full rounded border border-slate-200 cursor-pointer" />
                    </div>
                    <div>
                      <label className="block text-[11px] font-semibold text-slate-600 mb-1">Accent Color</label>
                      <input type="color" value={design.accent_color || "#059669"} onChange={(e) => setDesign({ ...design, accent_color: e.target.value })} className="h-8 w-full rounded border border-slate-200 cursor-pointer" />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-semibold text-slate-600 mb-1">Button Shape</label>
                    <div className="grid grid-cols-3 gap-1">
                      {["sharp", "rounded", "pill"].map((r) => (
                        <button
                          key={r}
                          type="button"
                          onClick={() => setDesign({ ...design, button_radius: r })}
                          className={`py-1.5 rounded border text-[11px] font-semibold capitalize ${
                            (design.button_radius || "rounded") === r ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200 text-slate-600"
                          }`}
                        >
                          {r}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* TAB 5: FOOTER DESIGNER */}
            {leftTab === "footer" && (
              <div className="space-y-3">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Footer Description ({editLang.toUpperCase()})</label>
                  <textarea
                    rows={3}
                    value={footer[fieldKey("description")] ?? footer.description ?? ""}
                    onChange={(e) => setFooter({ ...footer, [fieldKey("description")]: e.target.value })}
                    className="w-full rounded border border-slate-200 p-2"
                  />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">NOC Contact Email</label>
                  <input value={footer.noc_email || ""} onChange={(e) => setFooter({ ...footer, noc_email: e.target.value })} placeholder="noc@yourmail.com" className="w-full h-8 rounded border border-slate-200 px-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Abuse Contact Email</label>
                  <input value={footer.abuse_email || ""} onChange={(e) => setFooter({ ...footer, abuse_email: e.target.value })} placeholder="abuse@yourmail.com" className="w-full h-8 rounded border border-slate-200 px-2 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Copyright Line</label>
                  <input value={footer.copyright_text || ""} onChange={(e) => setFooter({ ...footer, copyright_text: e.target.value })} className="w-full h-8 rounded border border-slate-200 px-2" />
                </div>
                <label className="flex items-center justify-between">
                  <span>Show MANRS / Euro-IX Badges</span>
                  <input type="checkbox" checked={footer.show_badges !== false} onChange={(e) => setFooter({ ...footer, show_badges: e.target.checked })} className="accent-emerald-700" />
                </label>
                <div className="rounded-md border border-slate-200 bg-slate-50 p-2 text-[11px] text-slate-500">
                  Center footer attribution (<strong>Powered by OpenIX</strong>) stays fixed automatically.
                </div>
              </div>
            )}
          </div>
        </div>

        {/* CENTER PANE: LIVE WYSIWYG KANBAN CANVAS */}
        <div className="xl:col-span-6 rounded-xl border border-slate-200 bg-slate-100/80 p-3 min-h-[72vh] overflow-auto">
          <div className={`mx-auto w-full transition-all duration-200 rounded-xl overflow-hidden border border-slate-300 shadow-lg bg-white ${canvasWidthCls} ${canvasDark ? "dark" : ""}`}>
            <CmsBlockRenderer
              layout={layout}
              design={design}
              lang={editLang}
              overview={overview}
              editorMode
              selectedId={selected?.blockId || selected?.secId}
              onSelectSection={(secId) => setSelected({ kind: "section", secId })}
              onSelectBlock={(secId, colIdx, blockId) => setSelected({ kind: "block", secId, colIdx, blockId })}
              onMoveBlock={moveBlock}
              onDeleteBlock={deleteBlock}
              onDuplicateBlock={duplicateBlock}
              onDropBlock={handleDropBlock}
            />
            <div className="p-4 text-center border-t border-slate-200 bg-slate-50">
              <button
                type="button"
                onClick={() => addSection(1)}
                className="inline-flex items-center gap-1.5 rounded-md border border-dashed border-slate-300 bg-white hover:border-emerald-500 px-4 py-2 font-semibold text-slate-700"
              >
                <Plus className="h-3.5 w-3.5 text-emerald-700" /> Add New Section
              </button>
            </div>
          </div>
        </div>

        {/* RIGHT PANE: LIVE ELEMENTOR INSPECTOR */}
        <div className="xl:col-span-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-sm max-h-[75vh] overflow-y-auto space-y-4">
          <div className="font-bold text-slate-900 pb-2 border-b border-slate-100 flex items-center justify-between">
            <span>{selBlock ? `Edit: ${selBlock.type}` : selSec ? "Section Layout" : "Inspector"}</span>
            <span className="font-mono text-[10px] rounded bg-emerald-50 text-emerald-800 px-1.5 py-0.5 uppercase">{editLang}</span>
          </div>

          {!selSec && !selBlock && (
            <div className="py-10 text-center text-slate-400 space-y-2">
              <Columns className="h-7 w-7 mx-auto opacity-60" />
              <p>Click any section or block on the canvas to edit its text, layout, columns, or buttons.</p>
            </div>
          )}

          {/* SECTION INSPECTOR */}
          {selSec && selected?.kind === "section" && (
            <div className="space-y-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Kanban Columns (1–4)</label>
                <div className="grid grid-cols-4 gap-1">
                  {[1, 2, 3, 4].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => setSectionCols(selSec.id, n)}
                      className={`py-1.5 rounded border font-mono font-semibold ${
                        (selSec.columns?.length || 1) === n ? "border-emerald-600 bg-emerald-50 text-emerald-800" : "border-slate-200"
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Background Surface</label>
                <select
                  value={selSec.bg || "white"}
                  onChange={(e) => updateActiveLayout((arr) => arr.map((s) => (s.id === selSec.id ? { ...s, bg: e.target.value } : s)))}
                  className="w-full h-8 rounded border border-slate-200 px-2"
                >
                  <option value="white">White</option>
                  <option value="muted">Soft Slate</option>
                  <option value="dark">Deep Navy (Dark)</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Vertical Padding</label>
                <select
                  value={selSec.padding || "normal"}
                  onChange={(e) => updateActiveLayout((arr) => arr.map((s) => (s.id === selSec.id ? { ...s, padding: e.target.value } : s)))}
                  className="w-full h-8 rounded border border-slate-200 px-2"
                >
                  <option value="none">None (Full Bleed)</option>
                  <option value="compact">Compact</option>
                  <option value="normal">Normal</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Anchor ID (#slug)</label>
                <input
                  value={selSec.anchor || ""}
                  onChange={(e) => updateActiveLayout((arr) => arr.map((s) => (s.id === selSec.id ? { ...s, anchor: e.target.value } : s)))}
                  placeholder="services"
                  className="w-full h-8 rounded border border-slate-200 px-2 font-mono"
                />
              </div>
              <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => moveSection(selSec.id, "up")} className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 py-1.5 font-semibold hover:bg-slate-50"><ArrowUp className="h-3.5 w-3.5" /> Up</button>
                <button type="button" onClick={() => moveSection(selSec.id, "down")} className="inline-flex items-center justify-center gap-1 rounded border border-slate-200 py-1.5 font-semibold hover:bg-slate-50"><ArrowDown className="h-3.5 w-3.5" /> Down</button>
              </div>
              <button type="button" onClick={() => deleteSection(selSec.id)} className="w-full inline-flex items-center justify-center gap-1 rounded bg-red-50 border border-red-200 py-2 font-semibold text-red-700 hover:bg-red-100">
                <Trash2 className="h-3.5 w-3.5" /> Delete Section
              </button>
            </div>
          )}

          {/* BLOCK INSPECTOR */}
          {selBlock && (
            <div className="space-y-3">
              {/* Kanban Quick Position Controls */}
              <div className="grid grid-cols-4 gap-1">
                <button type="button" onClick={() => moveBlock(selected.secId, selected.colIdx, selBlock.id, "left")} className="rounded border border-slate-200 py-1.5 flex items-center justify-center hover:bg-slate-50" title="Move Left"><ArrowLeft className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => moveBlock(selected.secId, selected.colIdx, selBlock.id, "right")} className="rounded border border-slate-200 py-1.5 flex items-center justify-center hover:bg-slate-50" title="Move Right"><ArrowRight className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => moveBlock(selected.secId, selected.colIdx, selBlock.id, "up")} className="rounded border border-slate-200 py-1.5 flex items-center justify-center hover:bg-slate-50" title="Move Up"><ArrowUp className="h-3.5 w-3.5" /></button>
                <button type="button" onClick={() => moveBlock(selected.secId, selected.colIdx, selBlock.id, "down")} className="rounded border border-slate-200 py-1.5 flex items-center justify-center hover:bg-slate-50" title="Move Down"><ArrowDown className="h-3.5 w-3.5" /></button>
              </div>

              {/* Generic Multilingual Text Fields present on block */}
              {["eyebrow", "title", "subtitle", "desc", "body", "caption", "primaryLabel", "ctaPrimary", "ctaSecondary", "ctaLabel"].map((k) => {
                if (!(k in (selBlock.props || {}))) return null;
                const lk = fieldKey(k);
                const val = selBlock.props[lk] ?? selBlock.props[k] ?? "";
                const isLong = k === "body" || k === "desc" || k === "subtitle";
                return (
                  <div key={k}>
                    <label className="block font-semibold text-slate-700 mb-1 capitalize">{k} ({editLang.toUpperCase()})</label>
                    {isLong ? (
                      <textarea rows={3} value={val} onChange={(e) => updateSelectedBlockProps({ [lk]: e.target.value })} className="w-full rounded border border-slate-200 p-2" />
                    ) : (
                      <input value={val} onChange={(e) => updateSelectedBlockProps({ [lk]: e.target.value })} className="w-full h-8 rounded border border-slate-200 px-2" />
                    )}
                  </div>
                );
              })}

              {/* Link URLs */}
              {["primaryHref", "secondaryHref", "ctaHref", "href"].map((k) => {
                if (!(k in (selBlock.props || {}))) return null;
                return (
                  <div key={k}>
                    <label className="block font-semibold text-slate-700 mb-1">{k}</label>
                    <input value={selBlock.props[k] || ""} onChange={(e) => updateSelectedBlockProps({ [k]: e.target.value })} className="w-full h-8 rounded border border-slate-200 px-2 font-mono" />
                  </div>
                );
              })}

              {/* Image Uploader for Image/Banner Blocks */}
              {"image" in (selBlock.props || {}) && (
                <div className="space-y-1.5">
                  <label className="block font-semibold text-slate-700">Image URL / Upload</label>
                  <input value={selBlock.props.image || ""} onChange={(e) => updateSelectedBlockProps({ image: e.target.value })} className="w-full h-8 rounded border border-slate-200 px-2 font-mono" />
                  <label className="inline-flex items-center gap-1.5 rounded border border-slate-200 bg-slate-50 px-2.5 py-1.5 font-semibold text-slate-700 hover:bg-slate-100 cursor-pointer">
                    <Upload className="h-3.5 w-3.5" /> Upload Image
                    <input type="file" accept="image/*" className="hidden" onChange={(e) => uploadMedia(e.target.files?.[0], (url) => updateSelectedBlockProps({ image: url }))} />
                  </label>
                </div>
              )}

              {/* Live Traffic Widget Metric & Interface Selector */}
              {selBlock.type === "live_traffic_widget" && (
                <div className="space-y-3 pt-2 border-t border-slate-100">
                  <div className="font-bold text-slate-800">Network Metric Source</div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Metric Scope</label>
                    <select
                      value={selBlock.props.metric_scope || "all"}
                      onChange={(e) => updateSelectedBlockProps({ metric_scope: e.target.value })}
                      className="w-full h-8 rounded border border-slate-200 px-2 bg-white"
                    >
                      <option value="all">All Network Interfaces (Total Aggregate)</option>
                      <option value="members">Member Peering Ports Only</option>
                      <option value="switch">Specific Switch / Router</option>
                      <option value="interfaces">Selected Interfaces (Multi-Select)</option>
                      <option value="member">Specific Member / ASN</option>
                    </select>
                  </div>

                  {(selBlock.props.metric_scope || "all") === "switch" && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Switch / Router</label>
                      <select
                        value={selBlock.props.switch_id || ""}
                        onChange={(e) => updateSelectedBlockProps({ switch_id: e.target.value })}
                        className="w-full h-8 rounded border border-slate-200 px-2 bg-white"
                      >
                        <option value="">-- Select Switch --</option>
                        {(trafficSources.switches || []).map((sw) => (
                          <option key={sw.id} value={String(sw.id)}>
                            {sw.name} ({sw.vendor} {sw.model})
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(selBlock.props.metric_scope || "all") === "member" && (
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Member / ASN</label>
                      <select
                        value={selBlock.props.member_id || ""}
                        onChange={(e) => updateSelectedBlockProps({ member_id: e.target.value })}
                        className="w-full h-8 rounded border border-slate-200 px-2 bg-white"
                      >
                        <option value="">-- Select Member --</option>
                        {(trafficSources.members || []).map((m) => (
                          <option key={m.id} value={String(m.id)}>
                            AS{m.asn} — {m.shortname || m.name}
                          </option>
                        ))}
                      </select>
                    </div>
                  )}

                  {(selBlock.props.metric_scope || "all") === "interfaces" && (
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <label className="font-semibold text-slate-700">
                          Interfaces ({(selBlock.props.selected_interfaces || []).length} selected)
                        </label>
                        {(selBlock.props.selected_interfaces || []).length > 0 && (
                          <button
                            type="button"
                            onClick={() => updateSelectedBlockProps({ selected_interfaces: [] })}
                            className="text-[10px] font-semibold text-red-600 hover:underline"
                          >
                            Clear
                          </button>
                        )}
                      </div>
                      <input
                        value={ifaceSearch}
                        onChange={(e) => setIfaceSearch(e.target.value)}
                        placeholder="Filter interface or switch..."
                        className="w-full h-7 rounded border border-slate-200 px-2 text-[11px]"
                      />
                      <div className="max-h-44 overflow-y-auto rounded border border-slate-200 bg-slate-50 p-1.5 space-y-1">
                        {(trafficSources.interfaces || [])
                          .filter((it) => {
                            const q = ifaceSearch.trim().toLowerCase();
                            if (!q) return true;
                            return (
                              (it.port_name || "").toLowerCase().includes(q) ||
                              (it.switch_name || "").toLowerCase().includes(q)
                            );
                          })
                          .map((it) => {
                            const cur = Array.isArray(selBlock.props.selected_interfaces)
                              ? selBlock.props.selected_interfaces
                              : [];
                            const checked = cur.includes(it.key);
                            const peakMbps = ((Math.max(it.peak_in_bps || 0, it.peak_out_bps || 0)) / 1e6).toFixed(1);
                            return (
                              <label
                                key={it.key}
                                className="flex items-center justify-between gap-2 rounded bg-white px-2 py-1 border border-slate-100 cursor-pointer hover:border-emerald-300"
                              >
                                <span className="inline-flex items-center gap-1.5 min-w-0">
                                  <input
                                    type="checkbox"
                                    checked={checked}
                                    onChange={(e) => {
                                      const next = e.target.checked
                                        ? [...cur, it.key]
                                        : cur.filter((k) => k !== it.key);
                                      updateSelectedBlockProps({ selected_interfaces: next });
                                    }}
                                    className="accent-emerald-700 shrink-0"
                                  />
                                  <span className="truncate font-mono text-[10.5px] text-slate-800" title={`${it.switch_name} / ${it.port_name}`}>
                                    {it.port_name}
                                    <span className="text-slate-400"> · {it.switch_name}</span>
                                  </span>
                                </span>
                                <span className="font-mono text-[10px] text-emerald-700 shrink-0">{peakMbps}M</span>
                              </label>
                            );
                          })}
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Metric Unit</label>
                      <select
                        value={selBlock.props.metric_type || "bits"}
                        onChange={(e) => updateSelectedBlockProps({ metric_type: e.target.value })}
                        className="w-full h-8 rounded border border-slate-200 px-2 bg-white"
                      >
                        <option value="bits">Bits / sec (bps)</option>
                        <option value="packets">Packets / sec (pps)</option>
                      </select>
                    </div>
                    <div>
                      <label className="block font-semibold text-slate-700 mb-1">Default Range</label>
                      <select
                        value={selBlock.props.default_range || "24h"}
                        onChange={(e) => updateSelectedBlockProps({ default_range: e.target.value })}
                        className="w-full h-8 rounded border border-slate-200 px-2 bg-white"
                      >
                        <option value="24h">24 Hours</option>
                        <option value="7d">7 Days</option>
                        <option value="30d">30 Days</option>
                        <option value="1y">1 Year</option>
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-1">
                    <label className="flex items-center justify-between">
                      <span>Show KPI Summary Cards</span>
                      <input
                        type="checkbox"
                        checked={selBlock.props.showStats !== false}
                        onChange={(e) => updateSelectedBlockProps({ showStats: e.target.checked })}
                        className="accent-emerald-700"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>Show Timeframe Switcher</span>
                      <input
                        type="checkbox"
                        checked={selBlock.props.showRangePicker !== false}
                        onChange={(e) => updateSelectedBlockProps({ showRangePicker: e.target.checked })}
                        className="accent-emerald-700"
                      />
                    </label>
                    <label className="flex items-center justify-between">
                      <span>Show Connected Networks Bar</span>
                      <input
                        type="checkbox"
                        checked={selBlock.props.showDirectoryCta !== false}
                        onChange={(e) => updateSelectedBlockProps({ showDirectoryCta: e.target.checked })}
                        className="accent-emerald-700"
                      />
                    </label>
                  </div>
                </div>
              )}

              {/* Hero Slider Slides Editor */}
              {selBlock.type === "hero_slider" && (
                <div className="space-y-2.5 pt-2 border-t border-slate-100">
                  <div className="flex items-center justify-between">
                    <span className="font-bold text-slate-800">Slides ({(selBlock.props.slides || []).length})</span>
                    <button
                      type="button"
                      onClick={() =>
                        updateSelectedBlockProps({
                          slides: [
                            ...(selBlock.props.slides || []),
                            {
                              image: "/slides/slide-1.webp?v=2",
                              tab: "New Slide",
                              eyebrow: "Highlight",
                              title: "New Slide Headline",
                              desc: "Describe your interconnection advantage.",
                              ctaPrimary: "Connect Network",
                              primaryHref: "/register",
                            },
                          ],
                        })
                      }
                      className="rounded bg-emerald-700 text-white px-2 py-0.5 text-[10px] font-semibold"
                    >
                      + Slide
                    </button>
                  </div>
                  {(selBlock.props.slides || []).map((sl, idx) => (
                    <div key={idx} className="rounded-lg border border-slate-200 bg-slate-50 p-2 space-y-1.5">
                      <div className="flex items-center justify-between">
                        <span className="font-mono font-bold text-[10px] text-emerald-700">SLIDE #{idx + 1}</span>
                        <button
                          type="button"
                          onClick={() => updateSelectedBlockProps({ slides: (selBlock.props.slides || []).filter((_, i) => i !== idx) })}
                          className="text-red-500"
                        >
                          <Trash2 className="h-3 w-3" />
                        </button>
                      </div>
                      <input
                        value={sl[fieldKey("title")] ?? sl.title ?? ""}
                        onChange={(e) => {
                          const slides = [...(selBlock.props.slides || [])];
                          slides[idx] = { ...slides[idx], [fieldKey("title")]: e.target.value };
                          updateSelectedBlockProps({ slides });
                        }}
                        placeholder="Slide Title"
                        className="w-full h-7 rounded border border-slate-200 bg-white px-2 font-semibold"
                      />
                      <textarea
                        rows={2}
                        value={sl[fieldKey("desc")] ?? sl.desc ?? ""}
                        onChange={(e) => {
                          const slides = [...(selBlock.props.slides || [])];
                          slides[idx] = { ...slides[idx], [fieldKey("desc")]: e.target.value };
                          updateSelectedBlockProps({ slides });
                        }}
                        placeholder="Slide Description"
                        className="w-full rounded border border-slate-200 bg-white p-1.5"
                      />
                      <div className="flex items-center gap-1.5">
                        <input
                          value={sl.image || ""}
                          onChange={(e) => {
                            const slides = [...(selBlock.props.slides || [])];
                            slides[idx] = { ...slides[idx], image: e.target.value };
                            updateSelectedBlockProps({ slides });
                          }}
                          placeholder="/slides/slide-1.webp"
                          className="flex-1 h-7 rounded border border-slate-200 bg-white px-1.5 font-mono text-[10px]"
                        />
                        <label className="h-7 px-2 rounded border border-slate-200 bg-white flex items-center cursor-pointer hover:bg-slate-100" title="Upload Photo">
                          <Upload className="h-3 w-3 text-slate-600" />
                          <input
                            type="file"
                            accept="image/*"
                            className="hidden"
                            onChange={(e) =>
                              uploadMedia(e.target.files?.[0], (url) => {
                                const slides = [...(selBlock.props.slides || [])];
                                slides[idx] = { ...slides[idx], image: url };
                                updateSelectedBlockProps({ slides });
                              })
                            }
                          />
                        </label>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              <button
                type="button"
                onClick={() => deleteBlock(selected.secId, selected.colIdx, selBlock.id)}
                className="w-full inline-flex items-center justify-center gap-1 rounded bg-red-50 border border-red-200 py-2 font-semibold text-red-700 hover:bg-red-100"
              >
                <Trash2 className="h-3.5 w-3.5" /> Delete Block
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
