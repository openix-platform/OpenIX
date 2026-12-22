import React, { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  Eye,
  Pause,
  Play,
  Trash2,
  User,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

const IMAGE_STORY_MS = 6000;

/**
 * Instagram-style full-screen Story viewer matched to OpenIX / VER-IX theme.
 * Supports Image, GIF, Video (auto-advances on ended), text-only gradient cards,
 * segmented progress bars, pause/resume, mute, tap left/right, views counter, and delete.
 */
export default function StoryViewerModal({
  groups,
  initialGroupIndex = 0,
  onClose,
  onViewed,
  onDelete,
}) {
  const [gIdx, setGIdx] = useState(initialGroupIndex);
  const [sIdx, setSIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);
  const videoRef = useRef(null);
  const viewedRef = useRef(new Set());

  const group = groups?.[gIdx];
  const story = group?.stories?.[sIdx];
  const isVideo =
    story?.media_type === "video" ||
    /\.(mp4|webm)(\?|$)/i.test(story?.media_url || "");

  useEffect(() => {
    setGIdx(initialGroupIndex);
    setSIdx(0);
    setProgress(0);
  }, [initialGroupIndex]);

  useEffect(() => {
    if (!story) return;
    if (!viewedRef.current.has(story.id)) {
      viewedRef.current.add(story.id);
      onViewed?.(story.id);
    }
    setProgress(0);
  }, [story?.id]);

  const goNext = () => {
    if (!group) return;
    if (sIdx < group.stories.length - 1) {
      setSIdx((i) => i + 1);
      setProgress(0);
    } else if (gIdx < groups.length - 1) {
      setGIdx((g) => g + 1);
      setSIdx(0);
      setProgress(0);
    } else {
      onClose?.();
    }
  };

  const goPrev = () => {
    if (sIdx > 0) {
      setSIdx((i) => i - 1);
      setProgress(0);
    } else if (gIdx > 0) {
      const prevG = gIdx - 1;
      setGIdx(prevG);
      setSIdx(Math.max(0, (groups[prevG]?.stories?.length || 1) - 1));
      setProgress(0);
    }
  };

  // Timer for non-video stories
  useEffect(() => {
    if (!story || isVideo || paused) return undefined;
    const stepMs = 60;
    const timer = setInterval(() => {
      setProgress((p) => {
        const next = p + (stepMs / IMAGE_STORY_MS) * 100;
        if (next >= 100) {
          clearInterval(timer);
          goNext();
          return 100;
        }
        return next;
      });
    }, stepMs);
    return () => clearInterval(timer);
  }, [story?.id, isVideo, paused, gIdx, sIdx]);

  // Sync play/pause on video
  useEffect(() => {
    if (!isVideo || !videoRef.current) return;
    if (paused) videoRef.current.pause();
    else videoRef.current.play().catch(() => {});
  }, [paused, isVideo, story?.id]);

  useEffect(() => {
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
      if (e.key === "ArrowRight") goNext();
      if (e.key === "ArrowLeft") goPrev();
      if (e.key === " ") {
        e.preventDefault();
        setPaused((v) => !v);
      }
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [gIdx, sIdx, groups?.length]);

  if (!group || !story) return null;

  const author = group.author || {};
  const createdLabel = String(story.created_at || "").slice(11, 16);

  return (
    <div
      className="fixed inset-0 z-[105] bg-slate-950/95 backdrop-blur-md flex items-center justify-center p-2 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); goPrev(); }}
        className="hidden sm:flex mr-3 h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center transition-colors"
        aria-label="Previous story"
      >
        <ChevronLeft className="h-5 w-5" />
      </button>

      <div
        className="relative w-full max-w-[420px] h-[86vh] max-h-[780px] rounded-2xl border border-slate-700/70 bg-black overflow-hidden shadow-2xl flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Top segmented progress bars */}
        <div className="absolute top-0 inset-x-0 z-20 p-3 bg-gradient-to-b from-slate-950/85 via-slate-950/40 to-transparent space-y-2.5">
          <div className="flex items-center gap-1">
            {group.stories.map((st, idx) => {
              const pct = idx < sIdx ? 100 : idx === sIdx ? progress : 0;
              return (
                <div key={st.id} className="flex-1 h-1 rounded-full bg-white/30 overflow-hidden">
                  <div
                    className="h-full bg-emerald-400 transition-[width] duration-75 ease-linear"
                    style={{ width: `${Math.min(100, Math.max(0, pct))}%` }}
                  />
                </div>
              );
            })}
          </div>

          <div className="flex items-center justify-between gap-2 text-white">
            <Link
              to={`/u/${author.public_slug || ""}`}
              onClick={onClose}
              className="flex items-center gap-2 min-w-0"
            >
              <div className="h-8 w-8 rounded-full border border-emerald-400/70 bg-slate-800 overflow-hidden flex items-center justify-center shrink-0">
                {author.avatar_url ? (
                  <img src={author.avatar_url} alt="" className="h-full w-full object-cover" />
                ) : (
                  <User className="h-4 w-4 text-slate-300" />
                )}
              </div>
              <div className="min-w-0 leading-tight">
                <div className="text-xs font-bold truncate">
                  {author.company_name || author.full_name}
                </div>
                <div className="text-[10px] text-slate-300 font-mono">
                  {author.active_asn ? `AS${author.active_asn} · ` : ""}
                  {createdLabel}
                </div>
              </div>
            </Link>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setPaused((p) => !p)}
                className="rounded-full bg-black/40 hover:bg-black/60 p-1.5 text-white"
              >
                {paused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
              </button>
              {isVideo && (
                <button
                  type="button"
                  onClick={() => {
                    const next = !muted;
                    setMuted(next);
                    if (videoRef.current) videoRef.current.muted = next;
                  }}
                  className="rounded-full bg-black/40 hover:bg-black/60 p-1.5 text-white"
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
              )}
              {story.can_delete && (
                <button
                  type="button"
                  onClick={() => onDelete?.(story.id)}
                  className="rounded-full bg-black/40 hover:bg-red-600/80 p-1.5 text-white"
                  title="Delete Story"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-black/40 hover:bg-black/60 p-1.5 text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        </div>

        {/* Content stage */}
        <div
          className={`relative flex-1 flex items-center justify-center overflow-hidden ${
            !story.media_url ? `bg-gradient-to-br ${story.bg_gradient || "from-emerald-700 via-teal-800 to-slate-900"}` : "bg-black"
          }`}
        >
          {story.media_url ? (
            isVideo ? (
              <video
                ref={videoRef}
                src={story.media_url}
                autoPlay
                muted={muted}
                playsInline
                onTimeUpdate={(e) => {
                  const d = e.currentTarget.duration || 1;
                  setProgress((e.currentTarget.currentTime / d) * 100);
                }}
                onEnded={goNext}
                className="h-full w-full object-contain"
              />
            ) : (
              <img src={story.media_url} alt="" className="h-full w-full object-contain select-none" />
            )
          ) : (
            <div className="px-8 text-center text-white text-xl font-bold leading-snug">
              {story.caption}
            </div>
          )}

          {/* Tap zones */}
          <div className="absolute inset-y-16 left-0 w-1/3 z-10 cursor-pointer" onClick={goPrev} />
          <div className="absolute inset-y-16 right-0 w-2/3 z-10 cursor-pointer" onClick={goNext} />
        </div>

        {/* Bottom caption & view count */}
        <div className="absolute bottom-0 inset-x-0 z-20 p-4 bg-gradient-to-t from-slate-950/90 via-slate-950/50 to-transparent text-white space-y-1.5">
          {story.media_url && story.caption && (
            <p className="text-xs sm:text-sm leading-relaxed text-slate-100 drop-shadow">
              {story.caption}
            </p>
          )}
          <div className="flex items-center justify-between text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1">
              <Eye className="h-3.5 w-3.5 text-emerald-400" />
              {story.views_count || 0} views
            </span>
            <span className="font-mono text-[10px] opacity-80">24h Story</span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={(e) => { e.stopPropagation(); goNext(); }}
        className="hidden sm:flex ml-3 h-10 w-10 rounded-full bg-white/10 hover:bg-white/20 text-white items-center justify-center transition-colors"
        aria-label="Next story"
      >
        <ChevronRight className="h-5 w-5" />
      </button>
    </div>
  );
}
