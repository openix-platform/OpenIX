import React, { Suspense, lazy, useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./lib/i18n";
import { AlertProvider } from "./lib/alerts";
import { apiGet, getAuthToken, setAuthToken } from "./lib/api";
import LandingPage from "./pages/LandingPage";

const Layout = lazy(() => import("./components/Layout"));
const AdminLayout = lazy(() => import("./components/AdminLayout"));
const DualAccessShell = lazy(() => import("./components/DualAccessShell"));
const SetupWizardPage = lazy(() => import("./pages/SetupWizardPage"));
const LoginPage = lazy(() => import("./pages/LoginPage"));
const AdminLoginPage = lazy(() => import("./pages/AdminLoginPage"));
const AdminDashboardPage = lazy(() => import("./pages/AdminDashboardPage"));
const RegisterPage = lazy(() => import("./pages/RegisterPage"));
const TwoFactorPage = lazy(() => import("./pages/TwoFactorPage"));
const ForgotPasswordPage = lazy(() => import("./pages/ForgotPasswordPage"));
const DashboardPage = lazy(() => import("./pages/DashboardPage"));
const MembersPage = lazy(() => import("./pages/MembersPage"));
const MemberDetailPage = lazy(() => import("./pages/MemberDetailPage"));
const GraphsPage = lazy(() => import("./pages/GraphsPage"));
const LookingGlassPage = lazy(() => import("./pages/LookingGlassPage"));
const RouteServerLgPage = lazy(() => import("./pages/RouteServerLgPage"));
const StatisticsPage = lazy(() => import("./pages/StatisticsPage"));
const PeeringMatrixPage = lazy(() => import("./pages/PeeringMatrixPage"));
const SwitchesPage = lazy(() => import("./pages/SwitchesPage"));
const PatchPanelsPage = lazy(() => import("./pages/PatchPanelsPage"));
const RouteServersPage = lazy(() => import("./pages/RouteServersPage"));
const IxfExportPage = lazy(() => import("./pages/IxfExportPage"));
const SettingsWizardPage = lazy(() => import("./pages/SettingsWizardPage"));
const ProfilePage = lazy(() => import("./pages/ProfilePage"));
const TicketsPage = lazy(() => import("./pages/TicketsPage"));
const ApiDocsPage = lazy(() => import("./pages/ApiDocsPage"));
const PoliciesPage = lazy(() => import("./pages/PoliciesPage"));
const EmbedMemberGraphPage = lazy(() => import("./pages/EmbedMemberGraphPage"));
const PageBuilderPage = lazy(() => import("./pages/PageBuilderPage"));
const CmsPublicPage = lazy(() => import("./pages/CmsPublicPage"));
const PublicProfilePage = lazy(() => import("./pages/PublicProfilePage"));
const DiscoverPage = lazy(() => import("./pages/DiscoverPage"));
const PostDetailPage = lazy(() => import("./pages/PostDetailPage"));
const ContractsPage = lazy(() => import("./pages/ContractsPage"));
const AdminContractsPage = lazy(() => import("./pages/AdminContractsPage"));
const AdminAiStudioPage = lazy(() => import("./pages/AdminAiStudioPage"));
const AdminUpdatesPage = lazy(() => import("./pages/AdminUpdatesPage"));
const PeeringDbGuidePage = lazy(() => import("./pages/PeeringDbGuidePage"));
const AdminGuidePage = lazy(() => import("./pages/AdminGuidePage"));
const AdminUsersPage = lazy(() => import("./pages/AdminUsersPage"));
const FacilitiesPage = lazy(() => import("./pages/FacilitiesPage"));
const VlansPage = lazy(() => import("./pages/VlansPage"));
const AuditLogsPage = lazy(() => import("./pages/AuditLogsPage"));
const HealthCheckPage = lazy(() => import("./pages/HealthCheckPage"));
const SecurityTrustPage = lazy(() => import("./pages/SecurityTrustPage"));
const CommerceStorePage = lazy(() => import("./pages/CommerceStorePage"));
const AdminCommercePage = lazy(() => import("./pages/AdminCommercePage"));
const AdminSecurityCenterPage = lazy(() => import("./pages/AdminSecurityCenterPage"));
const WafChallengeOverlay = lazy(() => import("./components/WafChallengeOverlay"));

/**
 * Server-verified authentication gate.
 * Validates the JWT live against /api/v1/auth/me before rendering ANY internal page.
 * If token is missing, expired, or invalid, clears it immediately and redirects to /login.
 */
function RequireAuth({ children }) {
  const [state, setState] = useState("checking"); // checking | ok | denied

  useEffect(() => {
    const token = getAuthToken();
    if (!token) {
      setState("denied");
      return;
    }
    apiGet("/auth/me")
      .then((res) => {
        if (res?.user?.id) setState("ok");
        else {
          setAuthToken("");
          setState("denied");
        }
      })
      .catch(() => {
        setAuthToken("");
        setState("denied");
      });
  }, []);

  if (state === "checking") {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
        Verifying session...
      </div>
    );
  }
  if (state === "denied") {
    return <Navigate to="/login" replace />;
  }
  return children;
}

