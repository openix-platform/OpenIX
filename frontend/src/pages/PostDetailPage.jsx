import React, { useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import {
  ArrowLeft,
  Check,
  Copy,
  Info,
  Megaphone,
  Play,
  Trash2,
  User,
} from "lucide-react";
import { apiGet, apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import { useI18n } from "../lib/i18n";
import PublicShell from "../components/PublicShell";
import MemberBadges from "../components/MemberBadges";
import MediaViewerModal from "../components/MediaViewerModal";

/**
 * Public SEO-indexed single post page (/post/:slug) included in sitemap.xml.
 */
export default function PostDetailPage() {
  const { slug = "" } = useParams();
  const nav = useNavigate();
  const { lang } = useI18n();
  const isTr = (lang || "en").toLowerCase().startsWith("tr");
  const { swal, toast } = useAlerts();

  const [post, setPost] = useState(null);
  const [notFound, setNotFound] = useState(false);
  const [copied, setCopied] = useState(false);
  const [mediaItem, setMediaItem] = useState(null);

  useEffect(() => {
    setNotFound(false);
    apiGet(`/community/posts/${encodeURIComponent(slug)}`)
      .then((d) => {
        setPost(d);
        if (d?.title) document.title = `${d.title} — ${d.author?.company_name || "OpenIX"}`;
      })
      .catch(() => setNotFound(true));
  }, [slug]);

  const copyLink = () => {
    try {
      navigator.clipboard.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { /* ignore */ }
  };

  const handleDelete = async () => {
    if (!post) return;
    const ok = await swal({
      icon: "warning",
      title: isTr ? "Paylaşım silinsin mi?" : "Delete this post?",
      confirmText: isTr ? "Sil" : "Delete",
      cancelText: isTr ? "İptal" : "Cancel",
    });
    if (!ok) return;
    try {
      await apiSend(`/community/posts/${post.id}`, "DELETE");
      toast({ icon: "success", title: isTr ? "Paylaşım Silindi" : "Post Deleted" });
      nav(`/u/${post.author?.public_slug || ""}`);
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Hata" : "Error", text: ex.message });
    }
  };

  const a = post?.author || {};
  const isAnn = post?.card_type === "announcement";
  const isVid = post?.media_type === "video" || /\.(mp4|webm)(\?|$)/i.test(post?.media_url || "");
  const isGif = post?.media_type === "gif" || /\.gif(\?|$)/i.test(post?.media_url || "");

  return (
    <PublicShell>
      <div className="bg-slate-50 min-h-full py-8 px-4 sm:px-6">
        <div className="max-w-3xl mx-auto space-y-4">
          <div className="flex items-center justify-between gap-2 text-xs">
            <Link
              to={post?.author?.public_slug ? `/u/${post.author.public_slug}` : "/"}
              className="inline-flex items-center gap-1.5 font-semibold text-slate-600 hover:text-emerald-700"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              {post?.author?.company_name ? `${post.author.company_name}` : (isTr ? "Ana Sayfa" : "Home")}
            </Link>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={copyLink}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-3 py-1.5 font-semibold text-slate-700 hover:bg-slate-50"
              >
                {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? (isTr ? "Kopyalandı" : "Copied") : (isTr ? "Bağlantıyı Kopyala" : "Copy URL")}
              </button>
              {post?.can_delete && (
                <button
                  type="button"
                  onClick={handleDelete}
                  className="inline-flex items-center gap-1 rounded-lg border border-red-200 bg-white px-3 py-1.5 font-semibold text-red-600 hover:bg-red-50"
                >
                  <Trash2 className="h-3.5 w-3.5" /> {isTr ? "Sil" : "Delete"}
                </button>
              )}
            </div>
          </div>

          {notFound ? (
            <div className="rounded-2xl border border-slate-200 bg-white p-12 text-center space-y-3">
              <h1 className="text-lg font-bold text-slate-900">{isTr ? "Paylaşım Bulunamadı" : "Post Not Found"}</h1>
              <Link to="/" className="inline-flex rounded-lg bg-emerald-700 px-4 py-2 text-xs font-semibold text-white">
                {isTr ? "Ana Sayfaya Dön" : "Return Home"}
              </Link>
            </div>
          ) : !post ? (
            <div className="py-16 text-center text-xs text-slate-500">Loading...</div>
          ) : (
            <article className="rounded-2xl border border-slate-200 bg-white shadow-sm overflow-hidden">
              <div className="p-6 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <Link to={`/u/${a.public_slug || ""}`} className="flex items-center gap-3 min-w-0">
                    <div className="h-11 w-11 rounded-full border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center shrink-0">
                      {a.avatar_url ? <img src={a.avatar_url} alt="" className="h-full w-full object-cover" /> : <User className="h-5 w-5 text-slate-400" />}
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-1.5">
                        <span className="font-bold text-sm text-slate-900 truncate">{a.company_name || a.full_name}</span>
                        {a.is_manrs_member && <MemberBadges isManrs size="xs" />}
                      </div>
                      <div className="text-[11px] font-mono text-slate-500">
                        {a.active_asn ? `AS${a.active_asn} · ` : ""}
                        {String(post.created_at || "").slice(0, 16).replace("T", " ")} UTC
                      </div>
                    </div>
                  </Link>

                  <span className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 text-[11px] font-bold uppercase ${
                    isAnn ? "border-amber-200 bg-amber-50 text-amber-800" : "border-sky-200 bg-sky-50 text-sky-800"
                  }`}>
                    {isAnn ? <Megaphone className="h-3.5 w-3.5" /> : <Info className="h-3.5 w-3.5" />}
                    {isAnn ? (isTr ? "Duyuru" : "Announcement") : (isTr ? "Bilgilendirme" : "Information")}
                  </span>
                </div>

                <h1 className="text-xl sm:text-2xl font-bold text-slate-900 leading-snug">{post.title}</h1>
                <p className="text-sm text-slate-700 leading-relaxed whitespace-pre-line">{post.body}</p>
              </div>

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
                  className="relative w-full bg-slate-950 overflow-hidden group cursor-pointer"
                >
                  {isVid ? (
                    <>
                      <video src={post.media_url} muted playsInline className="w-full max-h-[520px] object-contain" />
                      <div className="absolute inset-0 flex items-center justify-center">
                        <span className="h-16 w-16 rounded-full bg-emerald-600/90 text-white shadow-xl flex items-center justify-center group-hover:scale-105 transition-transform">
                          <Play className="h-7 w-7 ml-1" />
                        </span>
                      </div>
                    </>
                  ) : (
                    <img src={post.media_url} alt={post.title} className="w-full max-h-[560px] object-contain mx-auto" />
                  )}
                  {isGif && (
                    <span className="absolute top-3 left-3 rounded bg-slate-950/75 px-2 py-0.5 text-[11px] font-bold text-emerald-300">
                      GIF
                    </span>
                  )}
                </button>
              )}
            </article>
          )}
        </div>
      </div>

      {mediaItem && <MediaViewerModal item={mediaItem} onClose={() => setMediaItem(null)} />}
    </PublicShell>
  );
}
