import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/Button";
import { Field, TextInput } from "@/app/auth/fields";

const CODE_LENGTH = 6;

/** Six digits from the authenticator app. `onSubmit` returns an error message, or null when the code was accepted. */
export function CodeForm({ submitLabel, onSubmit }: { submitLabel: string; onSubmit: (code: string) => Promise<string | null> }) {
  const [code, setCode] = useState(""); const [error, setError] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  async function submit(e: FormEvent) {
    e.preventDefault(); if (code.length !== CODE_LENGTH || busy) return;
    setBusy(true); setError(null);
    const problem = await onSubmit(code).catch((err: Error) => err.message);
    setBusy(false);
    if (problem) { setError(problem); setCode(""); }
  }
  return (
    <form onSubmit={submit} className="space-y-3" noValidate>
      <Field label="6-digit code" error={error}>
        {(p) => <TextInput {...p} name="code" inputMode="numeric" autoComplete="one-time-code" maxLength={CODE_LENGTH} autoFocus value={code} onChange={(e) => { setCode(e.target.value.replace(/\D/g, "")); setError(null); }} />}
      </Field>
      <Button type="submit" loading={busy} disabled={code.length !== CODE_LENGTH}>{submitLabel}</Button>
    </form>
  );
}
