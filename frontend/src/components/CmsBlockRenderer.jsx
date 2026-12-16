import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Activity,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Building2,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Compass,
  Copy,
  Globe2,
  GripVertical,
  Headphones,
  Layers,
  Lock,
  Mail,
  MapPin,
  Network,
  Search,
  Server,
  ShieldCheck,
  Trash2,
  Waypoints,
  Zap,
} from "lucide-react";
import { formatBitsPerSec, formatPortSpeed } from "../lib/format";
import ExchangeBadges from "./ExchangeBadges";
import MemberBadges from "./MemberBadges";
import RouterVendorBadge, { AsnIconStrip } from "./RouterVendorBadge";

const TrafficChart = lazy(() => import("./TrafficChart"));

function slideSrcSet(imgUrl) {
  if (!imgUrl || typeof imgUrl !== "string") return undefined;
  const [base, query] = imgUrl.split("?");
  if (!base.startsWith("/slides/slide-") || !base.endsWith(".webp") || base.includes("-sm.webp")) {
    return undefined;
  }
  const smBase = base.replace(/\.webp$/, "-sm.webp");
  const suffix = query ? `?${query}` : "";
  return `${smBase}${suffix} 800w, ${imgUrl} 1600w`;
}

const ICON_MAP = {
  zap: Zap,
  building: Building2,
  globe: Globe2,
  shield: ShieldCheck,
  headphones: Headphones,
  lock: Lock,
  network: Network,
  waypoints: Waypoints,
  server: Server,
  layers: Layers,
  compass: Compass,
  activity: Activity,
  "map-pin": MapPin,
};

export function pickLang(obj, key, lang = "en") {
  if (!obj) return "";
  const code = (lang || "en").toLowerCase().slice(0, 2);
  if (code !== "en") {
    const specific = obj[`${key}_${code}`];
    if (specific !== undefined && specific !== null && String(specific).trim() !== "") {
      return specific;
    }
  }
  return obj[key] ?? "";
}

export function pickLangList(obj, key, lang = "en") {
  if (!obj) return [];
  const code = (lang || "en").toLowerCase().slice(0, 2);
  if (code !== "en" && Array.isArray(obj[`${key}_${code}`]) && obj[`${key}_${code}`].length > 0) {
    return obj[`${key}_${code}`];
  }
  return Array.isArray(obj[key]) ? obj[key] : [];
}

export function radiusClass(radius = "rounded") {
  if (radius === "sharp") return "rounded-none";
  if (radius === "pill") return "rounded-full";
  return "rounded-md";
}

export function cardRadiusClass(theme = "editorial-slider") {
  if (theme === "bento-modern") return "rounded-2xl";
  if (theme === "minimal-carrier") return "rounded-md";
  if (theme === "swiss-enterprise") return "rounded-none sm:rounded-lg";
  return "rounded-xl";
}

function ActionLink({ href = "/", className = "", style = {}, children, disabled = false }) {
  if (disabled) {
    return (
      <span className={className} style={style}>
        {children}
      </span>
    );
  }
  const h = String(href || "/").trim();
  if (h.startsWith("http://") || h.startsWith("https://") || h.startsWith("mailto:") || h.endsWith(".json")) {
    return (
      <a
        href={h}
        target={h.startsWith("mailto:") ? undefined : "_blank"}
        rel={h.startsWith("mailto:") ? undefined : "noopener noreferrer"}
        className={className}
        style={style}
      >
        {children}
      </a>
    );
  }
  if (h.startsWith("#") || h.startsWith("/#")) {
    return (
      <a href={h} className={className} style={style}>
        {children}
      </a>
    );
  }
  return (
    <Link to={h} className={className} style={style}>
      {children}
    </Link>
  );
}

/* -------------------------------------------------------------------------
   HERO SLIDER (Adapts structurally to all 4 Homepage Theme Models!)
   ------------------------------------------------------------------------- */
