import { Navigate } from "@/lib/router-compat";
import { ShoppingCart, Store, Handshake, ShoppingBasket, RotateCcw } from "lucide-react";
import { useRole } from "@/app/RoleContext";
import { PERSONAS } from "@/lib/demo/personas";
import { resetDemo } from "@/lib/mock-db";
import { Button } from "@/components/ui/Button";
import type { Role } from "@/types/domain";
import { routeBase } from "@/app/nav";
import { Brand } from "@/components/ui/Brand";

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
    <div className="grid min-h-screen bg-canvas lg:grid-cols-[minmax(0,420px)_1fr]">
      <aside className="flex flex-col justify-between bg-navigation p-8 text-navigation-foreground lg:p-10">
        <div className="[&_*]:text-navigation-foreground"><Brand /></div>
        <div className="my-10 lg:my-0">
          <p className="text-[12px] font-semibold uppercase tracking-[0.14em] text-navigation-muted">Sample workspace</p>
          <h1 className="mt-3 text-[28px] leading-tight text-navigation-foreground">Trade, escrow and delivery in one place.</h1>
          <p className="mt-3 max-w-sm text-[14px] text-navigation-muted">Choose an account to explore. Open a second tab to act as another party — orders and payments sync live.</p>
        </div>
        <Button variant="ghost" className="self-start text-navigation-muted hover:bg-navigation-active hover:text-navigation-foreground" onClick={() => { resetDemo(); window.location.reload(); }}><RotateCcw className="h-4 w-4" aria-hidden />Reset sample data</Button>
      </aside>
      <main className="px-4 py-8 sm:px-8 lg:px-12 lg:py-12">
        <div className="mx-auto max-w-4xl space-y-8">
          {GROUPS.map((g) => (
            <section key={g.role} aria-label={g.title}>
              <h2 className="mb-3 flex items-center gap-2 text-[12px] font-semibold uppercase tracking-[0.08em] text-body"><g.icon className="h-4 w-4" aria-hidden />{g.title}</h2>
              <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                {PERSONAS.filter((p) => p.role === g.role).map((p) => (
                  <button key={p.id} onClick={() => setPersona(p.id)}
                    className="group flex min-h-16 w-full items-center gap-3 rounded-card border border-border bg-surface p-3.5 text-left transition-colors duration-local hover:border-primary hover:bg-primary-subtle focus-visible:outline-2 focus-visible:outline-primary">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-control bg-primary-subtle text-[13px] font-semibold text-primary group-hover:bg-surface" aria-hidden>{p.name[0]}</span>
                    <span className="min-w-0"><span className="block truncate text-[13.5px] font-medium text-ink">{p.name}</span><span className="block truncate text-[12.5px] text-body">{p.blurb}</span></span>
                  </button>
                ))}
              </div>
            </section>
          ))}
        </div>
      </main>
    </div>
  );
}
