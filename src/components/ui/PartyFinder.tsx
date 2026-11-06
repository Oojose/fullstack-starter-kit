import { useState } from "react";
import { BadgeCheck, Search, UserRound, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { partiesRepository, type PartyMatch } from "@/lib/repositories";
import { whatsappInviteLink } from "@/shared/phone";
import { parseIdentifier } from "@/app/auth/identifier";
import type { Role } from "@/types/domain";

const ROLE_WORD: Record<Role, string> = { buyer: "buyer", seller: "seller", agent: "transporter", sourcer: "Sourcer" };

/**
 * "Who is this with?" — finds ONE person by their exact phone number or username. There is no list to browse: nobody's details are shown until
 * you type the exact identifier they gave you. If nobody matches, offer to invite them from your own WhatsApp (TES never messages people uninvited).
 */
export function PartyFinder({ role, label, selected, onSelect, inviteText }: {
  role?: Role; label?: string; selected: PartyMatch | null; onSelect: (p: PartyMatch | null) => void; inviteText?: string;
}) {
  const [query, setQuery] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const word = role ? ROLE_WORD[role] : "person";
  const heading = label ?? `Find the ${word}`;

  async function search(e: React.FormEvent) {
    e.preventDefault();
    if (query.trim().length < 3) { setError("Type their phone number or username."); return; }
    setBusy(true); setError(null); setNotFound(false);
    try {
      const match = await partiesRepository.find(query, role);
      if (match) onSelect(match); else setNotFound(true);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }

  if (selected) return (
    <div>
      <p className="mb-1 block text-[13px] font-medium text-ink">{heading}</p>
      <div className="flex items-center justify-between gap-3 rounded-control border border-primary bg-primary-subtle p-3">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground"><UserRound className="h-5 w-5" aria-hidden /></span>
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-ink">{selected.business ?? selected.name}{selected.verified && <BadgeCheck className="h-4 w-4 shrink-0 text-primary" aria-label="Verified" />}</p>
            <p className="truncate text-[12.5px] text-body">{selected.business ? `${selected.name} · ` : ""}{selected.username}</p>
          </div>
        </div>
        <button type="button" onClick={() => { onSelect(null); setQuery(""); }} aria-label={`Choose someone else instead of ${selected.name}`} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-control text-body hover:text-ink"><X className="h-4 w-4" aria-hidden /></button>
      </div>
    </div>
  );

  const asPhone = parseIdentifier(query);
  const invite = asPhone?.kind === "phone" ? whatsappInviteLink(asPhone.phone, inviteText ?? `Hi, I'd like to make a deal with you on TES, where payment is held safely until delivery. Join with this phone number at ${typeof window !== "undefined" ? window.location.origin : "tes.app"}`) : null;
  return (
    <form onSubmit={search} noValidate>
      <label htmlFor="party-query" className="mb-1 block text-[13px] font-medium text-ink">{heading}</label>
      <div className="flex gap-2">
        <input id="party-query" value={query} onChange={(e) => { setQuery(e.target.value); setError(null); setNotFound(false); }} autoComplete="off" autoCapitalize="none" spellCheck={false}
          placeholder="Phone number or username" aria-invalid={Boolean(error)} aria-describedby="party-msg"
          className="min-w-0 flex-1 rounded-control border border-border bg-surface px-3 py-2 text-[14px] text-ink" />
        <Button type="submit" variant="secondary" loading={busy} aria-label={`Find ${word}`}><Search className="h-4 w-4" aria-hidden />Find</Button>
      </div>
      <div id="party-msg" aria-live="polite">
        {error && <p role="alert" className="mt-1.5 text-[12.5px] text-danger">{error}</p>}
        {notFound && (
          <p className="mt-1.5 text-[12.5px] text-body">
            No {word} found with that exact number or username. Check it and try again.
            {invite && <> Not on TES yet? <a href={invite} target="_blank" rel="noopener noreferrer" className="font-medium text-primary hover:underline">Invite them on WhatsApp<span className="sr-only"> (opens in a new tab)</span></a>.</>}
          </p>
        )}
        {!error && !notFound && <p className="mt-1.5 text-[12.5px] text-body">Ask them for their TES phone number or username. Nobody is listed, so you need the exact one.</p>}
      </div>
    </form>
  );
}
