import React, { useState } from "react";
import {
  Film,
  Globe,
  Info,
  Lock,
  Megaphone,
  Send,
  Upload,
  X,
} from "lucide-react";
import { apiSend, getAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";

const GRADIENTS = [
  { id: "from-emerald-700 via-teal-800 to-slate-900", label: "Emerald" },
  { id: "from-sky-700 via-indigo-800 to-slate-950", label: "Ocean" },
  { id: "from-slate-800 via-slate-900 to-black", label: "Obsidian" },
  { id: "from-amber-600 via-orange-700 to-slate-900", label: "Amber" },
];

/**
 * Dual-purpose modal composer for:
 *  - mode="post" (Duyuru / Bilgilendirme with visibility: discover | profile_only)
 *  - mode="story" (24h Instagram-style Story with media or gradient text card)
 */
export default function PostComposerModal({ mode = "post", isTr = false, onClose, onCreated }) {
  const { swal, toast } = useAlerts();
  const [cardType, setCardType] = useState("announcement");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [visibility, setVisibility] = useState("discover");
  const [caption, setCaption] = useState("");
  const [bgGradient, setBgGradient] = useState(GRADIENTS[0].id);
  const [media, setMedia] = useState(null); // { url, filename, media_type, media_mime }
  const [uploading, setUploading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const handleFile = async (file) => {
    if (!file) return;
    setUploading(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/v1/community/media/upload", {
        method: "POST",
        headers: { Authorization: `Bearer ${getAuthToken()}` },
        body: fd,
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.detail || "Upload failed");
      setMedia(data);
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Medya Yüklenemedi" : "Media Upload Failed", text: ex.message });
    } finally {
      setUploading(false);
    }
  };

  const submit = async (e) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      if (mode === "story") {
        if (!media && !caption.trim()) {
          throw new Error(isTr ? "Görsel/GIF/Video veya bir metin ekleyin." : "Add media or a caption.");
        }
        await apiSend("/community/stories", "POST", {
          caption: caption.trim(),
          media_url: media?.url || "",
          media_type: media?.media_type || "",
          media_mime: media?.media_mime || "",
          media_filename: media?.filename || "",
          bg_gradient: bgGradient,
        });
        toast({ icon: "success", title: isTr ? "Story Paylaşıldı (24 Saat)" : "Story Published (24h)" });
      } else {
        if (title.trim().length < 2 || body.trim().length < 2) {
          throw new Error(isTr ? "Başlık ve içerik alanlarını doldurun." : "Title and body are required.");
        }
        await apiSend("/community/posts", "POST", {
          card_type: cardType,
          title: title.trim(),
          body: body.trim(),
          visibility,
          media_url: media?.url || "",
          media_type: media?.media_type || "",
          media_mime: media?.media_mime || "",
          media_filename: media?.filename || "",
        });
        toast({ icon: "success", title: isTr ? "Paylaşım Yayınlandı" : "Post Published" });
      }
      onCreated?.();
      onClose?.();
    } catch (ex) {
      swal({ icon: "error", title: isTr ? "Paylaşım Hatası" : "Publish Error", text: ex.message });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[95] bg-slate-950/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <form
        onSubmit={submit}
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl rounded-2xl border border-slate-200 bg-white shadow-2xl overflow-hidden text-xs"
      >
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 bg-slate-50">
          <div className="font-bold text-sm text-slate-900">
            {mode === "story"
              ? (isTr ? "24 Saatlik Story Oluştur" : "Create 24-Hour Story")
              : (isTr ? "Yeni Firma Paylaşımı" : "New Company Post")}
          </div>
          <button type="button" onClick={onClose} className="rounded-md p-1 text-slate-500 hover:bg-slate-200/70">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 max-h-[75vh] overflow-y-auto">
          {mode === "post" ? (
            <>
              {/* Card Type: Duyuru / Bilgilendirme */}
              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setCardType("announcement")}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition-colors ${
                    cardType === "announcement"
                      ? "border-amber-500 bg-amber-50 text-amber-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Megaphone className="h-4 w-4" />
                  {isTr ? "Duyuru" : "Announcement"}
                </button>
                <button
                  type="button"
                  onClick={() => setCardType("info")}
                  className={`flex items-center justify-center gap-2 rounded-xl border px-3 py-2.5 font-bold transition-colors ${
                    cardType === "info"
                      ? "border-sky-500 bg-sky-50 text-sky-800"
                      : "border-slate-200 bg-white text-slate-600 hover:bg-slate-50"
                  }`}
                >
                  <Info className="h-4 w-4" />
                  {isTr ? "Bilgilendirme" : "Information"}
                </button>
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isTr ? "Başlık" : "Title"}
                </label>
                <input
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  maxLength={180}
                  placeholder={isTr ? "Örn. İstanbul PoP bakım bildirimi veya yeni peering kapasitesi" : "e.g. New 100G capacity or scheduled maintenance"}
                  className="w-full h-9 rounded-lg border border-slate-200 px-3"
                />
              </div>

              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isTr ? "İçerik" : "Message"}
                </label>
                <textarea
                  rows={4}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={6000}
                  placeholder={isTr ? "Ağ operatörlerine ve ziyaretçilere iletmek istediğiniz detaylar..." : "Share details with peers and visitors..."}
                  className="w-full rounded-lg border border-slate-200 p-3 leading-relaxed"
                />
              </div>

              {/* Visibility */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setVisibility("discover")}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                    visibility === "discover"
                      ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  <Globe className="h-4 w-4 mt-0.5 shrink-0 text-emerald-600" />
                  <div>
                    <div className="font-bold">{isTr ? "Herkese Açık" : "Public"}</div>
                    <div className="text-[11px] opacity-80">
                      {isTr ? "Keşfet + Profil + sitemap.xml" : "Discover + Profile + sitemap.xml"}
                    </div>
                  </div>
                </button>
                <button
                  type="button"
                  onClick={() => setVisibility("profile_only")}
                  className={`flex items-start gap-2.5 rounded-xl border p-3 text-left transition-colors ${
                    visibility === "profile_only"
                      ? "border-slate-700 bg-slate-100 text-slate-900"
                      : "border-slate-200 bg-white text-slate-600"
                  }`}
                >
                  <Lock className="h-4 w-4 mt-0.5 shrink-0 text-slate-600" />
                  <div>
                    <div className="font-bold">{isTr ? "Sadece Profilde" : "Profile Only"}</div>
                    <div className="text-[11px] opacity-80">
                      {isTr ? "Keşfet'te gizli, sadece firma profilinde" : "Hidden from Discover, shown on profile"}
                    </div>
                  </div>
                </button>
              </div>
            </>
          ) : (
            <>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  {isTr ? "Story Açıklaması" : "Story Caption"}
                </label>
                <textarea
                  rows={2}
                  value={caption}
                  onChange={(e) => setCaption(e.target.value)}
                  maxLength={400}
                  placeholder={isTr ? "Arkadaşlarınızla paylaşmak istediğiniz kısa durum..." : "Share a quick 24-hour update with friends..."}
                  className="w-full rounded-lg border border-slate-200 p-2.5"
                />
              </div>
              {!media && (
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-[11px] font-semibold text-slate-600">{isTr ? "Arka Plan:" : "Background:"}</span>
                  {GRADIENTS.map((g) => (
                    <button
                      key={g.id}
                      type="button"
                      onClick={() => setBgGradient(g.id)}
                      className={`h-7 px-3 rounded-full text-[11px] font-semibold text-white bg-gradient-to-r ${g.id} ${
                        bgGradient === g.id ? "ring-2 ring-offset-1 ring-emerald-600" : "opacity-75"
                      }`}
                    >
                      {g.label}
                    </button>
                  ))}
                </div>
              )}
            </>
          )}

          {/* Media Uploader (Image / GIF / Video) */}
          <div className="rounded-xl border border-dashed border-slate-300 bg-slate-50 p-3 space-y-2.5">
            {media ? (
              <div className="relative rounded-lg overflow-hidden bg-slate-900">
                {media.media_type === "video" ? (
                  <video src={media.url} controls muted playsInline className="max-h-56 w-full object-contain" />
                ) : (
                  <img src={media.url} alt="" className="max-h-56 w-full object-contain" />
                )}
                <button
                  type="button"
                  onClick={() => setMedia(null)}
                  className="absolute top-2 right-2 rounded-full bg-slate-950/80 text-white p-1.5 hover:bg-red-600"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            ) : (
              <label className="flex flex-col items-center justify-center py-4 cursor-pointer text-slate-500 hover:text-emerald-700 transition-colors">
                <Film className="h-6 w-6 mb-1.5" />
                <span className="font-semibold">
                  {uploading
                    ? (isTr ? "Yükleniyor..." : "Uploading...")
                    : (isTr ? "Görsel, GIF veya Video Ekle (PNG/JPG/WEBP/GIF/MP4/WEBM)" : "Attach Image, GIF or Video (PNG/JPG/WEBP/GIF/MP4/WEBM)")}
                </span>
                <span className="text-[10px] opacity-75 mt-0.5">
                  {isTr ? "Görsel/GIF maks. 10 MB · Video maks. 25 MB" : "Max 10 MB image/GIF · 25 MB video"}
                </span>
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif,video/mp4,video/webm"
                  className="hidden"
                  disabled={uploading}
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    e.target.value = "";
                    handleFile(f);
                  }}
                />
              </label>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 px-5 py-3 border-t border-slate-200 bg-slate-50">
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-slate-200 bg-white px-4 py-2 font-semibold text-slate-700 hover:bg-slate-100"
          >
            {isTr ? "İptal" : "Cancel"}
          </button>
          <button
            type="submit"
            disabled={submitting || uploading}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 px-4 py-2 font-semibold text-white disabled:opacity-60"
          >
            <Send className="h-3.5 w-3.5" />
            {submitting ? (isTr ? "Gönderiliyor..." : "Publishing...") : (isTr ? "Yayınla" : "Publish")}
          </button>
        </div>
      </form>
    </div>
  );
}
