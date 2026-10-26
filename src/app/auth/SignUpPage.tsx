import { useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { ShoppingCart, Store, Handshake, ShoppingBasket } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { clsx } from "clsx";
import type { Role } from "@/types/domain";
import { routeBase } from "@/app/nav";

const ROLES: { role: Role; label: string; icon: typeof ShoppingCart }[] = [
  { role: "buyer", label: "Buyer", icon: ShoppingCart },
  { role: "seller", label: "Seller", icon: Store },
  { role: "agent", label: "Transporter", icon: Handshake },
  { role: "sourcer", label: "Sourcer", icon: ShoppingBasket },
];

/**
 * §10 production flow: sign up -> choose role -> create authenticated account -> the
 * `handle_new_user` trigger creates the profile row from this signup metadata -> land in the
 * role's app. The role is fixed at signup time; changing it later is a controlled server-side
 * process, not something this form (or any later browser action) can do.
 */
export function SignUpPage() {
  const { role: currentRole, loading: roleLoading } = useRole();
  const [role, setRole] = useState<Role>("buyer");
  const [displayName, setDisplayName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [checkEmail, setCheckEmail] = useState(false);

  if (!roleLoading && currentRole) return <Navigate to={`/${routeBase(currentRole)}/home`} replace />;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!supabase) { setError("Supabase isn't configured in this environment."); return; }
    setSubmitting(true); setError(null);
    const { error } = await supabase.auth.signUp({
      email, password, options: { data: { role, display_name: displayName } },
    });
    setSubmitting(false);
    if (error) { setError(error.message); return; }
    setCheckEmail(true);
  }

  if (checkEmail) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-canvas px-4 text-center">
        <div className="max-w-sm rounded-card border border-border bg-surface p-6 shadow-subtle">
          <h1 className="mb-2 text-[18px]">Check your email</h1>
          <p className="text-[13.5px] text-body">We sent a confirmation link to {email}. Once confirmed, sign in to enter TES.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <form onSubmit={submit} className="w-full max-w-sm space-y-4 rounded-card border border-border bg-surface p-6 shadow-subtle">
        <div className="mb-2 text-center">
          <img src="/brand/wordmark.svg" alt="TES" className="mx-auto mb-2 h-10 w-auto" />
          <h1 className="text-[20px]">Create your TES account</h1>
        </div>
        {error && <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}

        <div>
          <p className="mb-1.5 text-[13px] font-medium">I'm a…</p>
          <div className="grid grid-cols-3 gap-2">
            {ROLES.map((r) => (
              <button key={r.role} type="button" onClick={() => setRole(r.role)}
                className={clsx("flex flex-col items-center gap-1 rounded-control border px-2 py-2.5 text-[12.5px] font-medium",
                  role === r.role ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body hover:bg-canvas")}>
                <r.icon className="h-4 w-4" />{r.label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="name" className="mb-1 block text-[13px] font-medium">Name / business name</label>
          <input id="name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>
        <div>
          <label htmlFor="email" className="mb-1 block text-[13px] font-medium">Email</label>
          <input id="email" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-[13px] font-medium">Password</label>
          <input id="password" type="password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-[13.5px]" />
        </div>
        <Button type="submit" loading={submitting} className="w-full justify-center">Create account</Button>
        <p className="text-center text-[13px] text-body">Already have an account? <Link to="/sign-in" className="font-medium text-primary hover:underline">Sign in</Link></p>
      </form>
    </div>
  );
}
