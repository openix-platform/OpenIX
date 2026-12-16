import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, Info, X, XCircle } from "lucide-react";

const AlertCtx = createContext(null);

let _sharedAudioCtx = null;

function _getAudioCtx() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!_sharedAudioCtx || _sharedAudioCtx.state === "closed") {
      _sharedAudioCtx = new AudioCtx();
    }
    if (_sharedAudioCtx.state === "suspended") {
      _sharedAudioCtx.resume().catch(() => {});
    }
    return _sharedAudioCtx;
  } catch {
    return null;
  }
}

export function playAlertSound(type = "info") {
  try {
    if (localStorage.getItem("openix_sound_muted") === "1") return;
  } catch {
    // ignore storage restrictions
  }
  try {
    const ctx = _getAudioCtx();
    if (!ctx) return;
    const now = ctx.currentTime;

    const tone = (freq, start, dur, gainPeak = 0.08, wave = "sine") => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = wave;
      osc.frequency.setValueAtTime(freq, now + start);
      gain.gain.setValueAtTime(0.0001, now + start);
      gain.gain.exponentialRampToValueAtTime(gainPeak, now + start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + start);
      osc.stop(now + start + dur + 0.02);
    };

    if (type === "success") {
      tone(587.33, 0, 0.12, 0.07);
      tone(880.0, 0.11, 0.18, 0.08);
    } else if (type === "error" || type === "critical") {
      tone(310, 0, 0.14, 0.09, "triangle");
      tone(220, 0.14, 0.22, 0.09, "triangle");
    } else if (type === "warning") {
      tone(520, 0, 0.12, 0.07, "triangle");
      tone(440, 0.13, 0.14, 0.07, "triangle");
    } else {
      tone(660, 0, 0.12, 0.06);
      tone(784, 0.1, 0.14, 0.06);
    }
  } catch {
    // ignore autoplay restriction
  }
}

const ICONS = {
  success: { Icon: CheckCircle2, ring: "bg-emerald-50 text-emerald-600 border-emerald-200", btn: "bg-emerald-600 hover:bg-emerald-700" },
  error: { Icon: XCircle, ring: "bg-red-50 text-red-600 border-red-200", btn: "bg-red-600 hover:bg-red-700" },
  warning: { Icon: AlertTriangle, ring: "bg-amber-50 text-amber-600 border-amber-200", btn: "bg-amber-600 hover:bg-amber-700" },
  info: { Icon: Info, ring: "bg-sky-50 text-sky-600 border-sky-200", btn: "bg-sky-600 hover:bg-sky-700" },
};

export function AlertProvider({ children }) {
  const [modal, setModal] = useState(null);
  const [toasts, setToasts] = useState([]);
  const [muted, setMutedState] = useState(() => {
    try { return localStorage.getItem("openix_sound_muted") === "1"; } catch { return false; }
  });

  // Unlock shared Web Audio context on first user gesture
  useEffect(() => {
    const unlock = () => _getAudioCtx();
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  const setMuted = useCallback((v) => {
    try { localStorage.setItem("openix_sound_muted", v ? "1" : "0"); } catch { /* ignore */ }
    setMutedState(v);
  }, []);

  const swal = useCallback((opts) => {
    const icon = opts.icon || "info";
    playAlertSound(icon);
    return new Promise((resolve) => {
      setModal((prev) => {
        if (prev?.resolve) prev.resolve(false);
        return {
          icon,
          title: opts.title || "",
          text: opts.text || "",
          confirmText: opts.confirmText || "OK",
          cancelText: opts.cancelText || "",
          resolve,
        };
      });
    });
  }, []);

  const toast = useCallback((opts) => {
    const icon = opts.icon || "info";
    const id = Date.now() + Math.random();
    playAlertSound(icon);
    setToasts((prev) => [...prev.slice(-4), { id, icon, title: opts.title || "", text: opts.text || "" }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, opts.duration || 4200);
  }, []);

  useEffect(() => {
    if (!modal) return undefined;
    const onKey = (e) => {
      if (e.key === "Escape") {
        modal.resolve(false);
        setModal(null);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [modal]);

  const closeModal = (result) => {
    if (modal) modal.resolve(result);
    setModal(null);
  };

  return (
    <AlertCtx.Provider value={{ swal, toast, muted, setMuted, playAlertSound }}>
      {children}

      {/* Top-right Toast Stack */}
      <div className="fixed top-4 right-4 z-[90] flex flex-col gap-2 w-[min(92vw,360px)] pointer-events-none">
        {toasts.map((item) => {
          const cfg = ICONS[item.icon] || ICONS.info;
          const Icon = cfg.Icon;
          return (
            <div
              key={item.id}
              className="pointer-events-auto flex items-start gap-3 rounded-xl border border-slate-200 bg-white p-3.5 shadow-lg text-xs"
            >
              <div className={`h-8 w-8 shrink-0 rounded-full border flex items-center justify-center ${cfg.ring}`}>
                <Icon className="h-4 w-4" />
              </div>
              <div className="min-w-0 flex-1">
                {item.title && <div className="font-bold text-slate-900">{item.title}</div>}
                {item.text && <div className="text-slate-600 mt-0.5 break-words">{item.text}</div>}
              </div>
              <button
                type="button"
                onClick={() => setToasts((p) => p.filter((x) => x.id !== item.id))}
                className="text-slate-400 hover:text-slate-900"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}
      </div>

      {/* SweetAlert-style Centered Modal */}
      {modal && (() => {
        const cfg = ICONS[modal.icon] || ICONS.info;
        const Icon = cfg.Icon;
        return (
          <div
            role="dialog"
            aria-modal="true"
            onClick={() => closeModal(false)}
            className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/60 backdrop-blur-[2px] p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm rounded-2xl border border-slate-200 bg-white p-6 shadow-2xl text-center space-y-4"
            >
              <div className={`mx-auto h-14 w-14 rounded-full border-2 flex items-center justify-center ${cfg.ring}`}>
                <Icon className="h-7 w-7" />
              </div>
              <div className="space-y-1.5">
                {modal.title && <h3 className="text-base font-bold text-slate-900">{modal.title}</h3>}
                {modal.text && <p className="text-xs text-slate-600 leading-relaxed">{modal.text}</p>}
              </div>
              <div className="flex items-center justify-center gap-2 pt-2">
                {modal.cancelText && (
                  <button
                    type="button"
                    onClick={() => closeModal(false)}
                    className="rounded-lg border border-slate-200 px-4 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    {modal.cancelText}
                  </button>
                )}
                <button
                  type="button"
                  autoFocus
                  onClick={() => closeModal(true)}
                  className={`rounded-lg px-5 py-2 text-xs font-semibold text-white ${cfg.btn}`}
                >
                  {modal.confirmText}
                </button>
              </div>
            </div>
          </div>
        );
      })()}
    </AlertCtx.Provider>
  );
}

export const useAlerts = () => useContext(AlertCtx);
