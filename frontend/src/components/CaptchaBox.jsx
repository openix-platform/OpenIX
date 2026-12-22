import React, { useEffect, useState } from "react";
import { RefreshCw } from "lucide-react";
import { apiGet } from "../lib/api";

export default function CaptchaBox({ value, onChange, onToken, refreshKey = 0 }) {
  const [cap, setCap] = useState(null);
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true);
    apiGet("/security/captcha")
      .then((d) => {
        setCap(d);
        if (onToken) onToken(d.token);
        if (onChange) onChange("");
      })
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshKey]);

  return (
    <div className="space-y-1.5 w-full min-w-0">
      <label className="block font-semibold text-slate-700">Security Verification</label>
      <div className="flex flex-wrap sm:flex-nowrap items-center gap-2 w-full min-w-0">
        <div className="flex items-center gap-2 shrink-0">
          <div className="h-11 w-36 sm:w-40 shrink-0 rounded-md border border-slate-200 bg-slate-100 overflow-hidden flex items-center justify-center">
            {cap?.image ? (
              <img src={cap.image} alt="CAPTCHA" className="h-11 w-full object-cover select-none" />
            ) : (
              <span className="text-[11px] text-slate-400">...</span>
            )}
          </div>
          <button
            type="button"
            onClick={load}
            disabled={loading}
            title="Refresh CAPTCHA"
            className="h-11 w-10 shrink-0 rounded-md border border-slate-200 bg-white flex items-center justify-center text-slate-600 hover:bg-slate-50"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </button>
        </div>
        <input
          required
          autoComplete="off"
          maxLength={6}
          value={value}
          onChange={(e) => onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))}
          placeholder="Code"
          className="w-full sm:flex-1 min-w-0 h-11 rounded-md border border-slate-200 px-3 font-mono text-sm font-bold tracking-widest uppercase"
        />
      </div>
    </div>
  );
}
