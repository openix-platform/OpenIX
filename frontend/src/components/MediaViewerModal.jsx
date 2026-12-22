import React, { useEffect, useRef, useState } from "react";
import {
  Download,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  Repeat,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";

function fmtTime(sec) {
  if (!Number.isFinite(sec) || sec < 0) return "0:00";
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

/**
 * Custom OpenIX / VER-IX theme-matched media viewer & video/GIF player.
 * Supports Image, GIF (looping badge), and Video (MP4/WEBM with custom scrubber, mute, play/pause, loop, fullscreen).
 */
export default function MediaViewerModal({ item, onClose }) {
  const videoRef = useRef(null);
  const containerRef = useRef(null);
  const [playing, setPlaying] = useState(true);
  const [muted, setMuted] = useState(false);
  const [loop, setLoop] = useState(true);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isFs, setIsFs] = useState(false);

  const isVideo =
    item?.media_type === "video" ||
    /\.(mp4|webm)(\?|$)/i.test(item?.media_url || "");
  const isGif =
    item?.media_type === "gif" || /\.gif(\?|$)/i.test(item?.media_url || "");

  useEffect(() => {
    if (!item) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") onClose?.();
      if (isVideo && videoRef.current) {
        if (e.key === " " || e.key.toLowerCase() === "k") {
          e.preventDefault();
          if (videoRef.current.paused) {
            videoRef.current.play().catch(() => {});
            setPlaying(true);
          } else {
            videoRef.current.pause();
            setPlaying(false);
          }
        }
        if (e.key.toLowerCase() === "m") {
          const next = !videoRef.current.muted;
          videoRef.current.muted = next;
          setMuted(next);
        }
      }
    };
    document.addEventListener("keydown", onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [item, isVideo, onClose]);

  useEffect(() => {
    const onFs = () => setIsFs(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFs);
    return () => document.removeEventListener("fullscreenchange", onFs);
  }, []);

  if (!item?.media_url) return null;

  const togglePlay = () => {
    const v = videoRef.current;
    if (!v) return;
    if (v.paused) {
      v.play().catch(() => {});
      setPlaying(true);
    } else {
      v.pause();
      setPlaying(false);
    }
  };

  const toggleMute = () => {
    const v = videoRef.current;
    if (!v) return;
    const next = !v.muted;
    v.muted = next;
    setMuted(next);
  };

  const toggleLoop = () => {
    const next = !loop;
    setLoop(next);
    if (videoRef.current) videoRef.current.loop = next;
  };

  const seek = (e) => {
    const v = videoRef.current;
    if (!v || !duration) return;
    const val = Number(e.target.value);
    v.currentTime = val;
    setCurrentTime(val);
  };

  const toggleFs = () => {
    const el = containerRef.current;
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  };

  return (
    <div
      className="fixed inset-0 z-[100] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-3 sm:p-6"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
    >
      <div
        ref={containerRef}
        className="relative w-full max-w-5xl rounded-2xl border border-slate-700/80 bg-[#0b1322] shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 px-4 py-3 border-b border-slate-800/90 bg-slate-900/90 text-white">
          <div className="min-w-0 flex items-center gap-2.5">
            {isGif && (
              <span className="rounded bg-emerald-600/20 border border-emerald-500/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                GIF
              </span>
            )}
            {isVideo && (
              <span className="rounded bg-sky-600/20 border border-sky-500/40 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-300">
                VIDEO
              </span>
            )}
            <div className="min-w-0">
              <div className="text-xs sm:text-sm font-bold truncate">
                {item.title || "Media Viewer"}
              </div>
              {item.subtitle && (
                <div className="text-[11px] text-slate-400 truncate">
                  {item.subtitle}
                </div>
              )}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <a
              href={item.media_url}
              download
              target="_blank"
              rel="noreferrer"
              className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 p-2 text-slate-200 transition-colors"
              title="Download"
            >
              <Download className="h-4 w-4" />
            </a>
            <button
              type="button"
              onClick={toggleFs}
              className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-slate-700 p-2 text-slate-200 transition-colors"
              title={isFs ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFs ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-slate-700 bg-slate-800/80 hover:bg-red-600/80 p-2 text-slate-200 hover:text-white transition-colors"
              title="Close (Esc)"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Media Stage */}
        <div className="relative flex-1 min-h-[260px] bg-black flex items-center justify-center overflow-hidden">
          {isVideo ? (
            <>
              <video
                ref={videoRef}
                src={item.media_url}
                autoPlay
                loop={loop}
                muted={muted}
                playsInline
                onClick={togglePlay}
                onPlay={() => setPlaying(true)}
                onPause={() => setPlaying(false)}
                onLoadedMetadata={(e) => setDuration(e.currentTarget.duration || 0)}
                onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime || 0)}
                className="max-h-[72vh] w-auto max-w-full object-contain cursor-pointer"
              />
              {!playing && (
                <button
                  type="button"
                  onClick={togglePlay}
                  className="absolute inset-0 m-auto h-16 w-16 rounded-full bg-emerald-600/90 hover:bg-emerald-500 text-white shadow-xl flex items-center justify-center transition-transform hover:scale-105"
                >
                  <Play className="h-7 w-7 ml-1" />
                </button>
              )}
            </>
          ) : (
            <img
              src={item.media_url}
              alt={item.title || "Media"}
              className="max-h-[76vh] w-auto max-w-full object-contain select-none"
            />
          )}
        </div>

        {/* Custom Video Controls Bar */}
        {isVideo && (
          <div className="px-4 py-3 bg-slate-900/95 border-t border-slate-800 space-y-2">
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.1}
              value={currentTime}
              onChange={seek}
              className="w-full h-1.5 accent-emerald-500 cursor-pointer rounded-lg bg-slate-700"
            />
            <div className="flex items-center justify-between text-xs text-slate-300">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={togglePlay}
                  className="rounded-md bg-emerald-700 hover:bg-emerald-600 px-2.5 py-1.5 text-white flex items-center gap-1.5 font-semibold"
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{playing ? "Pause" : "Play"}</span>
                </button>
                <button
                  type="button"
                  onClick={toggleMute}
                  className="rounded-md border border-slate-700 bg-slate-800 hover:bg-slate-700 p-1.5"
                  title={muted ? "Unmute (M)" : "Mute (M)"}
                >
                  {muted ? <VolumeX className="h-3.5 w-3.5 text-amber-400" /> : <Volume2 className="h-3.5 w-3.5" />}
                </button>
                <button
                  type="button"
                  onClick={toggleLoop}
                  className={`rounded-md border p-1.5 ${
                    loop
                      ? "border-emerald-500/50 bg-emerald-600/20 text-emerald-300"
                      : "border-slate-700 bg-slate-800 text-slate-400"
                  }`}
                  title="Loop"
                >
                  <Repeat className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="font-mono text-[11px] tabular-nums text-slate-400">
                {fmtTime(currentTime)} / {fmtTime(duration)}
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