function RequireAdmin({ children }) {
  const [role, setRole] = useState("checking");
  useEffect(() => {
    apiGet("/auth/me")
      .then((res) => setRole(res?.user?.role || "denied"))
      .catch(() => setRole("denied"));
  }, []);
  if (role === "checking") return <div className="py-12 text-center text-xs text-slate-500">Checking permissions...</div>;
  if (role !== "admin" && role !== "staff") return <Navigate to="/" replace />;
  return children;
}

function applySettingsToHead(s) {
  if (!s) return;
  const title = (s?.site_title || "").trim() || s?.ixp_name || s?.ixp_shortname;
  if (title) document.title = title;
  if (s?.meta_description) {
    let meta = document.querySelector('meta[name="description"]');
    if (!meta) {
      meta = document.createElement("meta");
      meta.setAttribute("name", "description");
      document.head.appendChild(meta);
    }
    meta.setAttribute("content", s.meta_description);
  }
  if (s?.favicon_url) {
    let link = document.querySelector('link[rel="icon"]');
    if (!link) {
      link = document.createElement("link");
      link.setAttribute("rel", "icon");
      document.head.appendChild(link);
    }
    const cleanUrl = String(s.favicon_url).split("?")[0].toLowerCase();
    if (cleanUrl.endsWith(".svg")) {
      link.setAttribute("type", "image/svg+xml");
    } else {
      link.removeAttribute("type");
    }
    link.setAttribute("href", s.favicon_url);
  }
}

