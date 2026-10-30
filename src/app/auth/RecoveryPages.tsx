import { useEffect, useState } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { supabase } from "@/lib/supabase";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import { passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import { AuthLayout } from "./AuthLayout";
import { Field, PasswordInput, StrengthMeter, TextInput, isEmail } from "./fields";

/** Request a reset link. The answer is the same whether or not the email has an account, so this can't be used to discover who is registered. */
export function ForgotPasswordPage() {
  const [email, setEmail] = useState(""); const [sent, setSent] = useState(false); const [busy, setBusy] = useState(false); const [error, setError] = useState<string | null>(null);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!isEmail(email)) { setError("Enter a valid email address."); return; }
    if (!supabase) { setError("Password reset isn't available right now."); return; }
    setBusy(true); setError(null);
    await supabase.auth.resetPasswordForEmail(email.trim(), { redirectTo: `${window.location.origin}/reset-password` });
    setBusy(false); setSent(true);
  }
  if (sent) return (
    <AuthLayout title="Check your email">
      <p className="text-[14px] text-body">If an account exists for <b className="text-ink">{email}</b>, we've sent a link to reset the password. It expires soon, so use it now.</p>
      <Link to="/sign-in" className="mt-6 inline-flex text-[13px] font-medium text-primary hover:underline">Back to sign in</Link>
    </AuthLayout>
  );
  return (
    <AuthLayout title="Reset your password" subtitle="Enter your email and we'll send you a reset link.">
      <form onSubmit={submit} className="space-y-5" noValidate>
        <Field label="Email" error={error}>{(p) => <TextInput {...p} type="email" name="email" autoComplete="username" inputMode="email" autoFocus required value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} />}</Field>
        <Button type="submit" loading={busy} className="w-full justify-center">Send reset link</Button>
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
    supabase.auth.getSession().then(({ data }) => { if (data.session) setReady(true); setChecked(true); });
    return () => sub.subscription.unsubscribe();
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const problem = passwordProblem(pw, pw); if (problem) { setError(problem); return; }
    if (!supabase) return;
    setBusy(true); setError(null);
    const { error } = await supabase.auth.updateUser({ password: pw });
    setBusy(false);
    if (error) { setError(/same/i.test(error.message) ? "Choose a password you haven't used before." : /password/i.test(error.message) ? error.message : "We couldn't update your password. Request a new link and try again."); return; }
    pushToast("success", "Password updated."); nav("/", { replace: true });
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
