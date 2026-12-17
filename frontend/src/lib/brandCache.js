// Synchronous localStorage brand cache — eliminates the 1-second default logo flash on reload.
const CACHE_KEY = "openix_brand_cache_v1";

export function readCachedBrand() {
  try {
    const raw = localStorage.getItem(CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? parsed : null;
  } catch {
    return null;
  }
}

export function writeCachedBrand(settings) {
  if (!settings || typeof settings !== "object") return;
  try {
    const slim = {
      ixp_name: settings.ixp_name || "",
      ixp_shortname: settings.ixp_shortname || "",
      ixp_asn: settings.ixp_asn || 0,
      ixf_id: settings.ixf_id || 0,
      city: settings.city || "",
      country: settings.country || "",
      theme_layout: settings.theme_layout || "mega-menu",
      color_mode: settings.color_mode || "light",
      logo_light_url: settings.logo_light_url || "",
      logo_dark_url: settings.logo_dark_url || "",
      favicon_url: settings.favicon_url || "",
      is_manrs_member: Boolean(settings.is_manrs_member),
      manrs_url: settings.manrs_url || "",
      is_euroix_member: Boolean(settings.is_euroix_member),
      euroix_url: settings.euroix_url || "",
      noc_email: settings.noc_email || "",
      website: settings.website || "",
    };
    localStorage.setItem(CACHE_KEY, JSON.stringify(slim));
  } catch {
    /* ignore storage quota */
  }
}
