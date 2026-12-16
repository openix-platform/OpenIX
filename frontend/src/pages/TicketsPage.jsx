import React, { useEffect, useMemo, useRef, useState } from "react";
import { useOutletContext } from "react-router-dom";
import { CreditCard, Download, Eye, FileText, Image as ImageIcon, Loader2, MessageSquare, Paperclip, Plus, Send, Sparkles, Trash2, UserCheck, UserPlus, Users, X } from "lucide-react";
import { apiGet, apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PaginationBar from "../components/PaginationBar";

const CATEGORIES = ["BGP / Peering", "Port / Optical", "Route Server / RPKI", "Billing / Admin", "Abuse / Security"];
const PRIORITIES = [
  { id: "normal", label: "Normal", cls: "bg-slate-100 text-slate-600" },
  { id: "high", label: "High", cls: "bg-amber-100 text-amber-800" },
  { id: "urgent", label: "Urgent", cls: "bg-red-100 text-red-700" },
];
const TICKET_STATUSES = [
  { id: "open", label: "Open", cls: "bg-emerald-100 text-emerald-700" },
  { id: "pending", label: "Pending", cls: "bg-amber-100 text-amber-800" },
  { id: "in_progress", label: "In Progress", cls: "bg-sky-100 text-sky-700" },
  { id: "provisioning", label: "Provisioning", cls: "bg-indigo-100 text-indigo-700" },
  { id: "awaiting_payment", label: "Awaiting Payment", cls: "bg-orange-100 text-orange-800" },
  { id: "awaiting_customer", label: "Awaiting Customer", cls: "bg-violet-100 text-violet-700" },
  { id: "resolved", label: "Resolved", cls: "bg-teal-100 text-teal-700" },
  { id: "closed", label: "Closed", cls: "bg-slate-100 text-slate-600" },
];

function statusBadge(st) {
  return TICKET_STATUSES.find((x) => x.id === (st || "open").toLowerCase()) || TICKET_STATUSES[0];
}

function priorityBadge(p) {
  return PRIORITIES.find((x) => x.id === (p || "normal").toLowerCase()) || PRIORITIES[0];
}

function formatBytes(n) {
  const num = Number(n || 0);
  if (num >= 1024 * 1024) return `${(num / (1024 * 1024)).toFixed(1)} MB`;
  if (num >= 1024) return `${Math.max(1, Math.round(num / 1024))} KB`;
  return `${num} B`;
}

export default function TicketsPage() {
  const { me } = useOutletContext() || {};
  const { swal, toast } = useAlerts();
  const { t } = useI18n();
  const [tickets, setTickets] = useState([]);
  const [ticketSearch, setTicketSearch] = useState("");
  const [ticketPage, setTicketPage] = useState(1);
  const [ticketPageSize, setTicketPageSize] = useState(10);
  const [selectedId, setSelectedId] = useState(null);
  const [thread, setThread] = useState(null);
  const [replyText, setReplyText] = useState("");
  const [sendingReply, setSendingReply] = useState(false);
  const [uploadingAtt, setUploadingAtt] = useState(false);
  const [attBusyId, setAttBusyId] = useState(null);
  const [aiBusy, setAiBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [form, setForm] = useState({ asn: "", category: "BGP / Peering", priority: "normal", subject: "", message: "" });
  const [staffList, setStaffList] = useState([]);
  const [assignBusy, setAssignBusy] = useState(false);
  const [commModal, setCommModal] = useState(null);
  const [commBusy, setCommBusy] = useState(false);
  const msgEndRef = useRef(null);
  const msgContainerRef = useRef(null);
  const isStaff = me?.role === "admin" || me?.role === "staff" || me?.role === "superadmin";

  const loadTickets = () => apiGet("/tickets").then((d) => setTickets(d.items || [])).catch(() => {});
  const loadThread = (id) => apiGet(`/tickets/${id}/messages`).then(setThread).catch(() => {});

  useEffect(() => {
    loadTickets();
    if (isStaff) {
      apiGet("/tickets/staff-list").then((d) => setStaffList(d.items || [])).catch(() => {});
    }
    const timer = setInterval(() => {
      if (!document.hidden) loadTickets();
    }, 8000);
    return () => clearInterval(timer);
  }, [isStaff]);

  useEffect(() => {
    if (!selectedId) return undefined;
    loadThread(selectedId);
    const timer = setInterval(() => {
      if (!document.hidden) loadThread(selectedId);
    }, 4000);
    return () => clearInterval(timer);
  }, [selectedId]);

  // Auto-scroll message list to bottom when thread or new messages arrive
  useEffect(() => {
    if (msgContainerRef.current) {
      msgContainerRef.current.scrollTop = msgContainerRef.current.scrollHeight;
    } else if (msgEndRef.current) {
      msgEndRef.current.scrollIntoView({ behavior: "smooth" });
    }
  }, [selectedId, thread?.messages?.length]);

  const openNewModal = () => {
    const defaultAsn = me?.active_asn
      ? String(me.active_asn)
      : (Array.isArray(me?.asns) && me.asns.length > 0 ? String(me.asns[0]) : "");
    setForm({
      asn: defaultAsn,
      category: "BGP / Peering",
      priority: "normal",
      subject: "",
      message: "",
    });
    setShowNew(true);
  };

  const create = async (e) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await apiSend("/tickets", "POST", {
        ...form,
        asn: form.asn ? Number(form.asn) : null,
      });
      setShowNew(false);
      setForm({ asn: "", category: "BGP / Peering", priority: "normal", subject: "", message: "" });
      toast({ icon: "success", title: "Ticket Opened", text: `Ticket #${res.id} created.` });
      await loadTickets();
      setSelectedId(res.id);
    } catch (ex) {
      swal({ icon: "error", title: "Could Not Open Ticket", text: ex.message });
    } finally {
      setCreating(false);
    }
  };

  const sendReply = async (e) => {
    e.preventDefault();
    if (!replyText.trim() || !selectedId || sendingReply) return;
    setSendingReply(true);
    try {
      await apiSend(`/tickets/${selectedId}/messages`, "POST", { body: replyText.trim() });
      setReplyText("");
      await loadThread(selectedId);
      loadTickets();
    } catch (ex) {
      swal({ icon: "error", title: "Send Failed", text: ex.message });
    } finally {
      setSendingReply(false);
    }
  };

  const setStatus = async (status) => {
    if (!selectedId) return;
    await apiSend(`/tickets/${selectedId}/status`, "PUT", { status }).catch(() => {});
    loadThread(selectedId);
    loadTickets();
  };

  const assignTicketAction = async (action, extra = {}) => {
    if (!selectedId || assignBusy) return;
    setAssignBusy(true);
    try {
      const res = await apiSend(`/tickets/${selectedId}/assign`, "POST", { action, ...extra });
      toast({ icon: "success", title: "Ticket Assignment Updated", text: res?.note || "Updated." });
      await loadThread(selectedId);
      loadTickets();
    } catch (ex) {
      toast({ icon: "error", title: "Assignment Failed", text: ex.message });
    } finally {
      setAssignBusy(false);
    }
  };

  const deleteTicket = async () => {
    if (!selectedId) return;
    const ok = await swal({
      icon: "warning",
      title: `Delete Ticket #${selectedId}?`,
      text: "This permanently deletes the ticket, messages, and attachments (recorded in audit log).",
      confirmText: "Delete Permanently",
      cancelText: "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/tickets/${selectedId}`, "DELETE");
      toast({ icon: "success", title: "Ticket Deleted", text: `Ticket #${selectedId} removed.` });
      setSelectedId(null);
      setThread(null);
      await loadTickets();
    } catch (ex) {
      toast({ icon: "error", title: "Delete Failed", text: ex.message });
    }
  };

  const submitCommercialAction = async (e) => {
    e.preventDefault();
    if (!selectedId || !commModal || commBusy) return;
    setCommBusy(true);
    try {
      const res = await apiSend(`/tickets/${selectedId}/commercial-action`, "POST", {
        kind: commModal.kind,
        title: commModal.title,
        amount_major: commModal.amount_major,
        currency: commModal.currency || "EUR",
        tax_rate_bps: Math.round(Number(commModal.tax_pct || 0) * 100),
        due_days: Number(commModal.due_days || 14),
        billing_cycle: commModal.billing_cycle || "monthly",
        note: commModal.note || "",
        set_awaiting_payment: Boolean(commModal.set_awaiting_payment),
      });
      toast({
        icon: "success",
        title: commModal.kind === "invoice" ? `Invoice ${res.invoice_number} Sent` : `Quote ${res.quote_number} Sent`,
        text: `Posted to ticket chat & emailed to participant (${res.total_formatted}).`,
      });
      setCommModal(null);
      await loadThread(selectedId);
      loadTickets();
    } catch (ex) {
      toast({ icon: "error", title: "Commercial Action Failed", text: ex.message });
    } finally {
      setCommBusy(false);
    }
  };

  const fetchAttachmentBlob = async (att, mode = "preview") => {
    if (!att?.id) return;
    setAttBusyId(att.id);
    try {
      const res = await fetch(`/api/v1/tickets/attachments/${att.id}`, {
        headers: { Authorization: `Bearer ${getAuthToken()}` },
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData.detail || `HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const blobUrl = URL.createObjectURL(blob);
      if (mode === "preview") {
        const win = window.open(blobUrl, "_blank", "noopener,noreferrer");
        if (!win) {
          const a = document.createElement("a");
          a.href = blobUrl;
          a.download = att.original_filename || `attachment-${att.id}`;
          document.body.appendChild(a);
          a.click();
          document.body.removeChild(a);
        }
      } else {
        const a = document.createElement("a");
        a.href = blobUrl;
        a.download = att.original_filename || `attachment-${att.id}`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
      }
      setTimeout(() => URL.revokeObjectURL(blobUrl), 60000);
    } catch (ex) {
      swal({ icon: "error", title: "Attachment Error", text: ex.message });
    } finally {
      setAttBusyId(null);
    }
  };

  const uploadAttachment = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file || !selectedId || uploadingAtt) return;
    setUploadingAtt(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`/api/v1/tickets/${selectedId}/attachments`, {
        method: "POST",
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd,
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.detail || `Upload failed (HTTP ${res.status})`);
      toast({
        icon: "success",
        title: "Attachment Uploaded",
        text: data.attachment?.original_filename || file.name,
      });
      await loadThread(selectedId);
    } catch (ex) {
      swal({ icon: "error", title: "Attachment Upload Failed", text: ex.message });
    } finally {
      setUploadingAtt(false);
    }
  };

  const runAiAssist = async () => {
    if (!selectedId || aiBusy) return;
    setAiBusy(true);
    try {
      const res = await apiSend("/admin/ai/ticket-assist", "POST", {
        ticket_id: selectedId,
        auto_reply: false,
      });
      const drafted = (res?.content || "").trim();
      if (drafted) {
        setReplyText(drafted);
        toast({
          icon: "success",
          title: "AI NOC Draft Ready",
          text: res.agent ? `Drafted by ${res.agent}. Review before sending.` : "AI NOC draft inserted into reply box.",
        });
      } else {
        toast({ icon: "info", title: "AI NOC Assist", text: "AI agent returned an empty draft." });
      }
    } catch (ex) {
      toast({
        icon: "warning",
        title: "AI NOC Assist",
        text: ex.message || "No enabled AI agent configured yet. Add one in AI Management.",
      });
    } finally {
      setAiBusy(false);
    }
  };

  const filteredTickets = useMemo(() => {
    const ql = ticketSearch.trim().toLowerCase();
    if (!ql) return tickets;
    return tickets.filter((tk) =>
      `#${tk.id || ""}`.includes(ql) ||
      String(tk.id || "").includes(ql) ||
      `as${tk.asn || ""}`.includes(ql) ||
      String(tk.asn || "").includes(ql) ||
      String(tk.subject || "").toLowerCase().includes(ql) ||
      String(tk.category || "").toLowerCase().includes(ql) ||
      String(tk.user_name || "").toLowerCase().includes(ql) ||
      String(tk.user_email || "").toLowerCase().includes(ql) ||
      String(tk.status || "").toLowerCase().includes(ql) ||
      String(tk.priority || "").toLowerCase().includes(ql)
    );
  }, [tickets, ticketSearch]);

  const pagedTickets = useMemo(() => {
    const start = (ticketPage - 1) * ticketPageSize;
    return filteredTickets.slice(start, start + ticketPageSize);
  }, [filteredTickets, ticketPage, ticketPageSize]);

  return (
    <div className="space-y-5 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900">{t("tickets.title")}</h1>
          <p className="text-xs text-slate-500 mt-0.5">{t("tickets.sub")}</p>
        </div>
        <button type="button" onClick={openNewModal} className="inline-flex items-center gap-1.5 rounded-md bg-sky-600 px-3.5 py-2 font-semibold text-white hover:bg-sky-700">
          <Plus className="h-4 w-4" /> {t("tickets.new")}
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Left: Ticket List */}
        <div className="rounded-xl border border-slate-200 bg-white overflow-hidden flex flex-col">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-2.5 font-bold text-slate-800">
            {t("Tickets")} ({tickets.length})
          </div>
          <div className="border-b border-slate-200 px-3">
            <PaginationBar
              compact
              total={filteredTickets.length}
              page={ticketPage}
              pageSize={ticketPageSize}
              onPageChange={setTicketPage}
              onPageSizeChange={setTicketPageSize}
              search={ticketSearch}
              onSearchChange={setTicketSearch}
              searchPlaceholder="Search tickets, ASN, subject..."
            />
          </div>
          <div className="divide-y divide-slate-100 max-h-[540px] overflow-y-auto flex-1">
            {pagedTickets.length === 0 ? (
              <div className="p-8 text-center text-slate-500">
                {tickets.length === 0 ? t("tickets.empty") : t("No tickets match your search filter.")}
              </div>
            ) : (
              pagedTickets.map((tk) => {
                const pr = priorityBadge(tk.priority);
                return (
                  <button
                    key={tk.id}
                    type="button"
                    onClick={() => setSelectedId(tk.id)}
                    className={`w-full text-left px-4 py-3 transition-colors ${selectedId === tk.id ? "bg-sky-50" : "hover:bg-slate-50"}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-slate-900" data-no-translate="1">#{tk.id} {tk.asn ? `· AS${tk.asn}` : ""}</span>
                      <div className="flex items-center gap-1">
                        {tk.priority && tk.priority !== "normal" && (
                          <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${pr.cls}`}>{pr.label}</span>
                        )}
                        <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${statusBadge(tk.status).cls}`}>
                          {statusBadge(tk.status).label}
                        </span>
                      </div>
                    </div>
                    <div className="font-semibold text-slate-800 truncate mt-1">{tk.subject}</div>
                    <div className="text-[11px] text-slate-500 mt-0.5 flex flex-wrap items-center gap-1">
                      <span>{tk.category} · {tk.user_name}</span>
                      {tk.assigned_to_name && (
                        <span className="rounded bg-indigo-50 px-1.5 py-0.5 text-[10px] font-semibold text-indigo-700">
                          {tk.assigned_to_name}{Array.isArray(tk.assignees) && tk.assignees.length > 1 ? ` +${tk.assignees.length - 1}` : ""}
                        </span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right: Live Chat Window */}
        <div className="lg:col-span-2 rounded-xl border border-slate-200 bg-white flex flex-col min-h-[480px]">
          {!thread ? (
            <div className="flex-1 flex flex-col items-center justify-center text-slate-500 p-8">
              <MessageSquare className="h-8 w-8 text-slate-300 mb-2" />
              <p>Select a ticket on the left or open a new ticket to start live NOC chat.</p>
            </div>
          ) : (
            <>
              <div className="border-b border-slate-200 px-5 py-3 flex flex-wrap items-center justify-between gap-2 bg-slate-50">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-bold text-sm text-slate-900 break-words">#{thread.ticket.id} · {thread.ticket.subject}</span>
                    {thread.ticket.priority && (
                      <span className={`rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${priorityBadge(thread.ticket.priority).cls}`}>
                        {priorityBadge(thread.ticket.priority).label}
                      </span>
                    )}
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono break-all" data-no-translate="1">
                    {thread.ticket.asn ? `AS${thread.ticket.asn} · ` : "General · "}{thread.ticket.category} · {thread.ticket.user_email}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {isStaff ? (
                    <>
                      <select
                        value={thread.ticket.status || "open"}
                        onChange={(e) => setStatus(e.target.value)}
                        aria-label="Ticket Workflow Status"
                        className="h-7 rounded border border-slate-300 bg-white px-2 text-[11px] font-semibold text-slate-800"
                      >
                        {TICKET_STATUSES.map((st) => (
                          <option key={st.id} value={st.id}>{st.label}</option>
                        ))}
                      </select>
                      <button
                        type="button"
                        disabled={assignBusy}
                        onClick={() => assignTicketAction("claim")}
                        className="inline-flex items-center gap-1 rounded border border-indigo-200 bg-indigo-50 px-2 py-1 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        <UserCheck className="h-3 w-3" /> Claim
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setCommModal({
                            kind: "invoice",
                            title: `IXP Service — ${thread.ticket.subject}`,
                            amount_major: "99.00",
                            currency: "EUR",
                            tax_pct: "0",
                            due_days: 14,
                            billing_cycle: "monthly",
                            note: "",
                            set_awaiting_payment: true,
                          })
                        }
                        className="inline-flex items-center gap-1 rounded border border-emerald-200 bg-emerald-50 px-2 py-1 text-[11px] font-semibold text-emerald-700 hover:bg-emerald-100"
                      >
                        <CreditCard className="h-3 w-3" /> Invoice / Quote
                      </button>
                      <button
                        type="button"
                        onClick={deleteTicket}
                        title="Delete Ticket"
                        className="inline-flex items-center gap-1 rounded border border-red-200 bg-red-50 px-2 py-1 text-[11px] font-semibold text-red-700 hover:bg-red-100"
                      >
                        <Trash2 className="h-3 w-3" /> Delete
                      </button>
                    </>
                  ) : thread.ticket.status !== "closed" ? (
                    <button type="button" onClick={() => setStatus("closed")} className="rounded border border-slate-300 bg-white px-2.5 py-1 font-semibold text-slate-700 hover:bg-slate-50">Close Ticket</button>
                  ) : (
                    <button type="button" onClick={() => setStatus("open")} className="rounded border border-emerald-300 bg-emerald-50 px-2.5 py-1 font-semibold text-emerald-700">Reopen</button>
                  )}
                </div>
              </div>

              {/* Staff Multi-Assignee & Reassign Coordination Bar */}
              {isStaff && (
                <div className="border-b border-slate-200 bg-slate-50/70 px-5 py-2 flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                    <span className="inline-flex items-center gap-1 font-semibold text-slate-600">
                      <Users className="h-3.5 w-3.5 text-indigo-600" /> Assigned:
                    </span>
                    {Array.isArray(thread.ticket.assignees) && thread.ticket.assignees.length > 0 ? (
                      thread.ticket.assignees.map((ag) => (
                        <span key={`${ag.id}-${ag.name}`} className="inline-flex items-center gap-1 rounded-full border border-indigo-200 bg-white px-2 py-0.5 font-semibold text-indigo-800">
                          {ag.name}
                          <button
                            type="button"
                            onClick={() => assignTicketAction("remove_collaborator", { user_id: ag.id, staff_name: ag.name })}
                            className="text-slate-400 hover:text-red-600"
                            title="Remove co-assignee"
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </span>
                      ))
                    ) : (
                      <span className="text-slate-400">Unassigned</span>
                    )}
                  </div>
                  {staffList.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const uid = Number(e.target.value);
                          e.target.value = "";
                          if (uid) assignTicketAction("reassign", { user_id: uid });
                        }}
                        className="h-7 rounded border border-slate-200 bg-white px-2 text-[11px] text-slate-700"
                      >
                        <option value="">Reassign to...</option>
                        {staffList.map((st) => (
                          <option key={st.id} value={st.id}>{st.full_name} ({st.role})</option>
                        ))}
                      </select>
                      <select
                        defaultValue=""
                        onChange={(e) => {
                          const uid = Number(e.target.value);
                          e.target.value = "";
                          if (uid) assignTicketAction("add_collaborator", { user_id: uid });
                        }}
                        className="h-7 rounded border border-slate-200 bg-white px-2 text-[11px] text-slate-700"
                      >
                        <option value="">+ Add Co-Assignee...</option>
                        {staffList.map((st) => (
                          <option key={st.id} value={st.id}>{st.full_name} ({st.role})</option>
                        ))}
                      </select>
                    </div>
                  )}
                </div>
              )}

              <div ref={msgContainerRef} className="flex-1 overflow-y-auto p-5 space-y-3 max-h-[380px]">
                {thread.messages.map((m) => {
                  const isNoc = m.sender_role === "admin" || m.sender_role === "staff";
                  return (
                    <div key={m.id} className={`flex flex-col ${isNoc ? "items-end" : "items-start"}`}>
                      <div className={`max-w-[88%] sm:max-w-[82%] min-w-0 rounded-xl px-4 py-2.5 ${isNoc ? "bg-sky-600 text-white" : "bg-slate-100 text-slate-900"}`}>
                        <div data-no-translate="1" className={`text-[10px] font-semibold mb-1 break-words ${isNoc ? "text-sky-100" : "text-slate-500"}`}>
                          {m.sender_name} ({(m.sender_role || "member").toUpperCase()}) · {(m.created_at || "").slice(11, 19)} UTC
                        </div>
                        <div className="whitespace-pre-wrap break-words leading-relaxed">{m.body}</div>
                      </div>
                    </div>
                  );
                })}
                <div ref={msgEndRef} />
              </div>

              {Array.isArray(thread.attachments) && thread.attachments.length > 0 && (
                <div className="border-t border-slate-200 bg-slate-50 px-4 py-2.5 space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-bold text-slate-700">
                    <Paperclip className="h-3.5 w-3.5 text-sky-600" />
                    <span>Attachments ({thread.attachments.length})</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {thread.attachments.map((att) => {
                      const isPdf = (att.mime_type || "").toLowerCase() === "application/pdf";
                      const busy = attBusyId === att.id;
                      return (
                        <div
                          key={att.id}
                          className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] max-w-full"
                        >
                          {isPdf ? (
                            <FileText className="h-3.5 w-3.5 text-red-600 shrink-0" />
                          ) : (
                            <ImageIcon className="h-3.5 w-3.5 text-sky-600 shrink-0" />
                          )}
                          <div className="min-w-0 max-w-[190px]">
                            <div className="font-semibold text-slate-800 truncate" title={att.original_filename} data-no-translate="1">
                              {att.original_filename}
                            </div>
                            <div className="text-[10px] text-slate-500 truncate">
                              {formatBytes(att.size_bytes)}{att.uploader_name ? ` · ${att.uploader_name}` : ""}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0 pl-1 border-l border-slate-200">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => fetchAttachmentBlob(att, "preview")}
                              title="Preview attachment"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-semibold text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                            >
                              {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Eye className="h-3 w-3" />}
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => fetchAttachmentBlob(att, "download")}
                              title="Download attachment"
                              className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-[10px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                            >
                              <Download className="h-3 w-3" />
                              <span>Download</span>
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {thread.ticket.status !== "closed" ? (
                <form onSubmit={sendReply} className="border-t border-slate-200 p-3 space-y-2">
                  <div className="flex flex-wrap items-end gap-2">
                    <textarea
                      rows={replyText.includes("\n") || replyText.length > 110 ? 3 : 1}
                      value={replyText}
                      onChange={(e) => setReplyText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey && !replyText.includes("\n")) {
                          e.preventDefault();
                          sendReply(e);
                        }
                      }}
                      disabled={sendingReply}
                      placeholder="Type a live reply..."
                      className="flex-1 min-w-[200px] min-h-[40px] rounded-lg border border-slate-200 px-3 py-2 resize-y leading-relaxed"
                    />
                    <div className="flex flex-wrap items-center gap-1.5">
                      <label
                        title="Attach Image (PNG/JPG/WEBP) or PDF"
                        className={`inline-flex h-10 cursor-pointer items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-50 px-3 font-semibold text-slate-700 hover:bg-slate-100 transition-colors ${
                          uploadingAtt ? "opacity-60 pointer-events-none" : ""
                        }`}
                      >
                        {uploadingAtt ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Paperclip className="h-3.5 w-3.5" />}
                        <span className="hidden sm:inline">{uploadingAtt ? "Uploading..." : "Attach Image / PDF"}</span>
                        <input
                          type="file"
                          accept="image/png,image/jpeg,image/webp,application/pdf"
                          className="hidden"
                          disabled={uploadingAtt}
                          onChange={uploadAttachment}
                        />
                      </label>
                      {isStaff && (
                        <button
                          type="button"
                          onClick={runAiAssist}
                          disabled={aiBusy || sendingReply}
                          title="Draft an AI NOC response into the reply box"
                          className="inline-flex h-10 items-center gap-1.5 rounded-lg border border-indigo-200 bg-indigo-50 px-3 font-semibold text-indigo-700 hover:bg-indigo-100 disabled:opacity-50 transition-colors"
                        >
                          {aiBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                          <span>{aiBusy ? "Drafting..." : "AI NOC Assist"}</span>
                        </button>
                      )}
                      <button
                        type="submit"
                        disabled={sendingReply || !replyText.trim()}
                        className="inline-flex h-10 items-center gap-1.5 rounded-lg bg-sky-600 px-4 font-semibold text-white hover:bg-sky-700 disabled:opacity-50"
                      >
                        <Send className="h-3.5 w-3.5" /> {sendingReply ? "Sending..." : "Send"}
                      </button>
                    </div>
                  </div>
                </form>
              ) : (
                <div className="border-t border-slate-200 bg-slate-50 px-4 py-3 text-center text-slate-500">
                  This ticket is closed. Reopen it to send additional replies.
                </div>
              )}
            </>
          )}
        </div>
      </div>

      {/* New Ticket Modal */}
      {showNew && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <form onSubmit={create} className="w-full max-w-lg rounded-xl border border-slate-200 bg-white p-6 space-y-4 shadow-xl">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 className="text-sm font-bold text-slate-900">Open Support Ticket</h3>
              <button type="button" onClick={() => setShowNew(false)}><X className="h-4 w-4 text-slate-400" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Select ASN</label>
                {me?.asns?.length > 0 ? (
                  <select value={form.asn} onChange={(e) => setForm({ ...form, asn: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono">
                    <option value="">General / No ASN</option>
                    {me.asns.map((a) => <option key={a} value={String(a)}>AS{a}</option>)}
                  </select>
                ) : (
                  <input type="number" value={form.asn} onChange={(e) => setForm({ ...form, asn: e.target.value })} placeholder="General / No ASN" className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono" />
                )}
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Category</label>
                <select value={form.category} onChange={(e) => setForm({ ...form, category: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-2.5">
                  {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Priority</label>
                <select value={form.priority} onChange={(e) => setForm({ ...form, priority: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-2.5">
                  <option value="normal">Normal</option>
                  <option value="high">High</option>
                  <option value="urgent">Urgent</option>
                </select>
              </div>
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Subject *</label>
              <input required value={form.subject} onChange={(e) => setForm({ ...form, subject: e.target.value })} className="w-full h-9 rounded-md border border-slate-200 px-3" />
            </div>
            <div>
              <label className="block font-semibold text-slate-700 mb-1">Message *</label>
              <textarea required rows={4} value={form.message} onChange={(e) => setForm({ ...form, message: e.target.value })} className="w-full rounded-md border border-slate-200 p-3" />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowNew(false)} className="rounded-md border border-slate-200 px-4 py-2 font-semibold">{t("btn.cancel")}</button>
              <button type="submit" disabled={creating} className="rounded-md bg-sky-600 px-4 py-2 font-semibold text-white hover:bg-sky-700 disabled:opacity-50">
                {creating ? "Opening..." : "Open Ticket"}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* In-Ticket Commercial Action Modal (Invoice or Custom Quote Link) */}
      {commModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <form onSubmit={submitCommercialAction} className="w-full max-w-lg rounded-xl bg-white p-6 shadow-2xl space-y-4 text-xs">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-bold text-slate-900">Create Invoice or Custom Quote in Ticket #{selectedId}</h2>
              <button type="button" onClick={() => setCommModal(null)} className="text-slate-400 hover:text-slate-700"><X className="h-4 w-4" /></button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Action Type</label>
                <select value={commModal.kind} onChange={(e) => setCommModal((p) => ({ ...p, kind: e.target.value }))} className="w-full h-9 rounded-md border border-slate-200 px-2.5">
                  <option value="invoice">Issue Invoice &amp; Payment Link</option>
                  <option value="quote">Send Custom Quote Link</option>
                </select>
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Currency</label>
                <select value={commModal.currency} onChange={(e) => setCommModal((p) => ({ ...p, currency: e.target.value }))} className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono">
                  <option value="EUR">EUR</option>
                  <option value="USD">USD</option>
                  <option value="TRY">TRY</option>
                  <option value="GBP">GBP</option>
                </select>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Service / Package Title *</label>
                <input required value={commModal.title} onChange={(e) => setCommModal((p) => ({ ...p, title: e.target.value }))} className="w-full h-9 rounded-md border border-slate-200 px-3" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Net Amount *</label>
                <input required value={commModal.amount_major} onChange={(e) => setCommModal((p) => ({ ...p, amount_major: e.target.value }))} placeholder="99.00" className="w-full h-9 rounded-md border border-slate-200 px-3 font-mono" />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Tax (%)</label>
                  <input value={commModal.tax_pct} onChange={(e) => setCommModal((p) => ({ ...p, tax_pct: e.target.value }))} className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono" />
                </div>
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">Due / Valid Days</label>
                  <input type="number" min={1} max={180} value={commModal.due_days} onChange={(e) => setCommModal((p) => ({ ...p, due_days: Number(e.target.value) }))} className="w-full h-9 rounded-md border border-slate-200 px-2.5 font-mono" />
                </div>
              </div>
              <div className="sm:col-span-2">
                <label className="block font-semibold text-slate-700 mb-1">Note (optional)</label>
                <textarea rows={2} value={commModal.note} onChange={(e) => setCommModal((p) => ({ ...p, note: e.target.value }))} placeholder="Payment instructions or commercial terms..." className="w-full rounded-md border border-slate-200 p-2.5" />
              </div>
            </div>
            {commModal.kind === "invoice" && (
              <label className="flex items-center gap-2 text-slate-700 cursor-pointer">
                <input type="checkbox" checked={Boolean(commModal.set_awaiting_payment)} onChange={(e) => setCommModal((p) => ({ ...p, set_awaiting_payment: e.target.checked }))} className="rounded border-slate-300" />
                <span>Automatically set ticket status to Awaiting Payment</span>
              </label>
            )}
            <div className="flex justify-end gap-2 pt-1">
              <button type="button" onClick={() => setCommModal(null)} className="rounded-md border border-slate-200 px-4 py-2 font-semibold">{t("btn.cancel")}</button>
              <button type="submit" disabled={commBusy} className="rounded-md bg-emerald-700 px-4 py-2 font-semibold text-white hover:bg-emerald-800 disabled:opacity-50">
                {commBusy ? "Sending..." : commModal.kind === "invoice" ? "Issue Invoice & Post Link" : "Send Quote & Post Link"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
