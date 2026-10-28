import { useState } from "react";
import { Link, Navigate } from "@/lib/router-compat";
import { ShoppingCart, Store, Handshake, ShoppingBasket } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { useRole } from "@/app/RoleContext";
import { Button } from "@/components/ui/Button";
import { clsx } from "clsx";
import type { Role } from "@/types/domain";
import { routeBase } from "@/app/nav";
import { AuthLayout } from "./AuthLayout";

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
      email: email.trim(), password, options: { emailRedirectTo: window.location.origin, data: { role, display_name: displayName.trim() } },
    });
    setSubmitting(false);
    if (error) { setError(error.message); return; }
    setCheckEmail(true);
  }

  if (checkEmail) {
    return (
      <AuthLayout title="Check your email">
        <p className="text-body">We sent a confirmation link to {email}. Once confirmed, sign in to enter TES.</p>
        <Link to="/sign-in" className="mt-6 inline-flex text-primary">Back to sign in →</Link>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create your account">
      <form onSubmit={submit} className="space-y-5">
        {error && <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</p>}

        <div>
          <p className="mb-2 text-[13px] font-medium">Account type</p>
          <div className="grid grid-cols-2 gap-2">
            {ROLES.map((r) => (
              <Button variant="secondary" key={r.role} type="button" aria-pressed={role === r.role} onClick={() => setRole(r.role)}
                className={clsx("flex items-center gap-2 rounded-control border px-2 py-3 text-[13px] font-medium",
                  role === r.role ? "border-primary/40 bg-primary-subtle text-primary" : "border-border text-body hover:bg-canvas")}>
                <r.icon className="h-4 w-4" />{r.label}
              </Button>
            ))}
          </div>
        </div>
        <div>
          <label htmlFor="name" className="mb-1 block text-[13px] font-medium">Name / business name</label>
          <input id="name" autoComplete="name" required value={displayName} onChange={(e) => setDisplayName(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-body" />
        </div>
        <div>
          <label htmlFor="email" className="mb-1 block text-[13px] font-medium">Email</label>
          <input id="email" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-body" />
        </div>
        <div>
          <label htmlFor="password" className="mb-1 block text-[13px] font-medium">Password</label>
          <input id="password" type="password" autoComplete="new-password" required minLength={8} value={password} onChange={(e) => setPassword(e.target.value)} className="w-full rounded-control border border-border px-3 py-2 text-body" />
          <p className="mt-1.5 text-meta text-body">At least 8 characters.</p>
        </div>
        <Button type="submit" loading={submitting} className="w-full justify-center">Create account</Button>
        <p className="text-center text-[13px] text-body">Already have an account? <Link to="/sign-in" className="font-medium text-primary hover:underline">Sign in</Link></p>
      </form>
    </AuthLayout>
  );
}
