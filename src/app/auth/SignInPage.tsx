import { useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import { routeBase } from "@/app/nav";
import { ArrowLeft } from "lucide-react";
import { AuthLayout } from "./AuthLayout";
import { Field, PasswordInput, TextInput, isEmail } from "./fields";

/** Identifier-first sign-in (email, then password): the pattern Google, Microsoft and Palantir use. Errors never reveal whether an email has an account. */
export function SignInPage() {
  const { role, loading: roleLoading } = useRole();
  const [step, setStep] = useState<"email" | "password">("email");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [unconfirmed, setUnconfirmed] = useState(false);

  if (!roleLoading && role) return <Navigate to={`/${routeBase(role)}/home`} replace />;

  function next(e: React.FormEvent) {
    e.preventDefault();
    if (!isEmail(email)) { setError("Enter a valid email address."); return; }
    setError(null); setStep("password");
  }
  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) { setError("Sign-in isn't available right now."); return; }
    setSubmitting(true); setError(null); setUnconfirmed(false);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setSubmitting(false);
    if (error) {
      if (/not confirmed/i.test(error.message)) { setUnconfirmed(true); setError("Confirm your email first. We sent you a link when you signed up."); }
      else if (/invalid login|invalid credentials/i.test(error.message)) setError("Incorrect email or password.");
      else if (/rate|too many/i.test(error.message)) setError("Too many attempts. Wait a minute and try again.");
      else setError("We couldn't sign you in. Try again.");
      return;
    }
    pushToast("success", "Signed in.");
  }
  async function resend() {
    if (!supabase) return;
    const { error } = await supabase.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: window.location.origin } });
    pushToast(error ? "error" : "success", error ? "Couldn't resend right now. Try again shortly." : "Confirmation email sent.");
  }

  return (
    <AuthLayout title="Sign in" subtitle={step === "email" ? "Use your TES account." : undefined}>
      {step === "email" ? (
        <form onSubmit={next} className="space-y-5" noValidate>
          <Field label="Email" error={error}>{(p) => <TextInput {...p} type="email" name="email" autoComplete="username" inputMode="email" autoFocus required value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} />}</Field>
          <Button type="submit" className="w-full justify-center">Continue</Button>
          <p className="text-center text-[13px] text-body">New to TES? <Link to="/sign-up" className="font-medium text-primary hover:underline">Create an account</Link></p>
        </form>
      ) : (
        <form onSubmit={submit} className="space-y-5">
          <button type="button" onClick={() => { setStep("email"); setError(null); setPassword(""); }} className="inline-flex max-w-full items-center gap-2 rounded-full border border-border px-3 py-1.5 text-[13px] text-ink hover:bg-canvas">
            <ArrowLeft className="h-3.5 w-3.5 shrink-0" aria-hidden /><span className="truncate">{email}</span><span className="sr-only">Use a different email</span>
          </button>
          <input type="email" name="email" autoComplete="username" value={email} readOnly hidden />
          <Field label="Password" error={error}>{(p) => <PasswordInput {...p} name="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} />}</Field>
          {unconfirmed && <button type="button" onClick={resend} className="text-[13px] font-medium text-primary hover:underline">Resend confirmation email</button>}
          <div className="flex items-center justify-between gap-3">
            <Link to="/forgot-password" className="text-[13px] font-medium text-primary hover:underline">Forgot password?</Link>
            <Button type="submit" loading={submitting || roleLoading} disabled={!password}>Sign in</Button>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
