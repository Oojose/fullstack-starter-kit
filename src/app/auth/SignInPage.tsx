import { useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { pushToast } from "@/lib/toast-store";
import { routeBase } from "@/app/nav";
import { AuthLayout } from "./AuthLayout";
import { Eye, EyeOff, ArrowRight } from "lucide-react";

export function SignInPage() {
  const { role, loading: roleLoading } = useRole();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  if (!roleLoading && role) return <Navigate to={`/${routeBase(role)}/home`} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) { setError("Supabase isn't configured in this environment."); return; }
    setSubmitting(true); setError(null);
    const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
    setSubmitting(false);
    if (error) { setError(error.message); return; }
    pushToast("success", "Signed in.");
  }

  return (
    <AuthLayout title="Sign in to TES">
      <form onSubmit={submit} className="space-y-5">
        {error && <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}
        <div>
          <label htmlFor="email" className="mb-1 block text-[13px] font-medium">Email</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-body" />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-[13px] font-medium">Password</label>
          <div className="relative"><input id="password" type={showPassword ? "text" : "password"} autoComplete="current-password" required value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-control border border-border py-2 pl-3 pr-12 text-body" />
            <Button variant="ghost" type="button" aria-label={showPassword ? "Hide password" : "Show password"} title={showPassword ? "Hide password" : "Show password"} onClick={() => setShowPassword(!showPassword)} className="absolute right-0 top-0 w-11 px-0">{showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}</Button></div>
        </div>
        <Button type="submit" loading={submitting || roleLoading} className="w-full justify-center">Sign in<ArrowRight className="h-4 w-4" /></Button>
        <p className="text-center text-[13px] text-body">New to TES? <Link to="/sign-up" className="font-medium text-primary hover:underline">Create an account</Link></p>
      </form>
    </AuthLayout>
  );
}
