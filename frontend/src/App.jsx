import React, { useEffect, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { I18nProvider } from "./lib/i18n";
import { AlertProvider } from "./lib/alerts";
import { apiGet, getAuthToken, setAuthToken } from "./lib/api";
import Layout from "./components/Layout";
import AdminLayout from "./components/AdminLayout";
import SetupWizardPage from "./pages/SetupWizardPage";
import LoginPage from "./pages/LoginPage";
import AdminLoginPage from "./pages/AdminLoginPage";
import AdminDashboardPage from "./pages/AdminDashboardPage";
import RegisterPage from "./pages/RegisterPage";
import TwoFactorPage from "./pages/TwoFactorPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import DashboardPage from "./pages/DashboardPage";
import LandingPage from "./pages/LandingPage";
import MembersPage from "./pages/MembersPage";
import MemberDetailPage from "./pages/MemberDetailPage";
import GraphsPage from "./pages/GraphsPage";
import LookingGlassPage from "./pages/LookingGlassPage";
import PeeringMatrixPage from "./pages/PeeringMatrixPage";
import SwitchesPage from "./pages/SwitchesPage";
import PatchPanelsPage from "./pages/PatchPanelsPage";
import RouteServersPage from "./pages/RouteServersPage";
import IxfExportPage from "./pages/IxfExportPage";
import SettingsWizardPage from "./pages/SettingsWizardPage";
import ProfilePage from "./pages/ProfilePage";
import TicketsPage from "./pages/TicketsPage";
import ApiDocsPage from "./pages/ApiDocsPage";
import PoliciesPage from "./pages/PoliciesPage";
import EmbedMemberGraphPage from "./pages/EmbedMemberGraphPage";
import PageBuilderPage from "./pages/PageBuilderPage";
import CmsPublicPage from "./pages/CmsPublicPage";
import PublicProfilePage from "./pages/PublicProfilePage";
import ContractsPage from "./pages/ContractsPage";
import AdminContractsPage from "./pages/AdminContractsPage";
import AdminAiStudioPage from "./pages/AdminAiStudioPage";
import AdminUpdatesPage from "./pages/AdminUpdatesPage";
import PeeringDbGuidePage from "./pages/PeeringDbGuidePage";
import AdminGuidePage from "./pages/AdminGuidePage";
import AdminUsersPage from "./pages/AdminUsersPage";
import FacilitiesPage from "./pages/FacilitiesPage";
import VlansPage from "./pages/VlansPage";
import AuditLogsPage from "./pages/AuditLogsPage";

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

export default function App() {
  const [setupStatus, setSetupStatus] = useState(null);

  const checkSetup = () =>
    apiGet("/setup/status")
      .then(setSetupStatus)
      .catch(() => setSetupStatus({ setup_completed: false, has_admin: false, admin_login_path: "/admin-login" }));

  useEffect(() => {
    checkSetup();
    apiGet("/settings")
      .then((s) => {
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
          link.setAttribute("href", s.favicon_url);
        }
      })
      .catch(() => {});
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
          <Routes>
            <Route
              path="/setup"
              element={
                setupStatus.setup_completed ? (
                  <Navigate to="/login" replace />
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
            <Route path="/docs/peeringdb-setup" element={<PeeringDbGuidePage />} />

            {/* Public Themed Policy Suite (for unauthenticated Register/Login footer links) */}
            <Route path="/legal" element={<Navigate to="/legal/peering" replace />} />
            <Route path="/legal/:slug" element={<PoliciesPage publicStandalone />} />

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
                  <Route path="page-builder" element={<PageBuilderPage />} />
                  <Route path="switches" element={<SwitchesPage />} />
                  <Route path="patch-panels" element={<PatchPanelsPage />} />
                  <Route path="facilities" element={<FacilitiesPage />} />
                  <Route path="vlans" element={<VlansPage />} />
                  <Route path="members" element={<MembersPage />} />
                  <Route path="contracts" element={<AdminContractsPage />} />
                  <Route path="tickets" element={<TicketsPage />} />
                  <Route path="ai-studio" element={<AdminAiStudioPage />} />
                  <Route path="users" element={<AdminUsersPage />} />
                  <Route path="updates" element={<AdminUpdatesPage />} />
                  <Route path="audit-logs" element={<AuditLogsPage />} />
                  <Route path="guide" element={<AdminGuidePage />} />
                  <Route path="settings" element={<SettingsWizardPage onReloadSetup={checkSetup} />} />
                </Route>

                {/* PUBLIC CORPORATE IXP HOMEPAGE (/) — Matches active theme, connected to Login/Register & Member identity */}
                <Route path="/" element={<LandingPage />} />

                {/* MEMBER / OPERATOR PORTAL (/portal & inner routes) — Pure Member UX */}
                <Route
                  element={
                    <RequireAuth>
                      <Layout />
                    </RequireAuth>
                  }
                >
                  <Route path="/portal" element={<DashboardPage />} />
                  <Route path="/members" element={<MembersPage />} />
                  <Route path="/members/:id" element={<MemberDetailPage />} />
                  <Route path="/graphs" element={<GraphsPage />} />
                  <Route path="/looking-glass" element={<LookingGlassPage />} />
                  <Route path="/peering-matrix" element={<PeeringMatrixPage />} />
                  <Route path="/route-servers" element={<RouteServersPage />} />
                  <Route path="/ixf-export" element={<IxfExportPage />} />
                  <Route path="/tickets" element={<TicketsPage />} />
                  <Route path="/contracts" element={<ContractsPage />} />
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
        </BrowserRouter>
      </AlertProvider>
    </I18nProvider>
  );
}
