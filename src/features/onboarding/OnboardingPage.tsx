import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@/lib/router-compat";
import { useQuery } from "@tanstack/react-query";
import { Check, Circle, X } from "lucide-react";
import { clsx } from "clsx";
import { Card } from "@/components/ui/Card";
import { Skeleton } from "@/components/ui/Skeleton";
import { routeBase, ROLE_LABEL } from "@/app/nav";
import { useRole } from "@/app/RoleContext";
import { channelsRepository, profilesRepository } from "@/lib/repositories";
import { enablePush } from "@/lib/push";
import { pushToast } from "@/lib/toast-store";
import {
  ALL_ROLES, STEP_ORDER, alertChoices, finish, firstAction, isRelevant, markAnswered, markSkipped, outstandingSteps, reopen, summaryRows,
  type AlertChoice, type StepId,
} from "@/lib/onboarding";
import { useOnboardingFacts, useOnboardingProgress } from "./useOnboarding";

interface Bubble { id: number; who: "tes" | "you"; text: string }

const ASK: Record<StepId, string> = {
  roles: "Do you also want to use TES in another way? One account can be a buyer, seller, transporter and sourcer, and you switch between them from the menu.",
  alerts: "How should we tell you when something needs you, like a new order or a payment? Quick replies matter most when the first to respond wins.",
  payout: "Where should approved payouts go? Add the bank account you want to receive them in. The payment provider verifies the destination before a payout can be made.",
  twostep: "Want to add two-step sign-in? A code from your authenticator app helps protect your account and sensitive actions if your password is exposed.",
};
const CHANNEL_NAME: Record<Exclude<AlertChoice, "push">, string> = { whatsapp: "WhatsApp", telegram: "Telegram" };

