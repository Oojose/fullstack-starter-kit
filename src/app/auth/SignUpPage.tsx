import { useEffect, useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { ShoppingCart, Store, Handshake, ShoppingBasket, ArrowLeft, MailCheck, Info } from "lucide-react";
import { clsx } from "clsx";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import type { Role } from "@/types/domain";
import { routeBase } from "@/app/nav";
import { passwordProblem, MIN_PASSWORD_LENGTH } from "@/lib/passwordPolicy";
import { LEGAL } from "@/features/legal/config";
import { AuthLayout } from "./AuthLayout";
import { Field, PasswordInput, StrengthMeter, TextInput, isEmail } from "./fields";
import { normalizeUsername, usernameProblem } from "./identifier";

const ROLES: { role: Role; label: string; text: string; icon: typeof ShoppingCart }[] = [
  { role: "buyer", label: "Buyer", text: "Place orders and follow payment status.", icon: ShoppingCart },
  { role: "seller", label: "Seller", text: "Receive orders and track payment status.", icon: Store },
  { role: "agent", label: "Transporter", text: "Accept delivery work and track each job.", icon: Handshake },
  { role: "sourcer", label: "Sourcer", text: "Find goods on behalf of buyers.", icon: ShoppingBasket },
];

function PaymentStatusNotice() {
  return (
    <div role="note" className="flex items-start gap-2 rounded-control border border-warning/20 bg-warning-subtle px-3 py-2.5 text-[12.5px] leading-relaxed text-body">
      <Info className="mt-0.5 h-4 w-4 shrink-0 text-warning" aria-hidden />
      <span><b className="font-semibold text-ink">Payment status:</b> Live payments are not available yet. Test checkout does not collect real money.</span>
    </div>
  );
}

/**
 * Production flow: choose how you'll use TES -> your details -> confirm your email address.
 * Every new account is created with email and a chosen username. A phone number may be chosen as the username, but it is not a verified contact number.
 * The `handle_new_user` trigger creates the profile (and username) from this metadata.
 * Phone-number registration is intentionally deferred; the account type is fixed at sign-up.
 */
export function SignUpPage() {
  const { role: currentRole, loading: roleLoading } = useRole();
  const [step, setStep] = useState<"type" | "details" | "sent">("type");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>("buyer");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<{ name?: string; email?: string; username?: string; password?: string; agree?: string; form?: string }>({});
  const [cooldown, setCooldown] = useState(0);
  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown(cooldown - 1), 1000); return () => clearTimeout(t); }, [cooldown]);

  if (!roleLoading && currentRole) return <Navigate to={`/${routeBase(currentRole)}/home`} replace />;

  const metadata = () => ({ role, display_name: displayName.trim(), terms_version: LEGAL.version, terms_accepted_at: new Date().toISOString() });

  function validate(): typeof errors {
    const er: typeof errors = {};
    if (displayName.trim().length < 2) er.name = "Enter your name or business name.";
    if (!isEmail(email)) er.email = "Enter a valid email address.";
    const problem = usernameProblem(username); if (problem) er.username = problem;
    const pwProblem = passwordProblem(password, password); if (pwProblem) er.password = pwProblem;
    if (!agreed) er.agree = "Please agree to continue.";
    return er;
  }

  /** Why a sign-up was refused, as a message beside the field it is about. */
  function explain(message: string): typeof errors {
    if (/username|profiles_username/i.test(message) && /taken|already|duplicate|unique/i.test(message)) return { username: "That username is taken. Choose another." };
    if (/registered|already/i.test(message)) return { email: "An account with this email already exists. Sign in instead." };
    if (/password/i.test(message)) return { password: message };
    return { form: "We couldn't create your account. Check your details and try again." };
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const er = validate();
    setErrors(er); if (Object.keys(er).length) return;
    if (!supabase) { setErrors({ form: "Sign-up isn't available right now." }); return; }
    setSubmitting(true);
    const { error } = await supabase.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: window.location.origin, data: { ...metadata(), username: normalizeUsername(username) } },
    });
    setSubmitting(false);
    if (error) { setErrors(explain(error.message)); return; }
    setStep("sent"); setCooldown(30);
  }
  async function resend() {
    if (!supabase || cooldown > 0) return;
    const { error } = await supabase.auth.resend({ type: "signup", email: email.trim(), options: { emailRedirectTo: window.location.origin } });
    pushToast(error ? "error" : "success", error ? "Couldn't resend right now. Try again shortly." : "Confirmation email sent.");
    setCooldown(30);
  }

  if (step === "sent") return (
    <AuthLayout title="Check your email">
      <div className="space-y-5">
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-subtle"><MailCheck className="h-5 w-5 text-primary" aria-hidden /></span>
        <p className="text-[14px] text-body">We sent a confirmation link to <b className="text-ink">{email}</b>. Open it, then sign in to enter TES.</p>
        <div className="flex flex-wrap items-center gap-3">
          <Link to="/sign-in" className="inline-flex min-h-11 items-center rounded-control bg-primary px-3.5 text-[14px] font-medium text-primary-foreground hover:bg-primary-hover">Go to sign in</Link>
          <button type="button" onClick={resend} disabled={cooldown > 0} className="text-[13px] font-medium text-primary hover:underline disabled:text-body disabled:no-underline">{cooldown > 0 ? `Resend email in ${cooldown}s` : "Resend email"}</button>
        </div>
        <p className="text-[12.5px] text-body">Nothing in your inbox? Check spam, or make sure {email} is spelled correctly.</p>
      </div>
    </AuthLayout>
  );

  if (step === "type") return (
    <AuthLayout title="Create your account" subtitle="How will you use TES?">
      <div className="space-y-4">
        <PaymentStatusNotice />
        <div className="space-y-3" role="radiogroup" aria-label="Account type">
        {ROLES.map((r) => (
          <button key={r.role} type="button" role="radio" aria-checked={role === r.role} onClick={() => setRole(r.role)}
            className={clsx("flex w-full items-center gap-3.5 rounded-card border p-3.5 text-left transition-colors duration-local", role === r.role ? "border-primary bg-primary-subtle" : "border-border hover:bg-canvas")}>
            <span className={clsx("flex h-10 w-10 shrink-0 items-center justify-center rounded-control", role === r.role ? "bg-primary text-primary-foreground" : "bg-canvas text-body")}><r.icon className="h-5 w-5" aria-hidden /></span>
            <span><span className="block text-[14px] font-semibold text-ink">{r.label}</span><span className="block text-[13px] text-body">{r.text}</span></span>
          </button>
        ))}
        </div>
      </div>
      <Button className="mt-6 w-full justify-center" onClick={() => setStep("details")}>Continue</Button>
      <p className="mt-5 text-center text-[13px] text-body">Already have an account? <Link to="/sign-in" className="font-medium text-primary hover:underline">Sign in</Link></p>
    </AuthLayout>
  );

  return (
    <AuthLayout title="Your details" subtitle={`Creating a ${ROLES.find((r) => r.role === role)?.label} account.`}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <button type="button" onClick={() => setStep("type")} className="inline-flex items-center gap-1.5 text-[13px] font-medium text-primary hover:underline"><ArrowLeft className="h-3.5 w-3.5" aria-hidden />Change account type</button>
        <PaymentStatusNotice />
        {errors.form && <p role="alert" className="rounded-control bg-danger-subtle px-3 py-2 text-[13px] text-danger">{errors.form}</p>}
        <Field label="Name or business name" error={errors.name} hint="Use your legal name — it must match your bank account to withdraw.">{(p) => <TextInput {...p} name="name" autoComplete="name" autoFocus required value={displayName} onChange={(e) => setDisplayName(e.target.value)} />}</Field>
        <Field label="Email" error={errors.email} hint="Use an email address you can open. We'll send a confirmation link.">{(p) => <TextInput {...p} type="email" name="email" autoComplete="email" inputMode="email" required value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
        <Field label="Username" error={errors.username} hint="Choose how people will find you. Use 3–20 letters, digits or underscores, or a valid phone number. A phone-style username is not verified as your contact number.">{(p) => <TextInput {...p} name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required value={username} onChange={(e) => setUsername(e.target.value)} />}</Field>
        <Field label="Password" error={errors.password} hint={`At least ${MIN_PASSWORD_LENGTH} characters with a letter and a number. A longer phrase is stronger.`}>{(p) => <><PasswordInput {...p} name="password" autoComplete="new-password" required minLength={MIN_PASSWORD_LENGTH} value={password} onChange={(e) => setPassword(e.target.value)} /><StrengthMeter password={password} /></>}</Field>
        <div>
          <label className="flex items-start gap-2.5 text-[13px] leading-relaxed text-ink">
            <input type="checkbox" className="mt-1 h-4 w-4 shrink-0 accent-[var(--color-primary)]" checked={agreed} onChange={(e) => { setAgreed(e.target.checked); setErrors((x) => ({ ...x, agree: undefined })); }} aria-invalid={Boolean(errors.agree)} aria-describedby={errors.agree ? "agree-err" : undefined} />
            <span>I agree to the <a href="/terms" target="_blank" rel="noopener" className="font-medium text-primary hover:underline">Terms<span className="sr-only"> (opens in a new tab)</span></a> and <a href="/privacy" target="_blank" rel="noopener" className="font-medium text-primary hover:underline">Privacy policy<span className="sr-only"> (opens in a new tab)</span></a>. I understand that TES does not hold customer funds; the payment provider shown on an order handles any supported payment or escrow arrangement under its own terms. TES records the order and dispute outcome, and considers only evidence kept inside TES.</span>
          </label>
          {errors.agree && <p id="agree-err" role="alert" className="mt-1.5 text-[12.5px] text-danger">{errors.agree}</p>}
        </div>
        <Button type="submit" loading={submitting} className="w-full justify-center">Create account</Button>
        <p className="text-center text-[13px] text-body">Already have an account? <Link to="/sign-in" className="font-medium text-primary hover:underline">Sign in</Link></p>
      </form>
    </AuthLayout>
  );
}
