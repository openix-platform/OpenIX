import React, { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { KeyRound, Mail } from "lucide-react";
import { apiSend } from "../lib/api";
import { useAlerts } from "../lib/alerts";
import AuthShell from "../components/AuthShell";
import PasswordInput from "../components/PasswordInput";

export default function ForgotPasswordPage() {
  const nav = useNavigate();
  const { swal, toast } = useAlerts();
  const [step, setStep] = useState(1);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const sendCode = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiSend("/auth/forgot-password", "POST", { email });
      toast({ icon: "success", title: "Code Sent", text: res.message });
      setStep(2);
    } catch (ex) {
      swal({ icon: "error", title: "Error", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  const resetPw = async (e) => {
    e.preventDefault();
    setBusy(true);
    try {
      const res = await apiSend("/auth/reset-password", "POST", { email, code, new_password: newPassword });
      await swal({ icon: "success", title: "Password Updated", text: res.message });
      nav("/login", { replace: true });
    } catch (ex) {
      swal({ icon: "error", title: "Reset Failed", text: ex.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell
      title="Reset Password"
      subtitle={step === 1 ? "Enter your email to receive a 6-digit verification code." : "Enter the 6-digit code sent to your email and choose a new password."}
    >
      {({ accent }) => (
        <div className="space-y-4 text-xs">
          {step === 1 ? (
            <form onSubmit={sendCode} className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">Email</label>
                <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="w-full h-10 rounded-md border border-slate-200 px-3" />
              </div>
              <button type="submit" disabled={busy} className={`w-full h-10 inline-flex items-center justify-center gap-2 rounded-md text-white font-semibold ${accent.btn}`}>
                <Mail className="h-4 w-4" />
                {busy ? "Sending..." : "Send Verification Code"}
              </button>
            </form>
          ) : (
            <form onSubmit={resetPw} className="space-y-3.5">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">6-Digit Code</label>
                <input required maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ""))} className="w-full h-10 rounded-md border border-slate-200 px-3 font-mono text-center text-base tracking-[0.3em]" />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">New Password (min 6 chars)</label>
                <PasswordInput required minLength={6} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="w-full h-10 rounded-md border border-slate-200 px-3" />
              </div>
              <button type="submit" disabled={busy} className={`w-full h-10 inline-flex items-center justify-center gap-2 rounded-md text-white font-semibold ${accent.btn}`}>
                <KeyRound className="h-4 w-4" />
                {busy ? "Updating..." : "Update Password"}
              </button>
            </form>
          )}

          <div className="pt-2 border-t border-slate-100 text-center">
            <Link to="/login" className={`font-semibold hover:underline ${accent.link}`}>
              ← Back to Sign In
            </Link>
          </div>
        </div>
      )}
    </AuthShell>
  );
}
