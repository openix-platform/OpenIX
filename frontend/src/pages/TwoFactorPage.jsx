import React, { useEffect, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ShieldCheck } from "lucide-react";
import { apiSend, setAuthToken } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import AuthShell from "../components/AuthShell";

export default function TwoFactorPage() {
  const nav = useNavigate();
  const { swal, toast } = useAlerts();
  const [digits, setDigits] = useState(["", "", "", "", "", ""]);
  const [busy, setBusy] = useState(false);
  const refs = useRef([]);

  useEffect(() => {
    const pending = sessionStorage.getItem("openix_2fa_pending");
    if (!pending) nav("/login", { replace: true });
    else refs.current[0]?.focus();
  }, [nav]);

  const fillFromString = (raw, startIdx = 0) => {
    const clean = raw.replace(/\D/g, "").slice(0, 6);
    if (!clean) return;
    const next = [...digits];
    if (clean.length >= 6) {
      for (let i = 0; i < 6; i++) next[i] = clean[i] || "";
      setDigits(next);
      refs.current[5]?.focus();
      return;
    }
    next[startIdx] = clean[clean.length - 1];
    setDigits(next);
    if (startIdx < 5) refs.current[startIdx + 1]?.focus();
  };

  const handlePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData?.getData("text") || "";
    fillFromString(pasted, 0);
  };

  const handleKeyDown = (idx, e) => {
    if (e.key === "Backspace") {
      e.preventDefault();
      const next = [...digits];
      if (next[idx]) {
        next[idx] = "";
        setDigits(next);
      } else if (idx > 0) {
        next[idx - 1] = "";
        setDigits(next);
        refs.current[idx - 1]?.focus();
      }
    } else if (e.key === "ArrowLeft" && idx > 0) {
      refs.current[idx - 1]?.focus();
    } else if (e.key === "ArrowRight" && idx < 5) {
      refs.current[idx + 1]?.focus();
    }
  };

  const verify = async (e) => {
    e.preventDefault();
    const code = digits.join("");
    if (code.length !== 6) {
      swal({ icon: "warning", title: "Incomplete Code", text: "Enter all 6 digits from your authenticator app." });
      return;
    }
    const raw = sessionStorage.getItem("openix_2fa_pending");
    if (!raw) { nav("/login", { replace: true }); return; }
    const creds = JSON.parse(raw);
    setBusy(true);
    try {
      const res = await apiSend("/auth/login", "POST", { ...creds, totp_code: code });
      sessionStorage.removeItem("openix_2fa_pending");
      setAuthToken(res.token);
      toast({ icon: "success", title: "2FA Verified", text: "Signed in securely." });
      nav(creds.admin_portal === true ? "/admin" : "/portal", { replace: true });
    } catch (ex) {
      setDigits(["", "", "", "", "", ""]);
      refs.current[0]?.focus();
      swal({ icon: "error", title: "Invalid 2FA Code", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Two-Factor Verification" subtitle="Enter the 6-digit code from your authenticator app.">
      {({ accent }) => (
        <form onSubmit={verify} className="space-y-5 text-xs">
          <div className="grid grid-cols-6 gap-2" onPaste={handlePaste}>
            {digits.map((d, i) => (
              <input
                key={i}
                ref={(el) => { refs.current[i] = el; }}
                type="text"
                inputMode="numeric"
                autoComplete={i === 0 ? "one-time-code" : "off"}
                aria-label={`Digit ${i + 1}`}
                maxLength={2}
                value={d}
                onChange={(e) => fillFromString(e.target.value, i)}
                onKeyDown={(e) => handleKeyDown(i, e)}
                className={`h-12 w-full rounded-lg border border-slate-300 bg-white text-center font-mono text-lg font-bold text-slate-900 focus:outline-none ${accent.ring}`}
              />
            ))}
          </div>

          <button type="submit" disabled={busy} className={`w-full h-10 inline-flex items-center justify-center gap-2 rounded-md text-white font-semibold ${accent.btn}`}>
            <ShieldCheck className="h-4 w-4" />
            {busy ? "Verifying..." : "Verify Code"}
          </button>

          <div className="text-center">
            <Link
              to="/login"
              onClick={() => sessionStorage.removeItem("openix_2fa_pending")}
              className="text-slate-500 hover:text-slate-900 font-semibold"
            >
              ← Back to Sign In
            </Link>
          </div>
        </form>
      )}
    </AuthShell>
  );
}
