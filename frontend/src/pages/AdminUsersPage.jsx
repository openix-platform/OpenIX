import React, { useEffect, useMemo, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { Lock, Plus, Shield, ShieldCheck, Trash2, UserCog, X } from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";
import PasswordInput from "../components/PasswordInput";

const PERM_CATEGORIES = [
  {
    category: "Infrastructure & Fabric",
    items: [
      { key: "switches.manage", label: "Manage Switches & Polling" },
      { key: "patch_panels.manage", label: "Manage Patch Panels & LOAs" },
      { key: "members.manage", label: "Manage Members & PeeringDB Import" },
    ],
  },
  {
    category: "Operations & Communications",
    items: [
      { key: "tickets.manage", label: "Manage & Reply All Support Tickets" },
      { key: "announcements.manage", label: "Publish Portal Announcements" },
      { key: "broadcast.send", label: "Send Bulk / Individual Email Broadcasts" },
    ],
  },
  {
    category: "Security, Settings & Governance",
    items: [
      { key: "users.manage", label: "Manage Users, Roles & Staff Permissions" },
      { key: "security.manage", label: "Configure 2FA, CAPTCHA & Flood Guard" },
      { key: "settings.manage", label: "Edit Site Branding, Themes & Mail/SMTP" },
    ],
  },
  {
    category: "Intelligence & Documentation",
    items: [
      { key: "ai.use", label: "Use AI Operational Reports & Drafting" },
      { key: "guide.view", label: "View Administrator Manual" },
    ],
  },
];

export default function AdminUsersPage() {
  const { me } = useOutletContext() || {};
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [users, setUsers] = useState([]);
  const [userSearch, setUserSearch] = useState("");
  const [userPage, setUserPage] = useState(1);
  const [userPageSize, setUserPageSize] = useState(10);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({ full_name: "", email: "", password: "", role: "staff", permissions: {} });

  const load = () => apiGet("/admin/users").then((d) => setUsers(d.items || [])).catch(() => {});
  useEffect(() => { load(); }, []);

  const filteredUsers = useMemo(() => {
    const ql = userSearch.trim().toLowerCase();
    if (!ql) return users;
    return users.filter((u) => {
      const perms = Object.entries(u.permissions || {})
        .filter(([, v]) => v)
        .map(([k]) => k)
        .join(" ");
      return (
        String(u.full_name || "").toLowerCase().includes(ql) ||
        String(u.email || "").toLowerCase().includes(ql) ||
        String(u.role || "").toLowerCase().includes(ql) ||
        perms.toLowerCase().includes(ql)
      );
    });
  }, [users, userSearch]);

  const pagedUsers = useMemo(() => {
    const start = (userPage - 1) * userPageSize;
    return filteredUsers.slice(start, start + userPageSize);
  }, [filteredUsers, userPage, userPageSize]);

  if (!me || me.role !== "admin") {
    return (
      <div className="rounded-xl border border-amber-200 bg-amber-50 p-8 text-center text-xs space-y-2">
        <Lock className="h-7 w-7 text-amber-600 mx-auto" />
        <div className="font-bold text-slate-900">Full Administrator Access Required</div>
        <p className="text-slate-600">Only full administrators can manage staff roles and delegated permissions.</p>
      </div>
    );
  }

  const openCreate = () => {
    setEditing(null);
    setForm({ full_name: "", email: "", password: "", role: "staff", permissions: { "tickets.manage": true, "announcements.manage": true } });
    setShowModal(true);
  };

  const openEdit = (u) => {
    setEditing(u);
    setForm({ full_name: u.full_name, email: u.email, password: "", role: u.role, permissions: { ...(u.permissions || {}) } });
    setShowModal(true);
  };

  const togglePerm = (key) => {
    setForm((f) => ({ ...f, permissions: { ...f.permissions, [key]: !f.permissions[key] } }));
  };

  const save = async (e) => {
    e.preventDefault();
    try {
      if (editing) {
        await apiSend(`/admin/users/${editing.id}`, "PUT", {
          full_name: form.full_name,
          role: form.role,
          permissions: form.role === "staff" ? form.permissions : {},
        });
        toast({ icon: "success", title: "User Updated", text: `${form.full_name} (${form.role})` });
      } else {
        await apiSend("/admin/users", "POST", form);
        toast({ icon: "success", title: "User Created", text: `${form.email} (${form.role})` });
      }
      setShowModal(false);
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Save Failed", text: ex.message });
    }
  };

  const delUser = async (u) => {
    const ok = await swal({ icon: "warning", title: "Delete User?", text: `Remove ${u.email} permanently?`, confirmText: "Delete", cancelText: "Cancel" });
    if (!ok) return;
    try {
      await apiSend(`/admin/users/${u.id}`, "DELETE");
      toast({ icon: "success", title: "User Deleted" });
      load();
    } catch (ex) {
      swal({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">Admin &amp; Staff User Management</h1>
          <p className="text-xs text-slate-500 mt-0.5">Manage Full Administrators, Restricted Staff with categorized permission switchers, and Member accounts.</p>
        </div>
        <button type="button" onClick={openCreate} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3.5 py-2 font-semibold text-white hover:bg-sky-700">
          <Plus className="h-4 w-4" /> Add Admin / Staff
        </button>
      </div>

      <div className="rounded-xl border border-slate-200 bg-white overflow-hidden">
        <div className="border-b border-slate-200 px-4">
          <PaginationBar
            total={filteredUsers.length}
            page={userPage}
            pageSize={userPageSize}
            onPageChange={setUserPage}
            onPageSizeChange={setUserPageSize}
            search={userSearch}
            onSearchChange={setUserSearch}
            searchPlaceholder="Search users by name, email, role, or permission..."
          />
        </div>
        <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-500">
              <th className="px-4 py-2.5 font-semibold">{t("User")}</th>
              <th className="px-4 py-2.5 font-semibold">{t("Role")}</th>
              <th className="px-4 py-2.5 font-semibold">{t("Delegated Permissions")}</th>
              <th className="px-4 py-2.5 font-semibold">2FA</th>
              <th className="px-4 py-2.5 font-semibold text-right">{t("Actions")}</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {pagedUsers.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-10 text-center text-slate-500">
                  {users.length === 0 ? t("No users found.") : t("No users match your search filter.")}
                </td>
              </tr>
            ) : (
            pagedUsers.map((u) => {
              const activePerms = Object.entries(u.permissions || {}).filter(([, v]) => v).map(([k]) => k);
              return (
                <tr key={u.id} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <div className="font-bold text-slate-900">{u.full_name}</div>
                    <div className="font-mono text-[11px] text-slate-500">{u.email}</div>
                  </td>
                  <td className="px-4 py-3">
                    <span className={`inline-flex items-center gap-1 rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                      u.role === "admin" ? "bg-indigo-50 text-indigo-700" :
                      u.role === "staff" ? "bg-amber-50 text-amber-800" : "bg-slate-100 text-slate-600"
                    }`}>
                      {u.role === "admin" ? <ShieldCheck className="h-3 w-3" /> : <Shield className="h-3 w-3" />}
                      {u.role === "admin" ? "Full Admin" : u.role === "staff" ? "Restricted Staff" : "Member"}
                    </span>
                  </td>
                  <td className="px-4 py-3 font-mono text-[11px] text-slate-600">
                    {u.role === "admin" ? "ALL PERMISSIONS" : u.role === "member" ? "User Portal Only" : activePerms.length ? activePerms.join(", ") : "None"}
                  </td>
                  <td className="px-4 py-3">
                    <span className={`rounded px-2 py-0.5 text-[10px] font-bold ${u.totp_enabled ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"}`}>
                      {u.totp_enabled ? "ON" : "OFF"}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-right space-x-2">
                    <button type="button" onClick={() => openEdit(u)} className="inline-flex items-center gap-1 rounded border border-slate-200 px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50">
                      <UserCog className="h-3.5 w-3.5" /> Edit
                    </button>
                    {u.id !== me.id && (
                      <button type="button" onClick={() => delUser(u)} className="text-red-600 p-1 hover:bg-red-50 rounded"><Trash2 className="h-3.5 w-3.5" /></button>
                    )}
                  </td>
                </tr>
              );
            }))}
          </tbody>
        </table>
        </div>
      </div>

      {/* Create / Edit Modal with Categorized Permission Switchers */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4">
          <form onSubmit={save} className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">{editing ? `Edit User: ${editing.email}` : "Create Admin / Staff / Member Account"}</h3>
              <button type="button" onClick={() => setShowModal(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Full Name *</label>
                <input required value={form.full_name} onChange={(e) => setForm({ ...form, full_name: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Role *</label>
                <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3 font-semibold">
                  <option value="admin">Full Administrator (All Permissions)</option>
                  <option value="staff">Restricted Staff (Custom Switchers Below)</option>
                  <option value="member">Member / User (User Portal Only)</option>
                </select>
              </div>
              {!editing && (
                <>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Email *</label>
                    <input required type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Password (min 6 chars) *</label>
                    <PasswordInput required minLength={6} autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
                  </div>
                </>
              )}
            </div>

            {form.role === "staff" && (
              <div className="space-y-3 pt-2 border-t border-slate-200">
                <div className="font-bold text-slate-900">Categorized Staff Permission Switchers</div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {PERM_CATEGORIES.map((grp) => (
                    <div key={grp.category} className="rounded-lg border border-slate-200 bg-slate-50 p-3 space-y-2">
                      <div className="font-bold text-slate-800 text-[11px] uppercase tracking-wider">{grp.category}</div>
                      {grp.items.map((item) => {
                        const on = Boolean(form.permissions[item.key]);
                        return (
                          <button
                            key={item.key}
                            type="button"
                            onClick={() => togglePerm(item.key)}
                            className="w-full flex items-center justify-between gap-2 rounded-md bg-white border border-slate-200 px-2.5 py-2 text-left hover:border-sky-300"
                          >
                            <span className="font-medium text-slate-700">{item.label}</span>
                            <span className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${on ? "bg-sky-600" : "bg-slate-300"}`}>
                              <span className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${on ? "translate-x-4" : "translate-x-1"}`} />
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-200">
              <button type="button" onClick={() => setShowModal(false)} className="rounded-md border border-slate-200 px-4 py-2 font-semibold">Cancel</button>
              <button type="submit" className="rounded-md bg-sky-600 px-5 py-2 font-semibold text-white hover:bg-sky-700">Save User</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
