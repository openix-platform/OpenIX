import React, { useEffect, useState } from "react";
import { ShieldAlert, ShieldCheck, Lock } from "lucide-react";
import { apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import CaptchaBox from "./CaptchaBox";

/**
 * Interactive OpenIX Web Application Firewall (WAF) CAPTCHA Wall.
 * Traps confirmed brute-force IPs in a clean security verification overlay until a valid CAPTCHA is solved.
 */
export default function WafChallengeOverlay() {
  const { toast } = useAlerts();
  const [challenge, setChallenge] = useState(null);
  const [answer, setAnswer] = useState("");
  const [token, setToken] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [errMsg, setErrMsg] = useState("");

  useEffect(() => {
    const onWaf = (ev) => {
      setChallenge(ev.detail || { detail: "WAF security verification required." });
      setErrMsg("");
      setAnswer("");
      setRefreshKey((k) => k + 1);
    };
    window.addEventListener("openix:waf-challenge", onWaf);
    return () => window.removeEventListener("openix:waf-challenge", onWaf);
  }, []);

  if (!challenge) return null;

  const submit = async (e) => {
    e.preventDefault();
    setBusy(true);
    setErrMsg("");
    try {
      await apiSend("/security/waf/verify", "POST", {
        captcha_token: token,
        captcha_answer: answer,
      });
      toast({ icon: "success", title: "WAF Security Verification Passed" });
      setChallenge(null);
      setAnswer("");
    } catch (ex) {
      setErrMsg(ex.message || "Invalid CAPTCHA code.");
      setAnswer("");
      setRefreshKey((k) => k + 1);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/90 backdrop-blur-md flex items-center justify-center p-4" role="dialog" aria-modal="true">
      <div className="w-full max-w-md rounded-2xl border border-amber-500/40 bg-[#0b1322] text-white shadow-2xl overflow-hidden">
        <div className="px-6 py-5 border-b border-slate-800 bg-gradient-to-r from-amber-950/60 via-slate-900 to-slate-900 flex items-center gap-3">
          <div className="h-11 w-11 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-400 flex items-center justify-center shrink-0">
            <ShieldAlert className="h-6 w-6" />
          </div>
          <div>
            <div className="text-sm font-bold tracking-tight">OpenIX WAF Security Checkpoint</div>
            <div className="text-[11px] text-slate-400">
              Automated Brute-Force Mitigation Active
            </div>
          </div>
        </div>

        <form onSubmit={submit} className="p-6 space-y-4 text-xs">
          <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-3.5 space-y-1.5 text-slate-300">
            <p className="leading-relaxed">
              {challenge.detail || "Unusual authentication traffic was detected from your IP address. Complete the security verification below to continue."}
            </p>
            {challenge.ip && (
              <div className="flex items-center gap-2 pt-1 font-mono text-[11px] text-amber-300">
                <Lock className="h-3.5 w-3.5" /> Source IP: {challenge.ip}
              </div>
            )}
          </div>

          <div className="rounded-xl bg-white p-3.5 text-slate-900">
            <CaptchaBox
              value={answer}
              onChange={setAnswer}
              onToken={setToken}
              refreshKey={refreshKey}
            />
          </div>

          {errMsg && (
            <div className="rounded-lg border border-red-500/40 bg-red-950/50 px-3 py-2 text-red-200 font-medium">
              {errMsg}
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !answer.trim()}
            className="w-full h-10 rounded-lg bg-emerald-600 hover:bg-emerald-500 font-bold text-white inline-flex items-center justify-center gap-2 disabled:opacity-60 transition-colors"
          >
            <ShieldCheck className="h-4 w-4" />
            {busy ? "Verifying..." : "Verify & Continue"}
          </button>
        </form>
      </div>
    </div>
  );
}
