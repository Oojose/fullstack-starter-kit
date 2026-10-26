import { useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import { routeBase } from "@/app/nav";

export function SignInPage() {
  const { role, loading: roleLoading } = useRole();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!roleLoading && role) return <Navigate to={(window as unknown as { __TES_ADMIN_ONLY__?: boolean }).__TES_ADMIN_ONLY__ ? "/admin" : `/${routeBase(role)}/home`} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) { setError("Supabase isn't configured in this environment."); return; }
    setSubmitting(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    if (error) { setError(error.message); return; }
    pushToast("success", "Signed in.");
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-card border border-border bg-surface p-6 shadow-subtle">
        <div className="mb-2 text-center">
          <img src="/brand/wordmark.svg" alt="TES" className="mx-auto mb-2 h-10 w-auto" />
          <h1 className="text-[20px]">Sign in to TES</h1>
        </div>
        {error && <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}
        <div>
          <label htmlFor="email" className="mb-1 block text-[13px] font-medium">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-[13px] font-medium">Password</label>
          <input id="password" type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>
        <Button type="submit" loading={submitting} className="w-full justify-center">Sign in</Button>
        <p className="text-center text-[13px] text-body">New to TES? <Link to="/sign-up" className="font-medium text-primary hover:underline">Create an account</Link></p>
      </form>
    </div>
  );
}
