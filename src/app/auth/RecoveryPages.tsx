import { useEffect, useState } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import { passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import { AuthLayout } from "./AuthLayout";
import { Field, PasswordInput, StrengthMeter, TextInput } from "./fields";
import { OtpStep } from "./OtpStep";
import { parseIdentifier } from "./identifier";

/**
 * Request a reset. An email gets a link; a phone number gets a text-message code, which signs the person in so they can set a new password on the next screen.
 * The answer is the same whether or not the account exists, so this can't be used to discover who is registered.
 */
export function ForgotPasswordPage() {
  const nav = useNavigate();
  const [identifier, setIdentifier] = useState("");
  const [step, setStep] = useState<"ask" | "link-sent" | "code">("ask");
  const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  const parsed = parseIdentifier(identifier);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!parsed) { setError("Enter your phone number or email address."); return; }
    if (!supabase) { setError("Password reset isn't available right now."); return; }
    setBusy(true); setError(null);
    try {
      const { error: requestError } = parsed.kind === "phone"
        ? await supabase.auth.signInWithOtp({ phone: parsed.phone, options: { shouldCreateUser: false } })
        : await supabase.auth.resetPasswordForEmail(parsed.email, { redirectTo: `${window.location.origin}/reset-password` });
      // Account-specific errors must not reveal whether the identifier exists.
      // Transport and rate-limit errors are safe to report and can be retried.
      if (requestError && (requestError.status === 429 || (requestError.status ?? 0) >= 500 || requestError.name === "AuthRetryableFetchError")) {
        setError(requestError.status === 429 ? "Too many requests. Wait a minute and try again." : "We couldn't send your request. Check your connection and try again.");
        return;
      }
      setStep(parsed.kind === "phone" ? "code" : "link-sent");
    } catch {
      setError("We couldn't send your request. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  async function verifyCode(token: string): Promise<string | null> {
    if (!supabase || parsed?.kind !== "phone") return "Password reset isn't available right now.";
    try {
      const { error: err } = await supabase.auth.verifyOtp({ phone: parsed.phone, token, type: "sms" });
      if (err) return "That code is wrong or has expired. Check it or ask for a new one.";
      nav("/reset-password", { replace: true });
      return null;
    } catch {
      return "We couldn't check your code. Check your connection and try again.";
    }
  }
  async function resendCode(): Promise<boolean> {
    if (!supabase || parsed?.kind !== "phone") return false;
    try {
      const { error: err } = await supabase.auth.signInWithOtp({ phone: parsed.phone, options: { shouldCreateUser: false } });
      return !err;
    } catch {
      return false;
    }
  }

  if (step === "code" && parsed?.kind === "phone") return <OtpStep phone={parsed.phone} title="Enter the code" onVerify={verifyCode} onResend={resendCode} onBack={() => setStep("ask")} />;
  if (step === "link-sent") return (
    <AuthLayout title="Check your email">
      <p className="text-[14px] text-body">If an account exists for <b className="text-ink">{identifier.trim()}</b>, we've sent a link to reset the password. It expires soon, so use it now.</p>
      <Link to="/sign-in" className="mt-6 inline-flex text-[13px] font-medium text-primary hover:underline">Back to sign in</Link>
    </AuthLayout>
  );
  return (
    <AuthLayout title="Reset your password" subtitle="Enter your phone number or email. We'll send you a code or a link.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Phone number or email" error={error}>{(p) => <TextInput {...p} name="identifier" autoComplete="username" autoCapitalize="none" spellCheck={false} autoFocus required value={identifier} onChange={(e) => { setIdentifier(e.target.value); setError(null); }} />}</Field>
        <Button type="submit" loading={busy} className="w-full justify-center">Send code or link</Button>
        <p className="text-center text-[13px]"><Link to="/sign-in" className="font-medium text-primary hover:underline">Back to sign in</Link></p>
      </form>
    </AuthLayout>
  );
}

/** Landing page of the emailed link: Supabase turns the link into a short-lived recovery session; only then can a new password be set. */
export function ResetPasswordPage() {
  const nav = useNavigate();
  const [ready, setReady] = useState(false); const [checked, setChecked] = useState(false);
  const [pw, setPw] = useState(""); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!supabase) { setChecked(true); return; }
    const { data: sub } = supabase.auth.onAuthStateChange((event) => { if (event === "PASSWORD_RECOVERY") { setReady(true); setChecked(true); } });
    let active = true;
    supabase.auth.getSession().then(({ data, error: sessionError }) => {
      if (!active) return;
      if (!sessionError && data.session) setReady(true);
      setChecked(true);
    }).catch(() => { if (active) setChecked(true); });
    return () => { active = false; sub.subscription.unsubscribe(); };
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(pw, pw); if (problem) { setError(problem); return; }
    if (!supabase || !ready || !checked || busy) return;
    setBusy(true); setError(null);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password: pw });
      if (updateError) { setError(/same/i.test(updateError.message) ? "Choose a password you haven't used before." : /password/i.test(updateError.message) ? updateError.message : "We couldn't update your password. Request a new link and try again."); return; }
      pushToast("success", "Password updated."); nav("/", { replace: true });
    } catch {
      setError("We couldn't update your password. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }
  if (checked && !ready) return (
    <AuthLayout title="This link has expired">
      <p className="text-[14px] text-body">Reset links work once and expire quickly. Request a new one to continue.</p>
      <Link to="/forgot-password" className="mt-6 inline-flex min-h-11 items-center rounded-control bg-primary px-3.5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover">Request a new link</Link>
    </AuthLayout>
  );
  return (
    <AuthLayout title="Choose a new password">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="New password" error={error} hint={`At least ${MIN_PASSWORD_LENGTH} characters with a letter and a number.`}>{(p) => <><PasswordInput {...p} name="password" autoComplete="new-password" autoFocus required minLength={MIN_PASSWORD_LENGTH} value={pw} onChange={(e) => { setPw(e.target.value); setError(null); }} /><StrengthMeter password={pw} /></>}</Field>
        <Button type="submit" loading={busy || !checked} className="w-full justify-center">Update password</Button>
      </form>
    </AuthLayout>
  );
}
