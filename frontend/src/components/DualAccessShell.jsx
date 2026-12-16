import React, { Suspense, lazy, useEffect, useState } from "react";
import { Outlet } from "react-router-dom";
import { apiGet, getAuthToken, setAuthToken } from "../lib/api";
import PublicShell from "./PublicShell";

const Layout = lazy(() => import("./Layout"));

function MinimalSpinner() {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
      <div className="inline-flex items-center gap-2.5">
        <span className="h-4 w-4 rounded-full border-2 border-slate-300 border-t-emerald-600 animate-spin" />
        <span>Loading...</span>
      </div>
    </div>
  );
}

/**
 * Dual-access shell for carrier-grade public & member IXP pages
 * (/lg, /statistics, /peering-matrix, /looking-glass, /customer/detail/:id).
 *
 * - No auth token: renders <PublicShell> immediately on frame 1 (zero spinner).
 * - Auth token present: verifies live session against /api/v1/auth/me with a brief
 *   minimal spinner, then renders authenticated <Layout> (or falls back to <PublicShell>
 *   and clears the stale token if verification fails).
 */
export default function DualAccessShell() {
  const [status, setStatus] = useState(() => (getAuthToken() ? "checking" : "public"));

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setStatus("public");
      return undefined;
    }

    let alive = true;
    apiGet("/auth/me")
      .then((res) => {
        if (!alive) return;
        if (res?.user?.id) {
          setStatus("authed");
        } else {
          setAuthToken("");
          setStatus("public");
        }
      })
      .catch(() => {
        if (!alive) return;
        setAuthToken("");
        setStatus("public");
      });

    return () => {
      alive = false;
    };
  }, []);

  if (status === "checking") {
    return <MinimalSpinner />;
  }

  if (status === "authed") {
    return (
      <Suspense fallback={<MinimalSpinner />}>
        <Layout />
      </Suspense>
    );
  }

  return (
    <PublicShell>
      {({ me, dark, brand, isTr, cms }) => (
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-6 sm:py-8">
          <Outlet context={{ isPublicShell: true, me, dark, settings: brand, isTr, cms }} />
        </div>
      )}
    </PublicShell>
  );
}
