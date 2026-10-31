import { useState } from "react";
import { Check, Plus } from "lucide-react";
import { useRole } from "@/app/RoleContext";
import { ROLE_LABEL, routeBase } from "@/app/nav";
import { useNavigate } from "@/lib/router-compat";
import { pushToast } from "@/lib/toast-store";
import type { Role } from "@/types/domain";

const ALL: Role[] = ["buyer", "seller", "agent", "sourcer"];

/** Act as buyer, seller, transporter or sourcer from one account. Adding a role takes one tap; verification for that role is handled on its own screens. */
export function RoleSwitcher({ onDone }: { onDone?: () => void }) {
  const { role, roles, switchRole, addRole } = useRole();
  const navigate = useNavigate();
  const [busy, setBusy] = useState<Role | null>(null);
  if (!role) return null;
  const go = async (r: Role, add: boolean) => {
    setBusy(r);
    try {
      if (add) await addRole(r);
      await switchRole(r);
      navigate(`/${routeBase(r)}/home`);
      pushToast("success", `You're now acting as ${ROLE_LABEL[r].toLowerCase()}.`);
      onDone?.();
    } catch (e) { pushToast("error", e instanceof Error ? e.message : "Couldn't switch role."); }
    finally { setBusy(null); }
  };
  const held = ALL.filter((r) => roles.includes(r));
  const more = ALL.filter((r) => !roles.includes(r));
  return (
    <div role="group" aria-label="Act as" className="border-b border-border px-1 py-1.5">
      <p className="px-2 pb-1 text-[11px] font-semibold uppercase tracking-wide text-body">Act as</p>
      {held.map((r) => (
        <button key={r} role="menuitemradio" aria-checked={r === role} disabled={busy !== null} onClick={() => r !== role && go(r, false)}
          className="flex min-h-10 w-full items-center justify-between rounded-control px-3 text-[13.5px] hover:bg-canvas disabled:opacity-60">
          <span>{ROLE_LABEL[r]}</span>{r === role && <Check className="h-4 w-4 text-primary" aria-label="current" />}
        </button>
      ))}
      {more.length > 0 && <p className="px-2 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-body">Add a role</p>}
      {more.map((r) => (
        <button key={r} role="menuitem" disabled={busy !== null} onClick={() => go(r, true)}
          className="flex min-h-10 w-full items-center gap-2 rounded-control px-3 text-[13.5px] text-body hover:bg-canvas hover:text-ink disabled:opacity-60">
          <Plus className="h-4 w-4" aria-hidden />{ROLE_LABEL[r]}
        </button>
      ))}
    </div>
  );
}
