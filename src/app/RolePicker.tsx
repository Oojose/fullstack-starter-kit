import { Navigate } from "@/lib/router-compat";
import { ShoppingCart, Store, Handshake, ShoppingBasket, RotateCcw } from "lucide-react";
import { useRole } from "@/app/RoleContext";
import { PERSONAS } from "@/lib/demo/personas";
import { resetDemo } from "@/lib/mock-db";
import { Button } from "@/components/ui/Button";
import type { Role } from "@/types/domain";
import { routeBase } from "@/app/nav";

const GROUPS: { role: Role; title: string; icon: typeof ShoppingCart }[] = [
  { role: "buyer", title: "Buyers", icon: ShoppingCart },
  { role: "seller", title: "Sellers", icon: Store },
  { role: "agent", title: "Transporters", icon: Handshake },
  { role: "sourcer", title: "Sourcers (buy goods in markets for you)", icon: ShoppingBasket },
];

/**
 * Demo-mode stand-in for sign-in. Pick WHO you are — and open the app in a second browser tab to be someone else
 * at the same time (identity is per tab; the orders, offers and money are shared and sync live between tabs).
 */
export function RolePicker() {
  const { persona, setPersona } = useRole();
  if (persona) return <Navigate to={`/${routeBase(persona.role)}/home`} replace />;

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4 py-10">
      <div className="w-full max-w-lg">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 h-8 w-8 rounded-md bg-primary" aria-hidden />
          <h1 className="text-[22px]">Welcome to TES</h1>
          <p className="text-[13.5px] text-body">Demo mode — choose who you're acting as. <b>Open this page in a second tab</b> and choose someone else to try a deal end to end: the tabs share the same orders and update live.</p>
        </div>
        <div className="space-y-5">
          {GROUPS.map((g) => (
            <section key={g.role} aria-label={g.title}>
              <h2 className="mb-2 flex items-center gap-2 text-[13px] font-semibold text-body"><g.icon className="h-4 w-4" aria-hidden />{g.title}</h2>
              <div className="space-y-2">
                {PERSONAS.filter((p) => p.role === g.role).map((p) => (
                  <button key={p.id} onClick={() => setPersona(p.id)}
                    className="flex min-h-14 w-full items-center gap-3 rounded-card border border-border bg-surface p-3.5 text-left transition-colors duration-local hover:border-primary/40 hover:bg-primary-subtle">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary-subtle text-[13px] font-semibold text-primary" aria-hidden>{p.name[0]}</span>
                    <span><span className="block text-[13.5px] font-medium">{p.name}</span><span className="block text-[12.5px] text-body">{p.blurb}</span></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
        <div className="mt-6 text-center">
          <Button variant="ghost" onClick={() => { resetDemo(); window.location.reload(); }}><RotateCcw className="h-4 w-4" aria-hidden />Reset demo data</Button>
        </div>
      </div>
    </div>
  );
}