export default function App() {
  const [setupStatus, setSetupStatus] = useState(
    () => (typeof window !== "undefined" ? window.__OPENIX_BOOT__?.setup_status || null : null)
  );

  const checkSetup = () =>
    apiGet("/setup/status")
      .then((status) => {
        setSetupStatus(status);
        apiGet("/settings").then(applySettingsToHead).catch(() => {});
        return status;
      })
      .catch(() => {
        const fallback = { setup_completed: false, has_admin: false, admin_login_path: "/admin-login" };
        setSetupStatus(fallback);
        return fallback;
      });

  useEffect(() => {
    const boot = typeof window !== "undefined" ? window.__OPENIX_BOOT__ : null;
    if (!boot?.setup_status) {
      checkSetup();
    }
    if (boot?.settings) {
      applySettingsToHead(boot.settings);
    } else {
      apiGet("/settings")
        .then(applySettingsToHead)
        .catch(() => {});
    }
  }, []);

  if (!setupStatus) {
    return <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">Loading...</div>;
  }

  const rawAdminPath = (setupStatus.admin_login_path || "/admin-login").trim();
  const adminLoginPath = rawAdminPath.startsWith("/") ? rawAdminPath : `/${rawAdminPath}`;

  return (
    <I18nProvider>
      <AlertProvider>
        <BrowserRouter>
          <Suspense
            fallback={
              <div className="min-h-screen flex items-center justify-center bg-slate-50 text-xs text-slate-500">
                Loading...
              </div>
            }
          >
            <Routes>
            <Route
              path="/setup"
              element={
                setupStatus.setup_completed ? (
                  <Navigate to={getAuthToken() ? "/admin/settings?welcome=1" : "/login"} replace />
                ) : (
                  <SetupWizardPage onComplete={checkSetup} />
                )
              }
            />
            <Route path="/login" element={<LoginPage />} />
            {adminLoginPath !== "/login" && (
              <Route path={adminLoginPath} element={<AdminLoginPage />} />
            )}
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/2fa" element={<TwoFactorPage />} />
            <Route path="/forgot-password" element={<ForgotPasswordPage />} />

            {/* Public Embeddable Live Member Traffic Widget (Graph-only, customizable Light/Dark & Colors) */}
            <Route path="/embed/member/:asn" element={<EmbedMemberGraphPage />} />

            {/* Public CMS Pages, Member Network Cards & PeeringDB Setup Guide */}
            <Route path="/p/:slug" element={<CmsPublicPage />} />
            <Route path="/u/:slug" element={<PublicProfilePage />} />
            <Route path="/post/:slug" element={<PostDetailPage />} />
            <Route path="/docs/peeringdb-setup" element={<PeeringDbGuidePage />} />

            {/* Public Themed Policy Suite & Cybersecurity Trust Center */}
            <Route path="/legal" element={<Navigate to="/legal/peering" replace />} />
            <Route path="/legal/:slug" element={<PoliciesPage publicStandalone />} />
            <Route path="/security" element={<SecurityTrustPage />} />

            {!setupStatus.setup_completed ? (
              <Route path="*" element={<Navigate to="/setup" replace />} />
            ) : (
              <>
                {/* DEDICATED ADMIN CONTROL PLANE (/admin/*) — Completely separate shell from Member Portal */}
                <Route
                  path="/admin"
                  element={
                    <RequireAuth>
                      <RequireAdmin>
                        <AdminLayout />
                      </RequireAdmin>
                    </RequireAuth>
                  }
                >
                  <Route index element={<AdminDashboardPage />} />
                  <Route path="health-check" element={<HealthCheckPage adminMode />} />
                  <Route path="page-builder" element={<PageBuilderPage />} />
                  <Route path="switches" element={<SwitchesPage />} />
                  <Route path="patch-panels" element={<PatchPanelsPage />} />
                  <Route path="facilities" element={<FacilitiesPage />} />
                  <Route path="vlans" element={<VlansPage />} />
                  <Route path="members" element={<MembersPage />} />
                  <Route path="contracts" element={<AdminContractsPage />} />
                  <Route path="commerce" element={<AdminCommercePage />} />
                  <Route path="tickets" element={<TicketsPage />} />
                  <Route path="ai-studio" element={<AdminAiStudioPage />} />
                  <Route path="users" element={<AdminUsersPage />} />
                  <Route path="security-center" element={<AdminSecurityCenterPage />} />
                  <Route path="updates" element={<AdminUpdatesPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                  <Route path="guide" element={<AdminGuidePage />} />
                  <Route path="settings" element={<SettingsWizardPage onReloadSetup={checkSetup} />} />
                </Route>

                {/* PUBLIC CORPORATE IXP HOMEPAGE (/) — Matches active theme, connected to Login/Register & Member identity */}
                <Route path="/" element={<LandingPage />} />

                {/* DUAL-ACCESS PUBLIC & MEMBER IXP ROUTES — PublicShell for guests, Layout for signed-in members */}
                <Route element={<DualAccessShell />}>
                  <Route path="/health-check" element={<HealthCheckPage />} />
                  <Route path="/lg" element={<RouteServerLgPage />} />
                  <Route path="/lg/:router" element={<RouteServerLgPage />} />
                  <Route path="/statistics" element={<StatisticsPage />} />
                  <Route path="/statistics/:level" element={<StatisticsPage />} />
                  <Route path="/customer/detail/:id" element={<MemberDetailPage />} />
                  <Route path="/peering-matrix" element={<PeeringMatrixPage />} />
                  <Route path="/looking-glass" element={<LookingGlassPage />} />
                </Route>

                {/* MEMBER / OPERATOR PORTAL (/portal & inner routes) — Pure Member UX */}
                <Route
                  element={
                    <RequireAuth>
                      <Layout />
                    </RequireAuth>
                  }
                >
                  <Route path="/portal" element={<DashboardPage />} />
                  <Route path="/discover" element={<DiscoverPage />} />
                  <Route path="/members" element={<MembersPage />} />
                  <Route path="/members/:id" element={<MemberDetailPage />} />
                  <Route path="/graphs" element={<GraphsPage />} />
                  <Route path="/route-servers" element={<RouteServersPage />} />
                  <Route path="/ixf-export" element={<IxfExportPage />} />
                  <Route path="/tickets" element={<TicketsPage />} />
                  <Route path="/contracts" element={<ContractsPage />} />
                  <Route path="/store" element={<CommerceStorePage />} />
                  <Route path="/api-docs" element={<ApiDocsPage />} />
                  <Route path="/profile" element={<ProfilePage />} />
                  <Route path="/policies" element={<Navigate to="/policies/peering" replace />} />
                  <Route path="/policies/:slug" element={<PoliciesPage />} />
                  {/* Legacy admin URLs redirect cleanly into /admin/* */}
                  <Route path="/switches" element={<Navigate to="/admin/switches" replace />} />
                  <Route path="/patch-panels" element={<Navigate to="/admin/patch-panels" replace />} />
                  <Route path="/settings" element={<Navigate to="/admin/settings" replace />} />
                  <Route path="/admin-guide" element={<Navigate to="/admin/guide" replace />} />
                  <Route path="*" element={<Navigate to="/" replace />} />
                </Route>
              </>
            )}
            </Routes>
            <WafChallengeOverlay />
          </Suspense>
        </BrowserRouter>
      </AlertProvider>
    </I18nProvider>
  );
}
