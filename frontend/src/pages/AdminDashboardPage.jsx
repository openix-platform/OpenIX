import React, { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Bell, MessageSquare, Network, Settings, ShieldCheck, Users } from "lucide-react";
import { apiGet } from "../lib/api";

export default function AdminDashboardPage() {
  const [dash, setDash] = useState(null);
  const [usersCount, setUsersCount] = useState(0);
  const [openTickets, setOpenTickets] = useState(0);

  useEffect(() => {
    apiGet("/dashboard?range=24h").then(setDash).catch(() => {});
    apiGet("/admin/users").then((d) => setUsersCount((d.items || []).length)).catch(() => {});
    apiGet("/tickets").then((d) => setOpenTickets((d.items || []).filter((t) => t.status !== "closed").length)).catch(() => {});
  }, []);

  const k = dash?.kpis || {};

  return (
    <div className="space-y-6 text-xs">
      <div>
        <h1 className="text-xl font-bold text-slate-900">Exchange Administration</h1>
        <p className="text-xs text-slate-500 mt-0.5">Manage physical switches, member provisioning, support queue, security policies, and announcements.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <Link to="/admin/switches" className="rounded-lg border border-slate-200 bg-white p-4 hover:border-emerald-500 transition-colors">
          <div className="flex items-center justify-between text-slate-500 font-medium">
            <span>Physical Switches</span><Network className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900">{k.switches_online || 0} / {k.switches_count || 0}</div>
          <div className="mt-1 text-[11px] text-slate-500">Online fabric switches</div>
        </Link>

        <Link to="/admin/members" className="rounded-lg border border-slate-200 bg-white p-4 hover:border-emerald-500 transition-colors">
          <div className="flex items-center justify-between text-slate-500 font-medium">
            <span>Connected ASNs</span><Users className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900">{k.members_count || 0}</div>
          <div className="mt-1 text-[11px] text-slate-500">{k.total_capacity_gbps || 0} Gbps allocated</div>
        </Link>

        <Link to="/admin/tickets" className="rounded-lg border border-slate-200 bg-white p-4 hover:border-emerald-500 transition-colors">
          <div className="flex items-center justify-between text-slate-500 font-medium">
            <span>Open Support Tickets</span><MessageSquare className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900">{openTickets}</div>
          <div className="mt-1 text-[11px] text-slate-500">Awaiting NOC response</div>
        </Link>

        <Link to="/admin/users" className="rounded-lg border border-slate-200 bg-white p-4 hover:border-emerald-500 transition-colors">
          <div className="flex items-center justify-between text-slate-500 font-medium">
            <span>Portal Users &amp; Staff</span><ShieldCheck className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold font-mono text-slate-900">{usersCount}</div>
          <div className="mt-1 text-[11px] text-slate-500">Admins, Staff &amp; Members</div>
        </Link>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {[
          { to: "/admin/switches", title: "Connect Switch / Router", desc: "Add MikroTik RouterOS (SSH/REST) or SNMP v2c switches for live traffic polling.", icon: Network },
          { to: "/admin/settings?tab=announcements", title: "Announcements & Email Broadcast", desc: "Publish page-targeted alerts or preview and send bulk member emails.", icon: Bell },
          { to: "/admin/settings", title: "Site Settings, Mail & Integrations", desc: "Configure themes, logos, 5 mail providers, 2FA, PeeringDB OAuth, and policies.", icon: Settings },
        ].map((card) => {
          const Icon = card.icon;
          return (
            <Link key={card.to} to={card.to} className="rounded-lg border border-slate-200 bg-white p-5 hover:border-emerald-500 transition-colors flex flex-col justify-between gap-3">
              <div className="space-y-1.5">
                <Icon className="h-5 w-5 text-emerald-700" />
                <div className="font-bold text-sm text-slate-900">{card.title}</div>
                <p className="text-slate-600 leading-relaxed">{card.desc}</p>
              </div>
              <span className="inline-flex items-center gap-1 font-semibold text-emerald-700">Open <ArrowRight className="h-3.5 w-3.5" /></span>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
