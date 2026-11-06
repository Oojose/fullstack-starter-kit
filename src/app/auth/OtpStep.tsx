import { useEffect, useState } from "react";
import { MessageSquareText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { AuthLayout } from "./AuthLayout";
import { Field, TextInput } from "./fields";

const CODE_LENGTH = 6;

/** "Enter the code we texted you." Used after phone sign-up and for phone password reset. The caller supplies how to verify and how to resend. */
export function OtpStep({ phone, title, onVerify, onResend, onBack }: {
  phone: string; title: string;
  onVerify: (code: string) => Promise<string | null>;   // returns an error message, or null on success
  onResend: () => Promise<boolean>;
  onBack: () => void;
}) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(30);
  useEffect(() => { if (cooldown <= 0) return; const t = setTimeout(() => setCooldown(cooldown - 1), 1000); return () => clearTimeout(t); }, [cooldown]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== CODE_LENGTH) { setError(`Enter the ${CODE_LENGTH}-digit code.`); return; }
    setBusy(true); setError(null);
    const problem = await onVerify(code);
    setBusy(false);
    if (problem) setError(problem);
  }
  async function resend() {
    if (cooldown > 0) return;
    setCooldown(30);
    if (!(await onResend())) setError("We couldn't send a new code right now. Try again shortly.");
  }

  return (
    <AuthLayout title={title}>
      <form onSubmit={submit} className="space-y-5" noValidate>
        <span className="flex h-11 w-11 items-center justify-center rounded-full bg-primary-subtle"><MessageSquareText className="h-5 w-5 text-primary" aria-hidden /></span>
        <p className="text-[14px] text-body">We sent a {CODE_LENGTH}-digit code to <b className="text-ink">{phone}</b>.</p>
        <Field label="Code" error={error}>{(p) => <TextInput {...p} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={CODE_LENGTH} autoFocus required value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setError(null); }} />}</Field>
        <Button type="submit" loading={busy} disabled={code.length !== CODE_LENGTH} className="w-full justify-center">Confirm</Button>
        <div className="flex items-center justify-between gap-3 text-[13px]">
          <button type="button" onClick={onBack} className="font-medium text-primary hover:underline">Wrong number?</button>
          <button type="button" onClick={resend} disabled={cooldown > 0} className="font-medium text-primary hover:underline disabled:text-body disabled:no-underline">{cooldown > 0 ? `Resend code in ${cooldown}s` : "Resend code"}</button>
        </div>
      </form>
    </AuthLayout>
  );
}
