const API_BASE = "/api/v1";
const TOKEN_KEY = "openix_token";

export function getAuthToken() {
  try {
    return localStorage.getItem(TOKEN_KEY) || "";
  } catch {
    return "";
  }
}

export function setAuthToken(token) {
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

function authHeaders(extra = {}) {
  const tok = getAuthToken();
  return tok ? { ...extra, Authorization: `Bearer ${tok}` } : extra;
}

function _extractError(err, status) {
  if (!err || !err.detail) return `HTTP ${status}`;
  if (typeof err.detail === "string") return err.detail;
  if (Array.isArray(err.detail)) {
    return err.detail.map((e) => `${(e.loc || []).slice(-1)[0] || "field"}: ${e.msg || "invalid"}`).join(" · ");
  }
  return `HTTP ${status}`;
}

export async function apiGet(path) {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: authHeaders({ Accept: "application/json" }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    if (res.status === 429 && err?.waf_challenge && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("openix:waf-challenge", { detail: err }));
    }
    throw new Error(_extractError(err, res.status));
  }
  return res.json();
}

export async function apiSend(path, method, body) {
  const res = await fetch(`${API_BASE}${path}`, {
    method,
    headers: authHeaders({ "Content-Type": "application/json", Accept: "application/json" }),
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({ detail: `HTTP ${res.status}` }));
    if (res.status === 429 && err?.waf_challenge && typeof window !== "undefined") {
      window.dispatchEvent(new CustomEvent("openix:waf-challenge", { detail: err }));
    }
    throw new Error(_extractError(err, res.status));
  }
  return res.json();
}

export function connectLiveTraffic(onMessage) {
  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const ws = new WebSocket(`${proto}//${window.location.host}/ws/live-traffic`);
  ws.onmessage = (ev) => {
    try {
      onMessage(JSON.parse(ev.data));
    } catch {
      // ignore
    }
  };
  return ws;
}