function HeroSliderBlock({ props, design, lang, overview, editorMode }) {
  const slides = Array.isArray(props?.slides) && props.slides.length > 0 ? props.slides : [];
  const [activeSlide, setActiveSlide] = useState(0);
  const [paused, setPaused] = useState(false);
  const [loadedSlides, setLoadedSlides] = useState(() => new Set([0]));

  const count = slides.length;
  const nextSlide = useCallback(() => setActiveSlide((p) => (count ? (p + 1) % count : 0)), [count]);
  const prevSlide = useCallback(() => setActiveSlide((p) => (count ? (p + count - 1) % count : 0)), [count]);

  useEffect(() => {
    if (activeSlide >= count && count > 0) setActiveSlide(0);
  }, [activeSlide, count]);

  useEffect(() => {
    if (activeSlide === 0 || count <= 1) return;
    setLoadedSlides((prev) => {
      const nextIdx = (activeSlide + 1) % count;
      if (prev.has(activeSlide) && prev.has(nextIdx)) return prev;
      const next = new Set(prev);
      next.add(activeSlide);
      next.add(nextIdx);
      return next;
    });
  }, [activeSlide, count]);

  useEffect(() => {
    if (count <= 1) return undefined;
    const id = setTimeout(() => {
      setLoadedSlides((prev) => {
        const nextIdx = 1 % count;
        if (prev.has(nextIdx)) return prev;
        const next = new Set(prev);
        next.add(nextIdx);
        return next;
      });
    }, 4000);
    return () => clearTimeout(id);
  }, [count]);

  useEffect(() => {
    if (paused || editorMode || count <= 1) return undefined;
    const id = setInterval(nextSlide, 6500);
    return () => clearInterval(id);
  }, [paused, editorMode, count, nextSlide]);

  if (count === 0) return null;
  const cur = slides[activeSlide] || slides[0];
  const theme = design?.homepage_theme || design?.homepage_model || "editorial-slider";
  const primary = design?.primary_color === "#059669" ? "#047857" : (design?.primary_color || "#047857");
  const accent = design?.accent_color || "#10b981";
  const ctaBg = primary;
  const btnRad = radiusClass(design?.button_radius);

  const eyebrow = pickLang(cur, "eyebrow", lang);
  const title = pickLang(cur, "title", lang);
  const desc = pickLang(cur, "desc", lang);
  const ctaPrimary = pickLang(cur, "ctaPrimary", lang);
  const ctaSecondary = pickLang(cur, "ctaSecondary", lang);
  const stats = overview?.stats || {};
  const ex = overview?.exchange || {};

  // THEME 2: Swiss Corporate Grid (Architectural 2-Column Split Hero)
  if (theme === "swiss-enterprise") {
    return (
      <section className="w-full bg-white border-b border-slate-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-6 space-y-5">
            {eyebrow && (
              <div className="inline-flex items-center gap-2 text-[11px] font-mono font-semibold uppercase tracking-wider" style={{ color: primary }}>
                <span className="h-[2px] w-6 inline-block" style={{ backgroundColor: primary }} />
                <span>{eyebrow}</span>
              </div>
            )}
            <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold tracking-tight text-slate-900 leading-[1.12]">
              {title}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 leading-relaxed">{desc}</p>
            <div className="flex flex-col sm:flex-row sm:flex-wrap gap-2.5 pt-1">
              {ctaPrimary && (
                <ActionLink
                  disabled={editorMode}
                  href={cur.primaryHref || "/register"}
                  style={{ backgroundColor: primary }}
                  className={`inline-flex items-center justify-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold text-white hover:opacity-95 transition-opacity ${btnRad}`}
                >
                  {ctaPrimary} <ArrowRight className="h-4 w-4" />
                </ActionLink>
              )}
              {ctaSecondary && (
                <ActionLink
                  disabled={editorMode}
                  href={cur.secondaryHref || "#networks"}
                  className={`inline-flex items-center justify-center gap-2 border border-slate-300 bg-white hover:bg-slate-50 px-5 py-3 text-xs sm:text-sm font-semibold text-slate-800 ${btnRad}`}
                >
                  {ctaSecondary}
                </ActionLink>
              )}
            </div>
            {count > 1 && (
              <div className="flex items-center gap-1 pt-3 border-t border-slate-100">
                {slides.map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Go to slide ${idx + 1}`}
                    aria-current={idx === activeSlide ? "true" : undefined}
                    onClick={() => setActiveSlide(idx)}
                    className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-full"
                  >
                    <span
                      style={{ backgroundColor: idx === activeSlide ? ctaBg : undefined }}
                      className={`h-1.5 rounded-full transition-all block ${idx === activeSlide ? "w-7" : "w-2 bg-slate-300"}`}
                    />
                  </button>
                ))}
                <span className="ml-auto text-[11px] font-mono text-slate-400">
                  0{activeSlide + 1} / 0{count}
                </span>
              </div>
            )}
          </div>
          <div className="lg:col-span-6">
            <div className="relative rounded-xl overflow-hidden border border-slate-200 shadow-lg aspect-[16/10] bg-slate-900">
              <img
                src={cur.image}
                srcSet={slideSrcSet(cur.image)}
                sizes="(max-width: 1024px) 100vw, 60vw"
                width={1600}
                height={900}
                fetchPriority="high"
                decoding="async"
                alt={title}
                className="h-full w-full object-cover"
              />
              <div className="absolute inset-x-0 bottom-0 bg-gradient-to-t from-slate-950/85 via-slate-950/30 to-transparent p-4 flex items-center justify-between text-white text-xs">
                <span className="font-semibold truncate">{pickLang(cur, "tab", lang) || ex.ixp_shortname || "OpenIX"}</span>
                <div className="flex items-center gap-1.5">
                  <button type="button" onClick={prevSlide} aria-label="Previous slide" className="h-7 w-7 rounded bg-white/15 hover:bg-white/25 flex items-center justify-center"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" onClick={nextSlide} aria-label="Next slide" className="h-7 w-7 rounded bg-white/15 hover:bg-white/25 flex items-center justify-center"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // THEME 3: Bento Modern (Modular Rounded Bento Showcase)
  if (theme === "bento-modern") {
    return (
      <section className="w-full bg-slate-50 border-b border-slate-200 py-6 sm:py-10">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid grid-cols-1 lg:grid-cols-12 gap-4">
          <div className="lg:col-span-8 relative rounded-2xl overflow-hidden min-h-[380px] sm:min-h-[440px] bg-slate-900 flex flex-col justify-between p-6 sm:p-10">
            <img
              src={cur.image}
              srcSet={slideSrcSet(cur.image)}
              sizes="(max-width: 1024px) 100vw, 60vw"
              width={1600}
              height={900}
              fetchPriority="high"
              decoding="async"
              alt={title}
              className="absolute inset-0 h-full w-full object-cover"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/55 to-slate-950/25" />
            <div className="relative z-10 flex items-center justify-between">
              {eyebrow && (
                <span className="rounded-full bg-white/15 backdrop-blur-md px-3 py-1 text-[11px] font-semibold text-white">
                  {eyebrow}
                </span>
              )}
              {count > 1 && (
                <div className="flex items-center gap-1">
                  <button type="button" onClick={prevSlide} aria-label="Previous slide" className="h-8 w-8 rounded-full bg-black/40 text-white flex items-center justify-center"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" onClick={nextSlide} aria-label="Next slide" className="h-8 w-8 rounded-full bg-black/40 text-white flex items-center justify-center"><ChevronRight className="h-4 w-4" /></button>
                </div>
              )}
            </div>
            <div className="relative z-10 space-y-4 mt-8">
              <h1 className="text-2xl sm:text-4xl font-bold text-white leading-tight">{title}</h1>
              <p className="text-xs sm:text-sm text-slate-200 max-w-xl leading-relaxed">{desc}</p>
              <div className="flex flex-wrap gap-2.5">
                {ctaPrimary && (
                  <ActionLink disabled={editorMode} href={cur.primaryHref || "/register"} style={{ backgroundColor: accent }} className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white ${btnRad}`}>
                    {ctaPrimary} <ArrowRight className="h-3.5 w-3.5" />
                  </ActionLink>
                )}
                {ctaSecondary && (
                  <ActionLink disabled={editorMode} href={cur.secondaryHref || "#networks"} className={`inline-flex items-center gap-2 bg-white/15 backdrop-blur text-white px-5 py-2.5 text-xs font-semibold ${btnRad}`}>
                    {ctaSecondary}
                  </ActionLink>
                )}
              </div>
            </div>
          </div>

          <div className="lg:col-span-4 grid grid-cols-2 lg:grid-cols-1 gap-4">
            <div className="rounded-2xl border border-slate-200 bg-white p-5 flex flex-col justify-between">
              <div className="text-[11px] font-bold uppercase tracking-wider" style={{ color: primary }}>
                {ex.ixp_shortname || "OpenIX"}
              </div>
              <div className="my-3">
                <div className="text-3xl font-bold text-slate-900">{stats.members_count ? `${stats.members_count}+` : "Open"}</div>
                <div className="text-xs text-slate-500">Connected Autonomous Networks</div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {slides.slice(0, 6).map((s, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Go to slide ${idx + 1}`}
                    aria-current={idx === activeSlide ? "true" : undefined}
                    onClick={() => setActiveSlide(idx)}
                    style={{ backgroundColor: idx === activeSlide ? primary : undefined }}
                    className={`rounded-md px-2 py-1 text-[10px] font-semibold ${idx === activeSlide ? "text-white" : "bg-slate-100 text-slate-600"}`}
                  >
                    0{idx + 1}
                  </button>
                ))}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-[#0b1322] text-white p-5 flex flex-col justify-between">
              <div className="text-xs font-semibold text-emerald-400">1G – 400G Optical Ports</div>
              <p className="text-xs text-slate-300 leading-relaxed my-2">
                Carrier-neutral switching fabric aligned with MANRS and Euro-IX standards.
              </p>
              <ActionLink disabled={editorMode} href="/register" className="text-xs font-semibold text-white hover:underline inline-flex items-center gap-1">
                Request Port <ArrowRight className="h-3.5 w-3.5" />
              </ActionLink>
            </div>
          </div>
        </div>
      </section>
    );
  }

  // THEME 4: Minimal Carrier (Dark Executive Monochrome Carrier Aesthetic)
  if (theme === "minimal-carrier") {
    return (
      <section className="w-full bg-[#070d19] text-white border-b border-slate-800">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-14 sm:py-20 space-y-8">
          <div className="max-w-3xl space-y-5">
            {eyebrow && (
              <div className="text-xs font-mono uppercase tracking-[0.18em]" style={{ color: accent }}>
                {eyebrow}
              </div>
            )}
            <h1 className="text-3xl sm:text-5xl font-bold tracking-tight leading-[1.1] text-white">
              {title}
            </h1>
            <p className="text-sm sm:text-lg text-slate-300 leading-relaxed max-w-2xl">{desc}</p>
            <div className="flex flex-col sm:flex-row gap-3 pt-2">
              {ctaPrimary && (
                <ActionLink disabled={editorMode} href={cur.primaryHref || "/register"} style={{ backgroundColor: ctaBg }} className={`inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-semibold text-white ${btnRad}`}>
                  {ctaPrimary} <ArrowRight className="h-4 w-4" />
                </ActionLink>
              )}
              {ctaSecondary && (
                <ActionLink disabled={editorMode} href={cur.secondaryHref || "#networks"} className={`inline-flex items-center justify-center gap-2 border border-slate-700 hover:border-slate-500 px-6 py-3 text-sm font-semibold text-slate-200 ${btnRad}`}>
                  {ctaSecondary}
                </ActionLink>
              )}
            </div>
          </div>
          <div className="relative rounded-lg overflow-hidden border border-slate-800 h-[240px] sm:h-[340px]">
            <img
              src={cur.image}
              srcSet={slideSrcSet(cur.image)}
              sizes="(max-width: 1024px) 100vw, 60vw"
              width={1600}
              height={900}
              fetchPriority="high"
              decoding="async"
              alt={title}
              className="h-full w-full object-cover opacity-85"
            />
            <div className="absolute inset-0 bg-gradient-to-t from-[#070d19]/80 via-transparent to-transparent" />
            {count > 1 && (
              <div className="absolute bottom-3 inset-x-4 flex items-center justify-between">
                <div className="flex gap-1">
                  {slides.map((_, idx) => (
                    <button key={idx} type="button" aria-label={`Go to slide ${idx + 1}`} aria-current={idx === activeSlide ? "true" : undefined} onClick={() => setActiveSlide(idx)} className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-full">
                      <span style={{ backgroundColor: idx === activeSlide ? accent : undefined }} className={`h-1.5 rounded-full transition-all block ${idx === activeSlide ? "w-7" : "w-2 bg-white/35"}`} />
                    </button>
                  ))}
                </div>
                <div className="flex gap-1.5">
                  <button type="button" onClick={prevSlide} aria-label="Previous slide" className="h-8 w-8 rounded border border-white/20 bg-black/40 text-white flex items-center justify-center"><ChevronLeft className="h-4 w-4" /></button>
                  <button type="button" onClick={nextSlide} aria-label="Next slide" className="h-8 w-8 rounded border border-white/20 bg-black/40 text-white flex items-center justify-center"><ChevronRight className="h-4 w-4" /></button>
                </div>
              </div>
            )}
          </div>
        </div>
      </section>
    );
  }

  // THEME 1 (Default): Editorial Full-Bleed 6-Slide Hero Slider
  return (
    <section
      className="relative w-full min-h-[500px] sm:min-h-0 sm:h-[580px] lg:h-[620px] bg-[#08101d] overflow-hidden select-none flex flex-col"
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
    >
      {slides.map((s, idx) => {
        const active = idx === activeSlide;
        const shouldLoad = loadedSlides.has(idx) || active;
        return (
          <div
            key={`${s.image}-${idx}`}
            aria-hidden={!active}
            className={`absolute inset-0 transition-opacity duration-1000 ease-in-out ${
              active ? "opacity-100 z-10" : "opacity-0 z-0 pointer-events-none"
            }`}
          >
            {shouldLoad && (
              <img
                src={s.image}
                srcSet={slideSrcSet(s.image)}
                sizes="100vw"
                width={1600}
                height={900}
                alt={pickLang(s, "title", lang)}
                loading={idx === 0 ? "eager" : "lazy"}
                fetchPriority={idx === 0 ? "high" : "auto"}
                decoding="async"
                className="h-full w-full object-cover object-center"
              />
            )}
            <div className="absolute inset-0 bg-[#070e1b]/60 sm:hidden" />
            <div className="hidden sm:block absolute inset-0 bg-gradient-to-r from-[#070e1b]/88 via-[#070e1b]/52 to-[#070e1b]/10" />
            <div className="absolute inset-0 bg-gradient-to-t from-[#070e1b]/85 via-transparent to-[#070e1b]/20" />
          </div>
        );
      })}

      <div className="relative z-20 flex-1 w-full max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 flex flex-col justify-between py-8 sm:py-14">
        <div className="my-auto max-w-2xl space-y-4 sm:space-y-5">
          {eyebrow && (
            <div className="inline-flex items-center gap-2 text-[10px] sm:text-xs font-semibold uppercase tracking-[0.12em] sm:tracking-[0.14em]" style={{ color: accent }}>
              <span className="h-[2px] w-5 sm:w-7 inline-block shrink-0" style={{ backgroundColor: accent }} />
              <span>{eyebrow}</span>
            </div>
          )}
          <h1 className="text-[26px] leading-[1.16] sm:text-4xl lg:text-[46px] font-bold tracking-tight text-white sm:leading-[1.12]">
            {title}
          </h1>
          <p className="text-[13px] sm:text-base text-slate-200/95 leading-relaxed max-w-xl">{desc}</p>

          <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 sm:gap-3 pt-2">
            {ctaPrimary && (
              <ActionLink
                disabled={editorMode}
                href={cur.primaryHref || "/register"}
                style={{ backgroundColor: ctaBg }}
                className={`inline-flex items-center justify-center gap-2 hover:opacity-95 px-5 py-3 text-xs sm:text-sm font-semibold text-white shadow-lg transition-opacity ${btnRad}`}
              >
                {ctaPrimary} <ArrowRight className="h-4 w-4" />
              </ActionLink>
            )}
            {ctaSecondary && (
              <ActionLink
                disabled={editorMode}
                href={cur.secondaryHref || "#networks"}
                className={`inline-flex items-center justify-center gap-2 border border-white/25 bg-white/10 hover:bg-white/20 backdrop-blur-sm px-5 py-3 text-xs sm:text-sm font-semibold text-white transition-colors ${btnRad}`}
              >
                {ctaSecondary}
              </ActionLink>
            )}
          </div>
        </div>

        {count > 1 && (
          <div className="flex items-center justify-between gap-3 pt-5 mt-4 border-t border-white/15">
            <div className="flex sm:hidden items-center justify-between w-full gap-2">
              <div className="flex items-center gap-0.5">
                {slides.map((_, idx) => (
                  <button
                    key={idx}
                    type="button"
                    aria-label={`Go to slide ${idx + 1}`}
                    aria-current={idx === activeSlide ? "true" : undefined}
                    onClick={() => setActiveSlide(idx)}
                    className="min-w-[28px] min-h-[28px] inline-flex items-center justify-center rounded-full"
                  >
                    <span
                      style={{ backgroundColor: idx === activeSlide ? accent : undefined }}
                      className={`h-2 rounded-full transition-all block ${idx === activeSlide ? "w-6" : "w-2 bg-white/40"}`}
                    />
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1.5">
                <span className="text-[11px] font-mono text-slate-300 mr-1">0{activeSlide + 1}/0{count}</span>
                <button type="button" onClick={prevSlide} aria-label="Previous slide" className="h-8 w-8 rounded-md border border-white/25 bg-slate-950/50 text-white flex items-center justify-center"><ChevronLeft className="h-4 w-4" /></button>
                <button type="button" onClick={nextSlide} aria-label="Next slide" className="h-8 w-8 rounded-md border border-white/25 bg-slate-950/50 text-white flex items-center justify-center"><ChevronRight className="h-4 w-4" /></button>
              </div>
            </div>

            <div className="hidden sm:grid gap-3 flex-1" style={{ gridTemplateColumns: `repeat(${Math.min(count, 6)}, minmax(0, 1fr))` }}>
              {slides.slice(0, 6).map((s, idx) => {
                const active = idx === activeSlide;
                return (
                  <button key={idx} type="button" aria-current={active ? "true" : undefined} onClick={() => setActiveSlide(idx)} className={`text-left transition-all ${active ? "opacity-100" : "opacity-60 hover:opacity-90"}`}>
                    <div className="h-[2px] w-full bg-white/25 rounded-full overflow-hidden mb-2">
                      <div style={{ backgroundColor: accent }} className={`h-full transition-all ${active ? "w-full duration-[6500ms] ease-linear" : "w-0 duration-200"}`} />
                    </div>
                    <div className="flex items-center gap-1.5 text-[11px] font-semibold text-white truncate">
                      <span className="font-mono text-[10px]" style={{ color: accent }}>0{idx + 1}</span>
                      <span className="truncate">{pickLang(s, "tab", lang) || `Slide ${idx + 1}`}</span>
                    </div>
                  </button>
                );
              })}
            </div>

            <div className="hidden md:flex items-center gap-1.5 shrink-0">
              <button type="button" onClick={prevSlide} aria-label="Previous slide" className="h-9 w-9 rounded-md border border-white/20 bg-slate-950/40 hover:bg-white/15 text-white flex items-center justify-center"><ChevronLeft className="h-4 w-4" /></button>
              <button type="button" onClick={nextSlide} aria-label="Next slide" className="h-9 w-9 rounded-md border border-white/20 bg-slate-950/40 hover:bg-white/15 text-white flex items-center justify-center"><ChevronRight className="h-4 w-4" /></button>
            </div>
          </div>
        )}
      </div>
    </section>
  );
}

/* -------------------------------------------------------------------------
   CONFIGURABLE LIVE AGGREGATE / INTERFACE NETWORK TRAFFIC WIDGET
   ------------------------------------------------------------------------- */
function formatMetricRate(val, metric = "bits") {
  const n = Number(val || 0);
  if (metric === "packets") {
    if (!Number.isFinite(n) || n <= 0) return "0 pps";
    if (n >= 1e9) return `${(n / 1e9).toFixed(2)} Gpps`;
    if (n >= 1e6) return `${(n / 1e6).toFixed(2)} Mpps`;
    if (n >= 1e3) return `${(n / 1e3).toFixed(1)} Kpps`;
    return `${Math.round(n)} pps`;
  }
  return formatBitsPerSec(n);
}

function LiveTrafficWidgetBlock({ p, design, lang, overview, me, editorMode, cardRad, btnRad }) {
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const primary = design?.primary_color === "#059669" ? "#047857" : (design?.primary_color || "#047857");
  const scope = p.metric_scope || "all";
  const metric = p.metric_type === "packets" ? "packets" : "bits";
  const defaultRange = ["24h", "7d", "30d", "1y"].includes(p.default_range) ? p.default_range : "24h";
  const selectedInterfaces = Array.isArray(p.selected_interfaces) ? p.selected_interfaces : [];
  const switchId = p.switch_id ? String(p.switch_id) : "";
  const memberId = p.member_id ? String(p.member_id) : "";

  const [range, setRange] = useState(defaultRange);
  const [liveData, setLiveData] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    setRange(defaultRange);
  }, [defaultRange]);

  const ifaceParam = selectedInterfaces.join(",");
  const canUseBootstrap = scope === "all" && metric === "bits" && range === "24h" && Boolean(overview?.traffic?.series);

  useEffect(() => {
    if (canUseBootstrap) {
      setLiveData(overview.traffic);
      return;
    }
    let cancelled = false;
    setLoading(true);
    const qs = new URLSearchParams({ scope, range, metric });
    if (scope === "switch" && switchId) qs.set("switch_id", switchId);
    if (scope === "member" && memberId) qs.set("member_id", memberId);
    if (scope === "interfaces" && ifaceParam) qs.set("interfaces", ifaceParam);
    fetch(`/api/v1/public/traffic-widget?${qs.toString()}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!cancelled && d) setLiveData(d);
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [scope, range, metric, switchId, memberId, ifaceParam, canUseBootstrap, overview]);

  const data = liveData || overview?.traffic || null;
  const stats = overview?.stats || {};
  const membersCount = data?.members_count ?? stats.members_count ?? 0;
  const curIn = metric === "packets" ? data?.current_in_val : data?.current_in_bps;
  const curOut = metric === "packets" ? data?.current_out_val : data?.current_out_bps;
  const peakIn = metric === "packets" ? data?.peak_in_val : data?.peak_in_bps;
  const peakOut = metric === "packets" ? data?.peak_out_val : data?.peak_out_bps;

  const scopePill =
    scope === "interfaces"
      ? `${isTr ? "Seçili Arayüzler" : "Selected Interfaces"} (${selectedInterfaces.length})`
      : scope === "switch"
      ? data?.scope_label || (isTr ? "Seçili Switch" : "Selected Switch")
      : scope === "member"
      ? data?.scope_label || (isTr ? "Seçili Üye" : "Selected Member")
      : scope === "members"
      ? isTr
        ? "Üye Peering Portları"
        : "Member Peering Ports"
      : `${isTr ? "Tüm Ağ Arayüzleri" : "All Network Interfaces"}${data?.active_interfaces ? ` (${data.active_interfaces})` : ""}`;

  const ranges = [
    { id: "24h", label: "24h" },
    { id: "7d", label: "7d" },
    { id: "30d", label: "30d" },
    { id: "1y", label: "1y" },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1 max-w-2xl">
          {pickLang(p, "eyebrow", lang) && (
            <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
              {pickLang(p, "eyebrow", lang)}
            </div>
          )}
          <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
            {pickLang(p, "title", lang) || (isTr ? "Genel Ağ Trafiği" : "Aggregate Network Traffic")}
          </h2>
          {pickLang(p, "subtitle", lang) && (
            <p className="text-xs sm:text-sm text-slate-600">{pickLang(p, "subtitle", lang)}</p>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-mono font-semibold text-slate-700">
            <Activity className="h-3.5 w-3.5" style={{ color: primary }} />
            <span>{scopePill}</span>
          </span>
          {p.showRangePicker !== false && (
            <div className="inline-flex items-center rounded-md border border-slate-200 bg-white p-0.5 text-[11px] font-mono font-semibold">
              {ranges.map((r) => {
                const active = range === r.id;
                return (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() => setRange(r.id)}
                    style={active ? { backgroundColor: primary } : undefined}
                    className={`px-2.5 py-1 rounded transition-colors ${
                      active ? "text-white" : "text-slate-600 hover:bg-slate-100"
                    }`}
                  >
                    {r.label}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {p.showStats !== false && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          <div className={`${cardRad} border border-slate-200 bg-white p-4 shadow-sm`}>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isTr ? "Anlık Giriş (Inbound)" : "Current Inbound"}
            </div>
            <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-emerald-700" data-no-translate="1">
              {formatMetricRate(curIn, metric)}
            </div>
          </div>
          <div className={`${cardRad} border border-slate-200 bg-white p-4 shadow-sm`}>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isTr ? "Anlık Çıkış (Outbound)" : "Current Outbound"}
            </div>
            <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-sky-700" data-no-translate="1">
              {formatMetricRate(curOut, metric)}
            </div>
          </div>
          <div className={`${cardRad} border border-slate-200 bg-white p-4 shadow-sm`}>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isTr ? `Tepe Giriş (${range})` : `Peak Inbound (${range})`}
            </div>
            <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-slate-900" data-no-translate="1">
              {formatMetricRate(peakIn, metric)}
            </div>
          </div>
          <div className={`${cardRad} border border-slate-200 bg-white p-4 shadow-sm`}>
            <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
              {isTr ? `Tepe Çıkış (${range})` : `Peak Outbound (${range})`}
            </div>
            <div className="mt-1 text-lg sm:text-xl font-mono font-bold text-slate-900" data-no-translate="1">
              {formatMetricRate(peakOut, metric)}
            </div>
          </div>
        </div>
      )}

      <div className={`${cardRad} border border-slate-200 bg-white p-4 sm:p-5 shadow-sm`}>
        <Suspense
          fallback={
            <div className="h-[290px] flex items-center justify-center text-xs text-slate-400">
              Loading live telemetry...
            </div>
          }
        >
          <div className={loading ? "opacity-60 transition-opacity" : ""}>
            <TrafficChart
              data={data}
              unit={metric === "packets" ? "pps" : "bps"}
              height={290}
              showStats={false}
            />
          </div>
        </Suspense>
      </div>

      {p.showDirectoryCta !== false && (
        <div className={`${cardRad} border border-slate-200 bg-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs shadow-sm`}>
          <div className="flex flex-wrap items-center gap-4 text-slate-600">
            <span className="inline-flex items-center gap-1.5 font-semibold text-slate-900">
              <Network className="h-4 w-4" style={{ color: primary }} />
              {isTr ? "Bağlı Ağlar:" : "Connected Networks:"}{" "}
              <strong className="font-mono">{membersCount}</strong>
            </span>
            {stats.total_capacity_gbps > 0 && (
              <span className="hidden sm:inline text-slate-500 font-mono">
                {stats.total_capacity_gbps} Gbps {isTr ? "tahsisli kapasite" : "allocated capacity"}
              </span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <ActionLink
              disabled={editorMode}
              href="/statistics/ixp"
              className={`inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 px-3.5 py-2 text-xs font-semibold text-slate-800 ${btnRad}`}
            >
              {isTr ? "Detaylı İstatistikler" : "Full Statistics"}
            </ActionLink>
            <ActionLink
              disabled={editorMode}
              href={me ? "/members" : "/login"}
              style={{ backgroundColor: primary }}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white hover:opacity-95 ${btnRad}`}
            >
              {me
                ? isTr
                  ? `Bağlı Ağları Gör (${membersCount})`
                  : `View Connected Networks (${membersCount})`
                : isTr
                ? "Üye Dizini İçin Giriş Yap"
                : "Sign In for Member Directory"}
              <ArrowUpRight className="h-3.5 w-3.5" />
            </ActionLink>
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------
   INDIVIDUAL WIDGET RENDERER (14 Block Types)
   ------------------------------------------------------------------------- */
function SingleBlock({ block, design, lang, overview, me, editorMode }) {
  const [searchQuery, setSearchQuery] = useState("");
  const [openFaq, setOpenFaq] = useState(0);
  const p = block?.props || {};
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const primary = design?.primary_color === "#059669" ? "#047857" : (design?.primary_color || "#047857");
  const accent = design?.accent_color || "#10b981";
  const ctaBg = primary;
  const theme = design?.homepage_theme || design?.homepage_model || "editorial-slider";
  const btnRad = radiusClass(design?.button_radius);
  const cardRad = cardRadiusClass(theme);
  const ex = overview?.exchange || {};
  const stats = overview?.stats || {};
  const facilities = overview?.facilities || [];
  const membersPreview = overview?.members_preview || [];

  const filteredMembers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return membersPreview;
    return membersPreview.filter(
      (m) =>
        String(m.asn || "").includes(q) ||
        (m.name || "").toLowerCase().includes(q) ||
        (m.shortname || "").toLowerCase().includes(q)
    );
  }, [membersPreview, searchQuery]);

  switch (block.type) {
    case "hero_slider":
      return <HeroSliderBlock props={p} design={design} lang={lang} overview={overview} editorMode={editorMode} />;

    case "hero_banner": {
      const bgImg = p.image || "";
      return (
        <div className={`relative overflow-hidden ${cardRad} bg-[#0b1322] text-white p-7 sm:p-12`}>
          {bgImg && <img src={bgImg} alt="" loading="lazy" decoding="async" className="absolute inset-0 h-full w-full object-cover opacity-40" />}
          <div className="relative z-10 max-w-2xl space-y-4">
            {pickLang(p, "eyebrow", lang) && (
              <div className="text-[11px] font-bold uppercase tracking-widest" style={{ color: accent }}>
                {pickLang(p, "eyebrow", lang)}
              </div>
            )}
            <h2 className="text-2xl sm:text-4xl font-bold tracking-tight leading-tight">{pickLang(p, "title", lang)}</h2>
            <p className="text-sm text-slate-200 leading-relaxed">{pickLang(p, "desc", lang)}</p>
            <div className="flex flex-wrap gap-2.5 pt-2">
              {pickLang(p, "ctaPrimary", lang) && (
                <ActionLink disabled={editorMode} href={p.primaryHref || "/register"} style={{ backgroundColor: accent }} className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white ${btnRad}`}>
                  {pickLang(p, "ctaPrimary", lang)} <ArrowRight className="h-3.5 w-3.5" />
                </ActionLink>
              )}
              {pickLang(p, "ctaSecondary", lang) && (
                <ActionLink disabled={editorMode} href={p.secondaryHref || "/login"} className={`inline-flex items-center gap-2 border border-white/25 bg-white/10 px-5 py-2.5 text-xs font-semibold text-white ${btnRad}`}>
                  {pickLang(p, "ctaSecondary", lang)}
                </ActionLink>
              )}
            </div>
          </div>
        </div>
      );
    }

    case "stats_bar":
      return (
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-6 flex-1">
            <div>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                {stats.members_count ? `${stats.members_count}+` : "20+"}
              </div>
              <div className="text-xs text-slate-500 mt-0.5">{isTr ? "Bağlı Otonom Ağ (ASN)" : "Connected Networks"}</div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{facilities.length || 1}</div>
              <div className="text-xs text-slate-500 mt-0.5">{isTr ? "Bölgesel PoP Merkezi" : "Regional PoP Hubs"}</div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{p.portSpeedLabel || "1G – 400G"}</div>
              <div className="text-xs text-slate-500 mt-0.5">{isTr ? "Optik Port Seçenekleri" : "Optical Port Speeds"}</div>
            </div>
            <div>
              <div className="text-2xl sm:text-3xl font-bold tracking-tight" style={{ color: primary }}>{p.nocLabel || (isTr ? "7/24" : "24/7")}</div>
              <div className="text-xs text-slate-500 mt-0.5">{isTr ? "Uzman NOC Operasyonu" : "Dedicated NOC Desk"}</div>
            </div>
          </div>
          {p.showBadges !== false && (ex.is_manrs_member || ex.is_euroix_member) && (
            <div className="lg:pl-6 lg:border-l border-slate-200 shrink-0">
              <ExchangeBadges settings={ex} />
            </div>
          )}
        </div>
      );

    case "rich_text": {
      const alignCls = p.align === "center" ? "text-center mx-auto" : p.align === "right" ? "text-right ml-auto" : "text-left";
      return (
        <div className={`max-w-3xl space-y-3 ${alignCls}`}>
          {pickLang(p, "eyebrow", lang) && (
            <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
              {pickLang(p, "eyebrow", lang)}
            </div>
          )}
          {pickLang(p, "title", lang) && (
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
              {pickLang(p, "title", lang)}
            </h2>
          )}
          {pickLang(p, "body", lang) && (
            <p className="text-sm text-slate-600 leading-relaxed whitespace-pre-line">
              {pickLang(p, "body", lang)}
            </p>
          )}
        </div>
      );
    }

    case "feature_grid": {
      const items = Array.isArray(p.items) ? p.items : [];
      const colCls = p.cols === 2 ? "md:grid-cols-2" : p.cols === 4 ? "sm:grid-cols-2 lg:grid-cols-4" : "md:grid-cols-2 lg:grid-cols-3";
      return (
        <div className="space-y-8">
          {(pickLang(p, "title", lang) || pickLang(p, "eyebrow", lang)) && (
            <div className="max-w-2xl space-y-2">
              {pickLang(p, "eyebrow", lang) && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
                  {pickLang(p, "eyebrow", lang)}
                </div>
              )}
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{pickLang(p, "title", lang)}</h2>
              {pickLang(p, "subtitle", lang) && <p className="text-sm text-slate-600 leading-relaxed">{pickLang(p, "subtitle", lang)}</p>}
            </div>
          )}
          <div className={`grid grid-cols-1 ${colCls} gap-5`}>
            {items.map((item, idx) => {
              const Icon = ICON_MAP[item.icon] || Zap;
              return (
                <div key={idx} className={`${cardRad} border border-slate-200 bg-slate-50/50 p-6 space-y-3`}>
                  <div className="h-10 w-10 rounded-lg border border-slate-200 bg-white flex items-center justify-center" style={{ color: primary }}>
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold text-slate-900">{pickLang(item, "title", lang)}</h3>
                  <p className="text-xs sm:text-[13px] text-slate-600 leading-relaxed">{pickLang(item, "desc", lang)}</p>
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case "service_cards": {
      const items = Array.isArray(p.items) ? p.items : [];
      return (
        <div className="space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-2">
              {pickLang(p, "eyebrow", lang) && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
                  {pickLang(p, "eyebrow", lang)}
                </div>
              )}
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{pickLang(p, "title", lang)}</h2>
            </div>
            {pickLang(p, "ctaLabel", lang) && (
              <ActionLink disabled={editorMode} href={p.ctaHref || "/register"} style={{ backgroundColor: primary }} className={`inline-flex items-center gap-1.5 px-4 py-2.5 text-xs font-semibold text-white ${btnRad}`}>
                {pickLang(p, "ctaLabel", lang)} <ArrowRight className="h-3.5 w-3.5" />
              </ActionLink>
            )}
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            {items.map((svc, idx) => {
              const Icon = ICON_MAP[svc.icon] || Network;
              const pts = pickLangList(svc, "points", lang);
              return (
                <div key={idx} className={`${cardRad} border border-slate-200 bg-white p-6 flex flex-col justify-between gap-5 shadow-sm`}>
                  <div className="space-y-3">
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[10px] font-bold uppercase tracking-[0.12em] bg-slate-100 border border-slate-200 rounded px-2 py-0.5" style={{ color: primary }}>
                        {pickLang(svc, "tag", lang)}
                      </span>
                      <Icon className="h-5 w-5 text-slate-400" />
                    </div>
                    <h3 className="text-lg font-bold text-slate-900">{pickLang(svc, "title", lang)}</h3>
                    <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">{pickLang(svc, "desc", lang)}</p>
                  </div>
                  {pts.length > 0 && (
                    <ul className="space-y-2 pt-4 border-t border-slate-100 text-xs text-slate-700">
                      {pts.map((pt, i) => (
                        <li key={i} className="flex items-center gap-2">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: accent }} />
                          <span>{pt}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    case "steps_roadmap": {
      const steps = Array.isArray(p.steps) ? p.steps : [];
      return (
        <div className="space-y-8">
          <div className="max-w-2xl space-y-2">
            {pickLang(p, "eyebrow", lang) && (
              <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
                {pickLang(p, "eyebrow", lang)}
              </div>
            )}
            <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{pickLang(p, "title", lang)}</h2>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {steps.map((st, idx) => (
              <div key={idx} className={`${cardRad} border border-slate-200 bg-slate-50/50 p-6 space-y-3`}>
                <div className="text-2xl font-bold font-mono" style={{ color: primary }}>{st.num || `0${idx + 1}`}</div>
                <h3 className="text-sm font-bold text-slate-900">{pickLang(st, "title", lang)}</h3>
                <p className="text-xs text-slate-600 leading-relaxed">{pickLang(st, "desc", lang)}</p>
              </div>
            ))}
          </div>
        </div>
      );
    }

    case "live_networks":
      return (
        <div className="space-y-6">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              {pickLang(p, "eyebrow", lang) && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
                  {pickLang(p, "eyebrow", lang)}
                </div>
              )}
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">
                {pickLang(p, "title", lang) || (isTr ? "Bağlı Ağlar" : "Connected Networks")} ({stats.members_count ?? membersPreview.length})
              </h2>
              {pickLang(p, "subtitle", lang) && <p className="text-xs sm:text-sm text-slate-600">{pickLang(p, "subtitle", lang)}</p>}
            </div>

            <div className="flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2.5 w-full sm:w-auto">
              <div className="relative w-full sm:w-52">
                <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  aria-label={isTr ? "ASN veya kurum ara" : "Search ASN or network"}
                  placeholder={isTr ? "ASN veya kurum ara..." : "Search ASN or network..."}
                  className="h-9 w-full rounded-md border border-slate-200 bg-white pl-8 pr-3 text-xs text-slate-800"
                />
              </div>
              <ActionLink
                disabled={editorMode}
                href={me ? "/members" : "/login"}
                className={`inline-flex items-center justify-center gap-1.5 bg-slate-900 hover:bg-slate-800 px-4 py-2 text-xs font-semibold text-white ${btnRad}`}
              >
                {me ? (isTr ? "Tüm Üyeler" : "Full Directory") : (isTr ? "Peering Matrisi İçin Giriş Yap" : "Sign In for Peering Matrix")}
                <ArrowUpRight className="h-3.5 w-3.5" />
              </ActionLink>
            </div>
          </div>

          {/* Mobile cards */}
          <div className="md:hidden space-y-2.5">
            {filteredMembers.length === 0 ? (
              <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-xs text-slate-500">
                {isTr ? "Henüz bağlı ağ kaydı bulunmuyor." : "No connected networks provisioned yet."}
              </div>
            ) : (
              filteredMembers.map((m) => (
                <div key={m.asn} className="rounded-xl border border-slate-200 bg-white p-3.5 space-y-2 shadow-sm text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <AsnIconStrip country={m.country} vendor={m.router_vendor} model={m.router_model} rsClient={m.rs_client} size="xs" />
                        <span className="font-mono font-bold" style={{ color: primary }} data-no-translate="1">AS{m.asn}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-bold text-slate-900 truncate" data-no-translate="1">{m.shortname || m.name}</span>
                        <MemberBadges isManrs={m.is_manrs_member} />
                      </div>
                    </div>
                    <span className="font-mono text-[11px] font-semibold rounded border border-slate-200 bg-slate-50 px-2 py-0.5 text-slate-700 shrink-0" data-no-translate="1">
                      {formatPortSpeed(m.port_speed_mbps)}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 text-[11px]">
                    <span className="text-slate-500">{m.peering_policy}</span>
                    <div className="flex items-center gap-1.5">
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold ${m.rs_client ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                        RS: {m.rs_client ? (isTr ? "AKTİF" : "ACTIVE") : (isTr ? "İKİLİ" : "BILATERAL")}
                      </span>
                      <span className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-mono font-semibold uppercase ${m.rpki_status === "valid" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : m.rpki_status === "invalid" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
                        {m.rpki_status || "not-found"}
                      </span>
                    </div>
                  </div>
                </div>
              ))
            )}
          </div>

          {/* Desktop table */}
          <div className={`hidden md:block ${cardRad} border border-slate-200 bg-white overflow-x-auto shadow-sm`}>
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-[11px] uppercase tracking-wider text-slate-500">
                  <th className="px-4 py-3 font-semibold">ASN</th>
                  <th className="px-4 py-3 font-semibold">{isTr ? "Ağ / Kuruluş" : "Network / Organization"}</th>
                  <th className="px-4 py-3 font-semibold">{isTr ? "Politika" : "Policy"}</th>
                  <th className="px-4 py-3 font-semibold">{isTr ? "Port Hızı" : "Port Speed"}</th>
                  <th className="px-4 py-3 font-semibold">Route Server</th>
                  <th className="px-4 py-3 font-semibold">RPKI</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMembers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="px-4 py-10 text-center text-slate-500">
                      {isTr ? "Henüz bağlı ağ kaydı bulunmuyor." : "Connected networks appear automatically once ASNs are provisioned."}
                    </td>
                  </tr>
                ) : (
                  filteredMembers.map((m) => (
                    <tr key={m.asn} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 whitespace-nowrap" data-no-translate="1">
                        <div className="inline-flex items-center gap-2">
                          <AsnIconStrip country={m.country} vendor={m.router_vendor} model={m.router_model} rsClient={m.rs_client} size="sm" />
                          <span className="font-mono font-bold text-slate-900">AS{m.asn}</span>
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-slate-900" data-no-translate="1">{m.shortname || m.name}</span>
                          <MemberBadges isManrs={m.is_manrs_member} />
                        </div>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{m.peering_policy}</td>
                      <td className="px-4 py-3 font-mono text-slate-700" data-no-translate="1">{formatPortSpeed(m.port_speed_mbps)}</td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-mono font-semibold ${m.rs_client ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : "bg-slate-100 text-slate-600"}`}>
                          {m.rs_client ? (isTr ? "AKTİF" : "ACTIVE") : (isTr ? "İKİLİ" : "BILATERAL")}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        <span className={`inline-block rounded px-2 py-0.5 text-[10px] font-mono font-semibold uppercase ${m.rpki_status === "valid" ? "bg-emerald-50 text-emerald-800 border border-emerald-200" : m.rpki_status === "invalid" ? "bg-red-50 text-red-700 border border-red-200" : "bg-amber-50 text-amber-800 border border-amber-200"}`}>
                          {m.rpki_status || "not-found"}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      );

    case "live_pops":
      return (
        <div className="space-y-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="space-y-1">
              {pickLang(p, "eyebrow", lang) && (
                <div className="text-[11px] font-bold uppercase tracking-[0.14em]" style={{ color: primary }}>
                  {pickLang(p, "eyebrow", lang)}
                </div>
              )}
              <h2 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight">{pickLang(p, "title", lang)}</h2>
              {pickLang(p, "subtitle", lang) && <p className="text-xs sm:text-sm text-slate-600">{pickLang(p, "subtitle", lang)}</p>}
            </div>
            <ActionLink disabled={editorMode} href="/register" className={`inline-flex items-center gap-1.5 border border-slate-300 bg-white hover:bg-slate-50 px-4 py-2 text-xs font-semibold text-slate-800 ${btnRad}`}>
              {isTr ? "Çapraz Bağlantı Talep Et" : "Request Cross-Connect"} <ArrowRight className="h-3.5 w-3.5" />
            </ActionLink>
          </div>

          {facilities.length === 0 ? (
            <div className={`${cardRad} border border-slate-200 bg-slate-50 p-6 flex items-center gap-4`}>
              <div className="h-10 w-10 rounded-lg border border-slate-200 bg-white flex items-center justify-center" style={{ color: primary }}>
                <MapPin className="h-5 w-5" />
              </div>
              <div>
                <div className="text-sm font-bold text-slate-900">{ex.ixp_shortname || "OpenIX"} — {[ex.city, ex.country].filter(Boolean).join(", ") || "Primary PoP"}</div>
                <div className="text-xs text-slate-500">1G – 400G SMF-LC Optical Cross-Connects</div>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
              {facilities.map((fac) => (
                <div key={fac.id} className={`${cardRad} border border-slate-200 bg-slate-50/60 p-6 space-y-3`}>
                  <div className="flex items-center justify-between gap-2">
                    <div className="h-9 w-9 rounded-lg border border-slate-200 bg-white flex items-center justify-center" style={{ color: primary }}>
                      <MapPin className="h-4 w-4" />
                    </div>
                    {fac.shortname ? (
                      <span className="font-mono text-[10px] font-semibold rounded border border-slate-200 bg-white px-2.5 py-0.5 text-slate-700">{fac.shortname}</span>
                    ) : null}
                  </div>
                  <div>
                    <h3 className="text-base font-bold text-slate-900">{fac.name}</h3>
                    <p className="text-xs text-slate-600 mt-0.5">{[fac.city, fac.country].filter(Boolean).join(", ")}</p>
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 pt-3 border-t border-slate-200/80 flex items-center justify-between">
                    <span>1G – 400G SMF-LC</span>
                    <span>{isTr ? "Aktif Düğüm" : "Active Hub"}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      );

    case "live_traffic_widget":
      return (
        <LiveTrafficWidgetBlock
          p={p}
          design={design}
          lang={lang}
          overview={overview}
          me={me}
          editorMode={editorMode}
          cardRad={cardRad}
          btnRad={btnRad}
        />
      );

    case "cta_banner": {
      const email = ex.noc_email || "noc@yourmail.com";
      return (
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between gap-6">
          <div className="space-y-2 max-w-xl">
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight text-white">{pickLang(p, "title", lang)}</h2>
            <p className="text-sm text-slate-300 leading-relaxed">{pickLang(p, "subtitle", lang)}</p>
          </div>
          <div className="flex flex-wrap items-center gap-3 shrink-0">
            {pickLang(p, "primaryLabel", lang) && (
              <ActionLink disabled={editorMode} href={p.primaryHref || (me ? "/portal" : "/register")} style={{ backgroundColor: primary === "#059669" ? "#047857" : primary }} className={`inline-flex items-center gap-2 px-5 py-3 text-xs sm:text-sm font-semibold text-white ${btnRad}`}>
                {pickLang(p, "primaryLabel", lang)} <ArrowRight className="h-4 w-4" />
              </ActionLink>
            )}
            {p.showEmail !== false && email && (
              <a href={`mailto:${email}`} className={`inline-flex items-center gap-2 border border-slate-600 bg-slate-900/60 hover:bg-slate-800 px-5 py-3 text-xs sm:text-sm font-mono font-semibold text-slate-100 ${btnRad}`}>
                <Mail className="h-4 w-4" style={{ color: accent }} /> {email}
              </a>
            )}
          </div>
        </div>
      );
    }

    case "image_card": {
      const cardImg = p.image || "/slides/slide-2.webp?v=2";
      return (
        <figure className={`${cardRad} overflow-hidden border border-slate-200 bg-white shadow-sm`}>
          <img
            src={cardImg}
            srcSet={slideSrcSet(cardImg)}
            sizes="(max-width: 768px) 100vw, 50vw"
            loading="lazy"
            decoding="async"
            alt={pickLang(p, "caption", lang)}
            className="w-full h-56 sm:h-72 object-cover"
          />
          {pickLang(p, "caption", lang) && (
            <figcaption className="px-4 py-3 text-xs text-slate-600 flex items-center justify-between gap-2">
              <span>{pickLang(p, "caption", lang)}</span>
              {p.href && (
                <ActionLink disabled={editorMode} href={p.href} className="font-semibold hover:underline" style={{ color: primary }}>
                  {isTr ? "İncele →" : "View →"}
                </ActionLink>
              )}
            </figcaption>
          )}
        </figure>
      );
    }

    case "button_group": {
      const buttons = Array.isArray(p.buttons) ? p.buttons : [];
      const alignCls = p.align === "center" ? "justify-center" : p.align === "right" ? "justify-end" : "justify-start";
      return (
        <div className={`flex flex-wrap items-center gap-3 ${alignCls}`}>
          {buttons.map((b, idx) => (
            <ActionLink
              key={idx}
              disabled={editorMode}
              href={b.href || "/register"}
              style={b.variant === "primary" ? { backgroundColor: primary } : undefined}
              className={`inline-flex items-center gap-2 px-5 py-2.5 text-xs sm:text-sm font-semibold transition-colors ${btnRad} ${
                b.variant === "primary"
                  ? "text-white hover:opacity-95"
                  : "border border-slate-300 bg-white text-slate-800 hover:bg-slate-50"
              }`}
            >
              {pickLang(b, "label", lang)}
            </ActionLink>
          ))}
        </div>
      );
    }

    case "faq_accordion": {
      const items = Array.isArray(p.items) ? p.items : [];
      return (
        <div className="space-y-4">
          {pickLang(p, "title", lang) && (
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900">{pickLang(p, "title", lang)}</h2>
          )}
          <div className="space-y-2">
            {items.map((qa, idx) => {
              const open = openFaq === idx;
              return (
                <div key={idx} className={`${cardRad} border border-slate-200 bg-white overflow-hidden`}>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenFaq(open ? -1 : idx)}
                    className="w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 text-xs sm:text-sm font-semibold text-slate-900 hover:bg-slate-50"
                  >
                    <span>{pickLang(qa, "q", lang)}</span>
                    <ChevronDown className={`h-4 w-4 text-slate-400 shrink-0 transition-transform ${open ? "rotate-180" : ""}`} />
                  </button>
                  {open && (
                    <div className="px-4 pb-4 pt-1 text-xs sm:text-sm text-slate-600 leading-relaxed border-t border-slate-100">
                      {pickLang(qa, "a", lang)}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    default:
      return null;
  }
}

/* -------------------------------------------------------------------------
   SECTION + KANBAN MULTI-COLUMN RENDERER (Live & Editor WYSIWYG)
   ------------------------------------------------------------------------- */
export default function CmsBlockRenderer({
  layout = [],
  design = {},
  lang = "en",
  overview = null,
  me = null,
  editorMode = false,
  selectedId = null,
  onSelectSection,
  onSelectBlock,
  onMoveBlock,
  onDeleteBlock,
  onDuplicateBlock,
  onDropBlock,
}) {
  const [dragPayload, setDragPayload] = useState(null);

  const bgClass = (bg) => {
    if (bg === "dark") return "bg-[#0b1322] text-white";
    if (bg === "muted") return "bg-slate-50 border-b border-slate-200";
    return "bg-white border-b border-slate-200";
  };

  const padClass = (pad) => {
    if (pad === "none") return "";
    if (pad === "compact") return "py-7 sm:py-8";
    return "py-12 lg:py-16";
  };

  return (
    <div className="w-full">
      {layout.map((sec, sIdx) => {
        const cols = Array.isArray(sec.columns) && sec.columns.length > 0 ? sec.columns : [[]];
        const isFullBleedHero =
          cols.length === 1 &&
          cols[0]?.length === 1 &&
          cols[0][0]?.type === "hero_slider" &&
          sec.padding === "none";
        const colGridCls =
          cols.length === 2
            ? "grid-cols-1 md:grid-cols-2"
            : cols.length === 3
            ? "grid-cols-1 md:grid-cols-3"
            : cols.length === 4
            ? "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4"
            : "grid-cols-1";
        const secSelected = editorMode && selectedId === sec.id;

        return (
          <div
            key={sec.id || sIdx}
            id={sec.anchor || undefined}
            onClick={editorMode ? (e) => { e.stopPropagation(); onSelectSection && onSelectSection(sec.id); } : undefined}
            className={`relative w-full ${bgClass(sec.bg)} ${
              secSelected ? "ring-2 ring-emerald-500 ring-inset" : editorMode ? "hover:ring-1 hover:ring-sky-400/70 ring-inset" : ""
            }`}
          >
            {editorMode && (
              <div className="absolute top-1.5 left-2 z-30 inline-flex items-center gap-1.5 rounded bg-slate-900/90 text-white px-2 py-0.5 text-[10px] font-mono shadow">
                <span>Section #{sIdx + 1} · {cols.length} col</span>
              </div>
            )}

            <div className={isFullBleedHero ? "w-full" : `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 ${padClass(sec.padding)}`}>
              <div className={`grid ${colGridCls} ${isFullBleedHero ? "" : "gap-6"}`}>
                {cols.map((colBlocks, cIdx) => (
                  <div
                    key={cIdx}
                    onDragOver={editorMode ? (e) => e.preventDefault() : undefined}
                    onDrop={
                      editorMode
                        ? (e) => {
                            e.preventDefault();
                            const raw = e.dataTransfer.getData("application/openix-block");
                            const parsed = raw ? JSON.parse(raw) : dragPayload;
                            if (parsed && onDropBlock) {
                              onDropBlock(parsed, { secId: sec.id, colIdx: cIdx, blockIdx: colBlocks.length });
                            }
                            setDragPayload(null);
                          }
                        : undefined
                    }
                    className={`min-w-0 space-y-5 ${
                      editorMode ? "rounded-lg border border-dashed border-slate-300/70 p-2 min-h-[72px]" : ""
                    }`}
                  >
                    {editorMode && colBlocks.length === 0 && (
                      <div className="py-6 text-center text-[11px] text-slate-400 font-mono">
                        Drop block here (Col {cIdx + 1})
                      </div>
                    )}

                    {colBlocks.map((blk, bIdx) => {
                      const blkSelected = editorMode && selectedId === blk.id;
                      return (
                        <div
                          key={blk.id || bIdx}
                          draggable={editorMode}
                          onDragStart={
                            editorMode
                              ? (e) => {
                                  const payload = { kind: "existing", secId: sec.id, colIdx: cIdx, blockId: blk.id };
                                  setDragPayload(payload);
                                  e.dataTransfer.setData("application/openix-block", JSON.stringify(payload));
                                }
                              : undefined
                          }
                          onDragOver={editorMode ? (e) => e.preventDefault() : undefined}
                          onDrop={
                            editorMode
                              ? (e) => {
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const raw = e.dataTransfer.getData("application/openix-block");
                                  const parsed = raw ? JSON.parse(raw) : dragPayload;
                                  if (parsed && onDropBlock) {
                                    onDropBlock(parsed, { secId: sec.id, colIdx: cIdx, blockIdx: bIdx });
                                  }
                                  setDragPayload(null);
                                }
                              : undefined
                          }
                          onClick={
                            editorMode
                              ? (e) => {
                                  e.stopPropagation();
                                  onSelectBlock && onSelectBlock(sec.id, cIdx, blk.id);
                                }
                              : undefined
                          }
                          className={`relative group ${
                            editorMode
                              ? `cursor-pointer rounded-lg transition-all ${
                                  blkSelected
                                    ? "ring-2 ring-emerald-500 ring-offset-2"
                                    : "hover:ring-1 hover:ring-sky-500"
                                }`
                              : ""
                          }`}
                        >
                          {editorMode && (
                            <div className="absolute -top-3 right-2 z-30 hidden group-hover:flex items-center gap-0.5 rounded-md bg-slate-900 text-white px-1.5 py-1 shadow-lg text-[10px]">
                              <GripVertical className="h-3 w-3 text-slate-400 mr-0.5 cursor-grab" />
                              <span className="font-mono text-emerald-400 mr-1">{blk.type}</span>
                              <button type="button" title="Move Left" aria-label="Move Left" onClick={(e) => { e.stopPropagation(); onMoveBlock && onMoveBlock(sec.id, cIdx, blk.id, "left"); }} className="p-0.5 hover:bg-white/15 rounded"><ArrowLeft className="h-3 w-3" /></button>
                              <button type="button" title="Move Right" aria-label="Move Right" onClick={(e) => { e.stopPropagation(); onMoveBlock && onMoveBlock(sec.id, cIdx, blk.id, "right"); }} className="p-0.5 hover:bg-white/15 rounded"><ArrowRight className="h-3 w-3" /></button>
                              <button type="button" title="Move Up" aria-label="Move Up" onClick={(e) => { e.stopPropagation(); onMoveBlock && onMoveBlock(sec.id, cIdx, blk.id, "up"); }} className="p-0.5 hover:bg-white/15 rounded"><ArrowUp className="h-3 w-3" /></button>
                              <button type="button" title="Move Down" aria-label="Move Down" onClick={(e) => { e.stopPropagation(); onMoveBlock && onMoveBlock(sec.id, cIdx, blk.id, "down"); }} className="p-0.5 hover:bg-white/15 rounded"><ArrowDown className="h-3 w-3" /></button>
                              <button type="button" title="Duplicate" aria-label="Duplicate" onClick={(e) => { e.stopPropagation(); onDuplicateBlock && onDuplicateBlock(sec.id, cIdx, blk.id); }} className="p-0.5 hover:bg-white/15 rounded"><Copy className="h-3 w-3" /></button>
                              <button type="button" title="Delete" aria-label="Delete" onClick={(e) => { e.stopPropagation(); onDeleteBlock && onDeleteBlock(sec.id, cIdx, blk.id); }} className="p-0.5 hover:bg-red-600 rounded"><Trash2 className="h-3 w-3" /></button>
                            </div>
                          )}

                          <SingleBlock
                            block={blk}
                            design={design}
                            lang={lang}
                            overview={overview}
                            me={me}
                            editorMode={editorMode}
                          />
                        </div>
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
