import { Link, useNavigate } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, LogOut, Sparkles } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { ScreenHeader } from "@/components/ui/ScreenHeader";
import { RoleSwitcher } from "@/components/ui/RoleSwitcher";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { useRole } from "@/app/RoleContext";
import { NAV_BY_ROLE, ROLE_LABEL, groupedNav, mobileTabs, routeBase } from "@/app/nav";
import { profilesRepository } from "@/lib/repositories";

/**
 * The Profile tab on a phone. It holds everything that is not a core action: money, analytics, finding people, trust and safety, help and settings.
 * (The bottom bar is kept for core actions only.)
 */
export function ProfileHubPage() {
  const { role, signOut, userId } = useRole();
  const navigate = useNavigate();
  const me = useQuery({ queryKey: ["me", userId], queryFn: () => profilesRepository.me(), staleTime: 5 * 60_000, enabled: Boolean(userId) });
  if (!role) return null;
  const onBar = new Set([...mobileTabs(role).left, ...mobileTabs(role).right].map((i) => i.href));
  const groups = groupedNav(NAV_BY_ROLE[role].filter((i) => !onBar.has(i.href)));
  const name = me.data?.displayName;

  return (
    <div className="mx-auto w-full max-w-2xl space-y-5">
      <ScreenHeader eyebrow="YOUR ACCOUNT" title="Profile & settings" description="Manage your workspace, account preferences, trust and safety, and the tools you use every day." />
      <Card className="flex items-center gap-3 border-border/75 bg-surface p-4">
        <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-canvas text-[18px] font-semibold text-ink" aria-hidden>{(name || ROLE_LABEL[role])[0]}</span>
        <div className="min-w-0">
          {me.isLoading ? <Skeleton className="h-5 w-32" /> : <h1 className="truncate text-[17px]">{name || ROLE_LABEL[role]}</h1>}
          <p className="text-[13px] text-body">{ROLE_LABEL[role]}</p>
          {me.isError && <button type="button" onClick={() => void me.refetch()} className="mt-1 text-left text-[12px] font-medium text-primary hover:underline">Retry profile details</button>}
        </div>
      </Card>
      <Card className="p-1.5"><RoleSwitcher /></Card>
      <Link to={`/${routeBase(role)}/welcome`} className="flex min-h-12 items-center gap-3 rounded-2xl border border-border/75 bg-surface px-4 text-[14.5px] transition-colors hover:bg-canvas">
        <Sparkles className="h-5 w-5 text-primary" aria-hidden /><span className="flex-1">Account setup<span className="block text-[12.5px] text-body">Manage alerts, payout details and account security</span></span><ChevronRight className="h-4 w-4 text-body" aria-hidden />
      </Link>
      {groups.map((g) => (
        <section key={g.group} aria-labelledby={`pf-${g.group}`}>
          <h2 id={`pf-${g.group}`} className="px-1 pb-1 text-[12px] font-semibold uppercase tracking-wide text-body">{g.label}</h2>
          <Card className="divide-y divide-border p-0">
            {g.items.map((i) => (
              <Link key={i.href} to={i.href} className="flex min-h-12 items-center gap-3 px-4 text-[14.5px] hover:bg-canvas">
                <i.icon className="h-5 w-5 text-body" aria-hidden /><span className="flex-1">{i.label}</span><ChevronRight className="h-4 w-4 text-body" aria-hidden />
              </Link>
            ))}
          </Card>
        </section>
      ))}
      <button onClick={async () => { await signOut(); navigate("/sign-in"); }} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-control border border-border text-[14.5px] font-medium text-danger hover:bg-danger-subtle">
        <LogOut className="h-4 w-4" aria-hidden />Sign out
      </button>
    </div>
  );
}
