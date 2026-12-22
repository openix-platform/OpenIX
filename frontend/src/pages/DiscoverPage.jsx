import React, { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Check,
  Compass,
  ExternalLink,
  Info,
  Megaphone,
  Play,
  Plus,
  Search,
  Share2,
  Trash2,
  User,
  UserCheck,
  UserMinus,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import MemberBadges from "../components/MemberBadges";
import MediaViewerModal from "../components/MediaViewerModal";
import StoryViewerModal from "../components/StoryViewerModal";
import PostComposerModal from "../components/PostComposerModal";

export default function DiscoverPage() {
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const { swal, toast } = useAlerts();
  const [params, setParams] = useSearchParams();

  const initialTab = params.get("tab") || "all";
  const [tab, setTab] = useState(initialTab); // all | announcement | info | friends
  const [q, setQ] = useState("");
  const [posts, setPosts] = useState([]);
  const [loadingPosts, setLoadingPosts] = useState(true);

  const [storyGroups, setStoryGroups] = useState([]);
  const [activeStoryGroupIdx, setActiveStoryGroupIdx] = useState(null);

  const [friendsData, setFriendsData] = useState({ accepted: [], incoming: [], outgoing: [] });
  const [membersList, setMembersList] = useState([]);
  const [memberSearch, setMemberSearch] = useState("");

  const [composerMode, setComposerMode] = useState(null); // null | "post" | "story"
  const [mediaItem, setMediaItem] = useState(null);

  const loadPosts = (typeFilter = tab, search = q) => {
    if (typeFilter === "friends") return;
    setLoadingPosts(true);
    const qs = new URLSearchParams();
    if (typeFilter === "announcement" || typeFilter === "info") qs.set("type", typeFilter);
    if (search.trim()) qs.set("q", search.trim());
    apiGet(`/community/discover?${qs.toString()}`)
      .then((d) => setPosts(d.items || []))
      .catch(() => setPosts([]))
      .finally(() => setLoadingPosts(false));
  };

  const loadStories = () =>
    apiGet("/community/stories")
      .then((d) => setStoryGroups(d.groups || []))
      .catch(() => setStoryGroups([]));

  const loadFriends = () => {
    apiGet("/community/friends")
      .then((d) => setFriendsData(d || { accepted: [], incoming: [], outgoing: [] }))
      .catch(() => {});
    const qs = memberSearch.trim() ? `?q=${encodeURIComponent(memberSearch.trim())}` : "";
    apiGet(`/community/members${qs}`)
      .then((d) => setMembersList(d.items || []))
      .catch(() => setMembersList([]));
  };

  useEffect(() => {
    loadStories();
    loadFriends();
  }, []);

  useEffect(() => {
    if (tab === "friends") loadFriends();
    else loadPosts(tab, q);
  }, [tab]);

  const changeTab = (next) => {
    setTab(next);
    setParams(next === "all" ? {} : { tab: next });
  };

  const deletePost = async (post) => {
    const ok = await swal({
      icon: "warning",
      title: isTr ? "Paylaşım silinsin mi?" : "Delete this post?",
      text: post.title,
      confirmText: isTr ? "Sil" : "Delete",
      cancelText: isTr ? "İptal" : "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/community/posts/${post.id}`, "DELETE");
      setPosts((list) => list.filter((x) => x.id !== post.id));
      toast({ icon: "success", title: isTr ? "Paylaşım Silindi" : "Post Deleted" });
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const copyPostLink = (slug) => {
    try {
      navigator.clipboard.writeText(`${window.location.origin}/post/${slug}`);
      toast({ icon: "success", title: isTr ? "Bağlantı Kopyalandı" : "Post URL Copied" });
    } catch { /* ignore */ }
  };

  const markStoryViewed = (storyId) => {
    apiSend(`/community/stories/${storyId}/view`, "POST", {}).catch(() => {});
    setStoryGroups((groups) =>
      groups.map((g) => {
        const stories = g.stories.map((s) => (s.id === storyId ? { ...s, seen: true } : s));
        return {
          ...g,
          stories,
          has_unseen: g.is_self ? false : stories.some((s) => !s.seen),
        };
      })
    );
  };

  const deleteStory = async (storyId) => {
    const ok = await swal({
      icon: "warning",
      title: isTr ? "Story silinsin mi?" : "Delete this story?",
      confirmText: isTr ? "Sil" : "Delete",
      cancelText: isTr ? "İptal" : "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/community/stories/${storyId}`, "DELETE");
      setActiveStoryGroupIdx(null);
      await loadStories();
      toast({ icon: "success", title: isTr ? "Story Silindi" : "Story Deleted" });
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const sendFriendRequest = async (targetUserId) => {
    try {
      await apiSend("/community/friends/request", "POST", { target_user_id: targetUserId });
      toast({ icon: "success", title: isTr ? "Arkadaşlık İsteği Gönderildi" : "Friend Request Sent" });
      loadFriends();
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const respondFriend = async (fid, action) => {
    try {
      await apiSend(`/community/friends/${fid}/respond`, "POST", { action });
      toast({
        icon: "success",
        title: action === "accept"
          ? (isTr ? "Arkadaşlık Kabul Edildi" : "Friend Request Accepted")
          : (isTr ? "İstek Reddedildi" : "Request Declined"),
      });
      loadFriends();
      loadStories();
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const removeFriend = async (fid) => {
    try {
      await apiSend(`/community/friends/${fid}`, "DELETE");
      toast({ icon: "success", title: isTr ? "Bağlantı Kaldırıldı" : "Connection Removed" });
      loadFriends();
      loadStories();
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const incomingCount = friendsData.incoming?.length || 0;

  return (
    <div className="space-y-5 text-xs">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
            <Compass className="h-5 w-5 text-emerald-700" />
            {isTr ? "Keşfet" : "Discover"}
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            {isTr
              ? "Ağ duyuruları, bilgilendirme paylaşımları, üye bağlantıları ve 24 saatlik Story'ler."
              : "Network announcements, info updates, member friendships, and 24-hour Stories."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setComposerMode("story")}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3.5 py-2 font-semibold text-slate-700 hover:bg-slate-50"
          >
            <Plus className="h-3.5 w-3.5 text-emerald-700" />
            {isTr ? "Story Ekle" : "Add Story"}
          </button>
          <button
            type="button"
            onClick={() => setComposerMode("post")}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3.5 py-2 font-semibold text-white"
          >
            <Megaphone className="h-3.5 w-3.5" />
            {isTr ? "Yeni Paylaşım" : "New Post"}
          </button>
        </div>
      </div>

      {/* Instagram-style 24h Stories Ring Bar */}
      <section className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
        <div className="flex items-center gap-4 overflow-x-auto pb-1">
          <button
            type="button"
            onClick={() => setComposerMode("story")}
            className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
          >
            <div className="h-14 w-14 rounded-full border-2 border-dashed border-emerald-500 bg-emerald-50/70 flex items-center justify-center text-emerald-700 group-hover:bg-emerald-100 transition-colors">
              <Plus className="h-6 w-6" />
            </div>
            <span className="text-[11px] font-semibold text-slate-700 truncate w-full text-center">
              {isTr ? "Story Ekle" : "Your Story"}
            </span>
          </button>

          {storyGroups.map((g, idx) => {
            const a = g.author || {};
            const ringCls = g.has_unseen
              ? "bg-gradient-to-tr from-emerald-500 via-teal-400 to-sky-500 p-[2.5px]"
              : g.is_self
                ? "bg-gradient-to-tr from-emerald-600 to-slate-400 p-[2px]"
                : "bg-slate-300 p-[2px]";
            return (
              <button
                key={a.id || idx}
                type="button"
                onClick={() => setActiveStoryGroupIdx(idx)}
                className="flex flex-col items-center gap-1.5 shrink-0 w-16 group"
              >
                <div className={`h-14 w-14 rounded-full ${ringCls} transition-transform group-hover:scale-105`}>
                  <div className="h-full w-full rounded-full bg-white p-[2px] overflow-hidden">
                    {a.avatar_url ? (
                      <img src={a.avatar_url} alt="" className="h-full w-full rounded-full object-cover" />
                    ) : (
                      <div className="h-full w-full rounded-full bg-slate-100 flex items-center justify-center text-slate-500">
                        <User className="h-5 w-5" />
                      </div>
                    )}
                  </div>
                </div>
                <span className="text-[11px] font-medium text-slate-700 truncate w-full text-center">
                  {g.is_self ? (isTr ? "Sen" : "You") : (a.company_name || a.full_name)}
                </span>
              </button>
            );
          })}

          {storyGroups.length === 0 && (
            <div className="text-xs text-slate-400 pl-2">
              {isTr
                ? "Henüz aktif Story yok. İlk 24 saatlik Story'yi paylaşın veya arkadaşlarınızı ekleyin."
                : "No active 24h stories yet. Share one or connect with fellow member networks."}
            </div>
          )}
        </div>
      </section>

      {/* Filter Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="inline-flex flex-wrap items-center gap-1 rounded-xl border border-slate-200 bg-white p-1">
          {[
            { id: "all", label: isTr ? "Tümü" : "All", Icon: Compass },
            { id: "announcement", label: isTr ? "Duyurular" : "Announcements", Icon: Megaphone },
            { id: "info", label: isTr ? "Bilgilendirme" : "Information", Icon: Info },
            { id: "friends", label: isTr ? "Arkadaşlar" : "Friends", Icon: Users, badge: incomingCount },
          ].map(({ id, label, Icon, badge }) => (
            <button
              key={id}
              type="button"
              onClick={() => changeTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold transition-colors ${
                tab === id
                  ? "bg-emerald-700 text-white"
                  : "text-slate-600 hover:bg-slate-100"
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{label}</span>
              {badge > 0 && (
                <span className="ml-0.5 rounded-full bg-red-600 text-white px-1.5 py-0.2 text-[10px] font-bold">
                  {badge}
                </span>
              )}
            </button>
          ))}
        </div>

        {tab !== "friends" && (
          <form
            onSubmit={(e) => { e.preventDefault(); loadPosts(tab, q); }}
            className="flex items-center gap-1.5"
          >
            <div className="relative">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder={isTr ? "Paylaşımlarda ara..." : "Search posts..."}
                className="h-9 w-52 sm:w-64 rounded-lg border border-slate-200 bg-white pl-8 pr-3 text-xs"
              />
            </div>
            <button type="submit" className="h-9 rounded-lg border border-slate-200 bg-white px-3 font-semibold text-slate-700 hover:bg-slate-50">
              {isTr ? "Ara" : "Search"}
            </button>
          </form>
        )}
      </div>

      {/* FRIENDS MANAGEMENT TAB */}
      {tab === "friends" ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 space-y-4">
            {/* Incoming Requests */}
            {friendsData.incoming?.length > 0 && (
              <div className="rounded-2xl border border-amber-200 bg-amber-50/40 p-4 space-y-3">
                <div className="font-bold text-slate-900">
                  {isTr ? "Gelen Arkadaşlık İstekleri" : "Incoming Friend Requests"} ({friendsData.incoming.length})
                </div>
                <div className="space-y-2">
                  {friendsData.incoming.map((req) => (
                    <div key={req.id} className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3">
                      <Link to={`/u/${req.member.public_slug}`} className="flex items-center gap-2.5 min-w-0">
                        <div className="h-9 w-9 rounded-full bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                          {req.member.avatar_url ? (
                            <img src={req.member.avatar_url} alt="" className="h-full w-full object-cover" />
                          ) : <User className="h-4 w-4 text-slate-400" />}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{req.member.company_name}</div>
                          <div className="text-[11px] font-mono text-slate-500">{req.member.active_asn ? `AS${req.member.active_asn}` : req.member.full_name}</div>
                        </div>
                      </Link>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button type="button" onClick={() => respondFriend(req.id, "accept")} className="inline-flex items-center gap-1 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-3 py-1.5 text-white font-semibold">
                          <Check className="h-3.5 w-3.5" /> {isTr ? "Kabul Et" : "Accept"}
                        </button>
                        <button type="button" onClick={() => respondFriend(req.id, "reject")} className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white hover:bg-red-50 px-2.5 py-1.5 text-slate-600 hover:text-red-600 font-semibold">
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* Accepted Friends */}
            <div className="rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
              <div className="font-bold text-slate-900 flex items-center gap-2">
                <UserCheck className="h-4 w-4 text-emerald-700" />
                {isTr ? "Arkadaşlarım" : "Connected Friends"} ({friendsData.accepted?.length || 0})
              </div>
              {friendsData.accepted?.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {friendsData.accepted.map((fr) => (
                    <div key={fr.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 p-3">
                      <Link to={`/u/${fr.member.public_slug}`} className="flex items-center gap-2.5 min-w-0">
                        <div className="h-9 w-9 rounded-full bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                          {fr.member.avatar_url ? (
                            <img src={fr.member.avatar_url} alt="" className="h-full w-full object-cover" />
                          ) : <User className="h-4 w-4 text-slate-400" />}
                        </div>
                        <div className="min-w-0">
                          <div className="font-bold text-slate-900 truncate">{fr.member.company_name}</div>
                          <div className="text-[11px] font-mono text-emerald-700">{fr.member.active_asn ? `AS${fr.member.active_asn}` : ""}</div>
                        </div>
                      </Link>
                      <button type="button" onClick={() => removeFriend(fr.id)} className="rounded-lg p-1.5 text-slate-400 hover:bg-red-50 hover:text-red-600" title={isTr ? "Arkadaşlıktan Çıkar" : "Remove"}>
                        <UserMinus className="h-4 w-4" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-slate-400 py-4 text-center">
                  {isTr ? "Henüz arkadaş bağlantınız yok. Sağ taraftan üye ekleyebilirsiniz." : "No friends yet. Add fellow members from the directory."}
                </div>
              )}
            </div>
          </div>

          {/* Add Members Directory */}
          <div className="lg:col-span-5 rounded-2xl border border-slate-200 bg-white p-4 space-y-3 shadow-sm">
            <div className="font-bold text-slate-900">{isTr ? "Üye Ağları" : "Member Networks"}</div>
            <form onSubmit={(e) => { e.preventDefault(); loadFriends(); }} className="flex gap-2">
              <input
                value={memberSearch}
                onChange={(e) => setMemberSearch(e.target.value)}
                placeholder={isTr ? "Firma adı veya ASN ara..." : "Search company or ASN..."}
                className="flex-1 h-8 rounded-lg border border-slate-200 px-2.5"
              />
              <button type="submit" className="h-8 rounded-lg bg-slate-900 text-white px-3 font-semibold">
                {isTr ? "Ara" : "Search"}
              </button>
            </form>
            <div className="space-y-2 max-h-[420px] overflow-y-auto pr-1">
              {membersList.map((m) => (
                <div key={m.id} className="flex items-center justify-between gap-2 rounded-xl border border-slate-100 bg-slate-50/60 p-2.5">
                  <Link to={`/u/${m.public_slug}`} className="flex items-center gap-2 min-w-0">
                    <div className="h-8 w-8 rounded-full bg-white border border-slate-200 overflow-hidden flex items-center justify-center shrink-0">
                      {m.avatar_url ? <img src={m.avatar_url} alt="" className="h-full w-full object-cover" /> : <User className="h-4 w-4 text-slate-400" />}
                    </div>
                    <div className="min-w-0">
                      <div className="font-semibold text-slate-900 truncate">{m.company_name || m.full_name}</div>
                      <div className="text-[10px] font-mono text-slate-500">{m.active_asn ? `AS${m.active_asn}` : "Member"}</div>
                    </div>
                  </Link>
                  {m.friendship_status === "accepted" ? (
                    <span className="rounded-md bg-emerald-50 border border-emerald-200 px-2 py-1 text-[10px] font-bold text-emerald-700">
                      {isTr ? "Arkadaş" : "Friends"}
                    </span>
                  ) : m.friendship_status === "pending_sent" ? (
                    <span className="rounded-md bg-slate-100 border border-slate-200 px-2 py-1 text-[10px] font-semibold text-slate-600">
                      {isTr ? "Bekliyor" : "Pending"}
                    </span>
                  ) : m.friendship_status === "pending_received" ? (
                    <button type="button" onClick={() => respondFriend(m.friendship_id, "accept")} className="rounded-md bg-emerald-700 px-2 py-1 text-[10px] font-bold text-white">
                      {isTr ? "Kabul Et" : "Accept"}
                    </button>
                  ) : (
                    <button type="button" onClick={() => sendFriendRequest(m.id)} className="inline-flex items-center gap-1 rounded-md bg-slate-900 hover:bg-emerald-700 px-2.5 py-1 text-[10px] font-semibold text-white transition-colors">
                      <UserPlus className="h-3 w-3" /> {isTr ? "Ekle" : "Add"}
                    </button>
                  )}
                </div>
              ))}
              {membersList.length === 0 && (
                <div className="text-center text-slate-400 py-6">{isTr ? "Başka üye bulunamadı." : "No other members found."}</div>
              )}
            </div>
          </div>
        </div>
      ) : (
        /* DISCOVER POSTS FEED */
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {loadingPosts ? (
            <div className="lg:col-span-2 py-12 text-center text-slate-400">
              {isTr ? "Paylaşımlar yükleniyor..." : "Loading discover feed..."}
            </div>
          ) : posts.length === 0 ? (
            <div className="lg:col-span-2 rounded-2xl border border-slate-200 bg-white py-14 text-center space-y-2">
              <Compass className="h-8 w-8 text-slate-300 mx-auto" />
              <div className="font-bold text-slate-700">
                {isTr ? "Henüz herkese açık paylaşım yok" : "No public posts yet"}
              </div>
              <p className="text-slate-400">
                {isTr ? "İlk duyuru veya bilgilendirme kartını yayınlayın." : "Publish the first announcement or info card."}
              </p>
            </div>
          ) : (
            posts.map((post) => {
              const isAnn = post.card_type === "announcement";
              const a = post.author || {};
              const isVid = post.media_type === "video" || /\.(mp4|webm)(\?|$)/i.test(post.media_url || "");
              const isGif = post.media_type === "gif" || /\.gif(\?|$)/i.test(post.media_url || "");
              return (
                <article
                  key={post.id}
                  className="rounded-2xl border border-slate-200 bg-white overflow-hidden shadow-sm flex flex-col"
                >
                  {/* Card Header */}
                  <div className="px-4 pt-4 pb-2.5 flex items-center justify-between gap-3">
                    <Link to={`/u/${a.public_slug || ""}`} className="flex items-center gap-2.5 min-w-0">
                      <div className="h-9 w-9 rounded-full border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                        {a.avatar_url ? (
                          <img src={a.avatar_url} alt="" className="h-full w-full object-cover" />
                        ) : <User className="h-4 w-4 text-slate-400" />}
                      </div>
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="font-bold text-slate-900 truncate">{a.company_name || a.full_name}</span>
                          {a.is_manrs_member && <MemberBadges isManrs size="xs" />}
                        </div>
                        <div className="text-[11px] font-mono text-slate-500">
                          {a.active_asn ? `AS${a.active_asn} · ` : ""}
                          {String(post.created_at || "").slice(0, 16).replace("T", " ")}
                        </div>
                      </div>
                    </Link>

                    <span className={`shrink-0 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide ${
                      isAnn
                        ? "border-amber-200 bg-amber-50 text-amber-800"
                        : "border-sky-200 bg-sky-50 text-sky-800"
                    }`}>
                      {isAnn ? <Megaphone className="h-3 w-3" /> : <Info className="h-3 w-3" />}
                      {isAnn ? (isTr ? "Duyuru" : "Announcement") : (isTr ? "Bilgilendirme" : "Information")}
                    </span>
                  </div>

                  {/* Body */}
                  <div className="px-4 pb-3 space-y-1.5 flex-1">
                    <Link to={`/post/${post.slug}`} className="block text-sm font-bold text-slate-900 hover:text-emerald-700 transition-colors">
                      {post.title}
                    </Link>
                    <p className="text-xs text-slate-600 leading-relaxed whitespace-pre-line line-clamp-5">
                      {post.body}
                    </p>
                  </div>

                  {/* Media preview opening custom viewer */}
                  {post.media_url && (
                    <button
                      type="button"
                      onClick={() =>
                        setMediaItem({
                          media_url: post.media_url,
                          media_type: post.media_type,
                          title: post.title,
                          subtitle: `${a.company_name || a.full_name}${a.active_asn ? ` (AS${a.active_asn})` : ""}`,
                        })
                      }
                      className="relative w-full h-56 bg-slate-950 overflow-hidden group cursor-pointer"
                    >
                      {isVid ? (
                        <>
                          <video src={post.media_url} muted playsInline className="h-full w-full object-cover opacity-90 group-hover:opacity-100 transition-opacity" />
                          <div className="absolute inset-0 flex items-center justify-center">
                            <span className="h-12 w-12 rounded-full bg-emerald-600/90 text-white shadow-lg flex items-center justify-center group-hover:scale-110 transition-transform">
                              <Play className="h-5 w-5 ml-0.5" />
                            </span>
                          </div>
                        </>
                      ) : (
                        <img src={post.media_url} alt={post.title} className="h-full w-full object-cover group-hover:scale-[1.02] transition-transform duration-300" />
                      )}
                      {isGif && (
                        <span className="absolute top-2.5 left-2.5 rounded bg-slate-950/75 px-1.5 py-0.5 text-[10px] font-bold text-emerald-300">
                          GIF
                        </span>
                      )}
                    </button>
                  )}

                  {/* Footer Actions */}
                  <div className="px-4 py-2.5 border-t border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-500">
                    <div className="flex items-center gap-3">
                      <Link to={`/post/${post.slug}`} className="inline-flex items-center gap-1 font-semibold hover:text-emerald-700">
                        <ExternalLink className="h-3.5 w-3.5" /> {isTr ? "Tekil Sayfa" : "Open"}
                      </Link>
                      <button type="button" onClick={() => copyPostLink(post.slug)} className="inline-flex items-center gap-1 font-semibold hover:text-emerald-700">
                        <Share2 className="h-3.5 w-3.5" /> {isTr ? "Paylaş" : "Share"}
                      </button>
                    </div>
                    {post.can_delete && (
                      <button
                        type="button"
                        onClick={() => deletePost(post)}
                        className="inline-flex items-center gap-1 font-semibold text-red-600 hover:underline"
                      >
                        <Trash2 className="h-3.5 w-3.5" /> {isTr ? "Sil" : "Delete"}
                      </button>
                    )}
                  </div>
                </article>
              );
            })
          )}
        </div>
      )}

      {composerMode && (
        <PostComposerModal
          mode={composerMode}
          isTr={isTr}
          onClose={() => setComposerMode(null)}
          onCreated={() => {
            if (composerMode === "story") loadStories();
            else loadPosts(tab, q);
          }}
        />
      )}

      {activeStoryGroupIdx !== null && (
        <StoryViewerModal
          groups={storyGroups}
          initialGroupIndex={activeStoryGroupIdx}
          onClose={() => setActiveStoryGroupIdx(null)}
          onViewed={markStoryViewed}
          onDelete={deleteStory}
        />
      )}

      {mediaItem && (
        <MediaViewerModal item={mediaItem} onClose={() => setMediaItem(null)} />
      )}
    </div>
  );
}