/** The "Get set up" guide: one question at a time, tap to answer, an editable summary, then a first thing to do. Scripted, not AI: it only asks what sign-up did not. */
export function OnboardingPage() {
  const { role, roles, addRole, userId } = useRole();
  const navigate = useNavigate();
  const { progress, update } = useOnboardingProgress();
  const { facts, isError: factsError, refetch } = useOnboardingFacts();
  const me = useQuery({ queryKey: ["me", userId], queryFn: () => profilesRepository.me(), staleTime: 5 * 60_000, enabled: Boolean(userId) });
  const [log, setLog] = useState<Bubble[]>([]);
  const [busy, setBusy] = useState(false);
  const endRef = useRef<HTMLDivElement>(null);
  const nextId = useRef(1);

  const say = (who: Bubble["who"], text: string) => setLog((l) => [...l, { id: nextId.current++, who, text }]);
  const outstanding = role && facts ? outstandingSteps(role, facts, progress) : [];
  const current = outstanding[0] ?? null;
  const phase: "loading" | "asking" | "review" | "finished" = !role || !facts ? "loading" : progress.done ? "finished" : current ? "asking" : "review";

  useEffect(() => {
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    endRef.current?.scrollIntoView({ behavior: reduce ? "auto" : "smooth", block: "end" });
  }, [log.length, current, phase]);

  if (!role) return null;
  const base = routeBase(role);
  const first = (me.data?.displayName ?? "").trim().split(/\s+/)[0] ?? "";
  const total = facts ? STEP_ORDER.filter((s) => isRelevant(s, role, facts)).length : 0;
  const done = total - outstanding.length;

  /** Runs one answer; a failure is said plainly and the question stays open. */
  async function run(reply: string, action: () => Promise<void>, then?: () => void) {
    if (busy) return;
    setBusy(true); say("you", reply);
    try { await action(); then?.(); } catch (e) { pushToast("error", (e as Error).message || "That didn't work. Try again, or skip it for now."); }
    finally { setBusy(false); refetch(); }
  }
  const skip = (step: StepId, label = "Not now") => { say("you", label); update((p) => markSkipped(p, step)); };

  const leave = () => { update(finish); navigate(`/${base}/home`); };

  let controls: ReactNode = null;
  if (phase === "asking" && current && facts) {
    if (current === "roles") {
      const missing = ALL_ROLES.filter((r) => !roles.includes(r));
      controls = <Chips>
        {missing.map((r) => <Chip key={r} disabled={busy} onClick={() => void run(`Add ${ROLE_LABEL[r]}`, () => addRole(r), () => say("tes", `Added ${ROLE_LABEL[r]}. Anything else?`))}>+ {ROLE_LABEL[r]}</Chip>)}
        <Chip primary disabled={busy} onClick={() => { say("you", "That's all"); update((p) => markAnswered(p, "roles")); }}>That's all</Chip>
      </Chips>;
    } else if (current === "alerts") {
      controls = <Chips>
        {alertChoices(facts).map((c) => c === "push"
          ? <Chip key={c} primary disabled={busy} onClick={() => void run("Alert this device", enablePush, () => say("tes", "Done. This device will get alerts."))}>Alert this device</Chip>
          : <Chip key={c} disabled={busy} onClick={() => void run(`Connect ${CHANNEL_NAME[c]}`, async () => {
              const { deepLink } = await channelsRepository.connect(c);
              window.open(deepLink, "_blank", "noopener,noreferrer");
            }, () => { say("tes", `I opened ${CHANNEL_NAME[c]}. Send the first message there to finish connecting; it shows as connected in Settings.`); update((p) => markAnswered(p, "alerts")); })}>Connect {CHANNEL_NAME[c]}</Chip>)}
        <Chip disabled={busy} onClick={() => skip("alerts")}>Not now</Chip>
      </Chips>;
    } else if (current === "payout") {
      controls = <Chips>
        <Chip primary onClick={() => { say("you", "Add a bank account"); navigate(`/${base}/wallet`); }}>Add a bank account</Chip>
        <Chip onClick={() => skip("payout", "Later")}>Later</Chip>
      </Chips>;
    } else {
      controls = <Chips>
        <Chip primary onClick={() => { say("you", "Set it up"); navigate(`/${base}/settings/security`); }}>Set it up</Chip>
        <Chip onClick={() => skip("twostep")}>Not now</Chip>
      </Chips>;
    }
  }

  const rows = facts ? summaryRows(role, facts, progress) : [];
  const action = firstAction(role);

  return (
    <div className="mx-auto flex w-full max-w-2xl flex-col gap-4">
      <header className="flex items-center justify-between gap-3 border-b border-border/75 bg-transparent px-1 pb-5">
        <div className="min-w-0">
          <p className="text-[10.5px] font-semibold uppercase tracking-[0.15em] text-primary">WELCOME TO TES</p>
          <h1 className="mt-1.5 text-[27px] font-semibold tracking-[-0.04em]">Get set up</h1>
          {phase !== "loading" && total > 0 && phase !== "finished" && (
            <div className="mt-1.5 flex items-center gap-2" role="progressbar" aria-label="Setup progress" aria-valuemin={0} aria-valuemax={total} aria-valuenow={Math.min(done, total)}>
              {Array.from({ length: total }, (_, i) => <span key={i} className={clsx("h-1 w-8 rounded-full", i < done ? "bg-primary" : "bg-border")} />)}
              <span className="text-[12px] text-body">{Math.min(done, total)} of {total}</span>
            </div>
          )}
        </div>
        {phase !== "finished" && <button onClick={leave} className="inline-flex min-h-10 items-center gap-1 rounded-control px-3 text-[13.5px] text-body hover:bg-canvas"><X className="h-4 w-4" aria-hidden />Skip for now</button>}
      </header>

      {factsError && <div role="status" className="flex items-center justify-between gap-3 rounded-xl border border-warning/25 bg-warning-subtle px-3 py-2.5 text-[12.5px] text-warning"><span>Some setup details could not be checked. You can continue, or retry the checks.</span><button type="button" onClick={refetch} className="shrink-0 font-semibold underline">Retry</button></div>}
      <div role="log" aria-live="polite" aria-label="Setup conversation" className="space-y-3">
        {phase === "loading" && <Skeleton className="h-16 w-4/5" />}
        {phase !== "loading" && phase !== "finished" && <Say>Welcome to TES{first ? `, ${first}` : ""}. This takes about a minute, and you can skip anything.</Say>}
        {log.map((b) => b.who === "tes" ? <Say key={b.id}>{b.text}</Say> : <You key={b.id}>{b.text}</You>)}
        {phase === "asking" && current && <Say>{ASK[current]}</Say>}
      </div>

      {controls}

      {(phase === "review" || phase === "finished") && (
        <section aria-labelledby="setup-summary" className="space-y-3">
          <Say>{phase === "finished" ? "Here is your setup." : "That is everything. Here is what you set up. Does this look right?"}</Say>
          <Card className="divide-y divide-border p-0">
            <h2 id="setup-summary" className="sr-only">Your setup</h2>
            {rows.map((r) => (
              <div key={r.step} className="flex min-h-14 items-center gap-3 px-4 py-2">
                {r.done ? <Check className="h-4 w-4 shrink-0 text-success" aria-label="Done" /> : <Circle className="h-4 w-4 shrink-0 text-body" aria-label="Not done" />}
                <div className="min-w-0 flex-1"><p className="text-[12.5px] text-body">{r.label}</p><p className="text-[14px]">{r.value}</p></div>
                {(r.step !== "roles" || ALL_ROLES.some((x) => !roles.includes(x))) && (
                  <button onClick={() => update((p) => reopen(p, r.step))} className="min-h-10 rounded-control px-3 text-[13.5px] font-medium text-primary hover:bg-canvas">{r.done ? "Change" : "Set up"}</button>
                )}
              </div>
            ))}
          </Card>
          {phase === "review" && <Chips><Chip primary onClick={() => { say("you", "Looks good"); update(finish); }}>Looks good ✓</Chip></Chips>}
        </section>
      )}

      {phase === "finished" && (
        <Card className="space-y-2 border-primary/30 bg-primary-subtle">
          <p className="text-meta uppercase text-body">Your first step</p>
          <h2 className="text-[16px]">{action.title}</h2>
          <p className="text-[13.5px] text-body">{action.text}</p>
          {action.note && <p className="text-[13px] font-medium text-ink">{action.note}</p>}
          <div className="flex flex-wrap gap-2 pt-1">
            <Link to={action.href} className="inline-flex min-h-11 items-center rounded-control bg-primary px-4 text-[14px] font-semibold text-primary-foreground hover:bg-primary-hover">{action.cta}</Link>
            <Link to={`/${base}/home`} className="inline-flex min-h-11 items-center rounded-control border border-border bg-surface px-4 text-[14px] font-medium hover:bg-canvas">Go to Home</Link>
          </div>
        </Card>
      )}
      <div ref={endRef} />
    </div>
  );
}

function Say({ children }: { children: ReactNode }) {
  return <div className="max-w-[88%] rounded-card rounded-tl-sm border border-border bg-surface px-3.5 py-2.5 text-[14.5px] leading-relaxed">{children}</div>;
}
function You({ children }: { children: ReactNode }) {
  return <div className="ml-auto w-fit max-w-[88%] rounded-card rounded-tr-sm bg-primary px-3.5 py-2.5 text-[14.5px] text-primary-foreground">{children}</div>;
}
function Chips({ children }: { children: ReactNode }) { return <div className="flex flex-wrap gap-2" role="group" aria-label="Quick replies">{children}</div>; }
function Chip({ children, onClick, primary, disabled }: { children: ReactNode; onClick: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <button onClick={onClick} disabled={disabled}
      className={clsx("inline-flex min-h-11 items-center rounded-full px-4 text-[14px] font-medium transition-colors duration-local disabled:opacity-50",
        primary ? "bg-primary text-primary-foreground hover:bg-primary-hover" : "border border-border bg-surface hover:bg-canvas")}>{children}</button>
  );
}
