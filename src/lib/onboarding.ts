import type { Role } from "@/types/domain";

/**
 * The "Get set up" guide: a short, skippable chat that asks only what sign-up did not, one question at a time.
 * Everything here is pure (no network, no React) so the rules are easy to test. What is already done is read from real data (`Facts`),
 * never from what the guide remembers, so the guide cannot claim something is set up when it is not.
 */
export type StepId = "roles" | "alerts" | "payout" | "twostep";
export const STEP_ORDER: readonly StepId[] = ["roles", "alerts", "payout", "twostep"];
export const ALL_ROLES: readonly Role[] = ["buyer", "seller", "agent", "sourcer"];

/** Roles that receive money, so a bank account matters to them. */
const EARNS: ReadonlySet<Role> = new Set<Role>(["seller", "agent", "sourcer"]);

export interface Facts {
  roles: Role[];
  /** Alerts on this device: "on" means set up. */
  push: "unsupported" | "unconfigured" | "blocked" | "off" | "on";
  /** WhatsApp or Telegram connections that are confirmed. */
  channelsConnected: number;
  /** Which chat apps this deployment offers at all. */
  chatApps: { whatsapp: boolean; telegram: boolean };
  payoutAccounts: number;
  twoStepEnrolled: boolean;
}

/** What the guide itself remembers: which questions were answered or skipped, and whether it was finished or dismissed. */
/** `shown` is set the first time the guide opens by itself, so it never opens by itself twice. */
export interface Progress { v: 1; done: boolean; shown: boolean; answered: StepId[]; skipped: StepId[] }
export const EMPTY_PROGRESS: Progress = { v: 1, done: false, shown: false, answered: [], skipped: [] };

const isStep = (x: unknown): x is StepId => typeof x === "string" && (STEP_ORDER as readonly string[]).includes(x);
const steps = (x: unknown): StepId[] => (Array.isArray(x) ? [...new Set(x.filter(isStep))] : []);

/** Reads saved progress defensively: anything unexpected means "start fresh", never an error. */
export function parseProgress(raw: string | null): Progress {
  if (!raw) return EMPTY_PROGRESS;
  try {
    const p = JSON.parse(raw) as Partial<Progress> | null;
    if (!p || typeof p !== "object" || p.v !== 1) return EMPTY_PROGRESS;
    return { v: 1, done: p.done === true, shown: p.shown === true, answered: steps(p.answered), skipped: steps(p.skipped) };
  } catch { return EMPTY_PROGRESS; }
}
export const serializeProgress = (p: Progress) => JSON.stringify(p);
export const progressKey = (userId: string) => `tes:onboarding:${userId}`;

/** A question can be asked at all for this person (and whether it is useful depends on `facts`). */
export function isRelevant(step: StepId, role: Role, facts: Facts): boolean {
  switch (step) {
    case "roles": return ALL_ROLES.some((r) => !facts.roles.includes(r));
    case "alerts": return alertChoices(facts).length > 0;
    case "payout": return false; // Bank payout setup is disabled until the provider payout workflow is approved.
    case "twostep": return true;
  }
}

/** The real state of a step, from facts. */
export function isSatisfied(step: StepId, facts: Facts): boolean {
  switch (step) {
    case "roles": return ALL_ROLES.every((r) => facts.roles.includes(r));
    case "alerts": return facts.push === "on" || facts.channelsConnected > 0;
    case "payout": return facts.payoutAccounts > 0;
    case "twostep": return facts.twoStepEnrolled;
  }
}

/** The questions still to ask, in order. An answered or skipped question is not asked again unless the person reopens it from the summary. */
export function outstandingSteps(role: Role, facts: Facts, progress: Progress): StepId[] {
  return STEP_ORDER.filter((s) => isRelevant(s, role, facts) && !isSatisfied(s, facts) && !progress.answered.includes(s) && !progress.skipped.includes(s));
}

export type AlertChoice = "push" | "whatsapp" | "telegram";
/** Which ways of being alerted can actually be offered here (a deployment may have none of them, and a browser may not support push). */
export function alertChoices(facts: Pick<Facts, "push" | "chatApps">): AlertChoice[] {
  const out: AlertChoice[] = [];
  if (facts.push === "off") out.push("push");
  if (facts.chatApps.whatsapp) out.push("whatsapp");
  if (facts.chatApps.telegram) out.push("telegram");
  return out;
}

export interface SummaryRow { step: StepId; label: string; value: string; done: boolean }
/** "Here is what you set up", one row per relevant question; a row that is not done says so plainly and can be reopened. */
export function summaryRows(role: Role, facts: Facts, progress: Progress): SummaryRow[] {
  const rows: SummaryRow[] = [];
  for (const s of STEP_ORDER) {
    if (!isRelevant(s, role, facts) && !isSatisfied(s, facts)) continue;
    const done = isSatisfied(s, facts);
    switch (s) {
      case "roles": rows.push({ step: s, label: "Ways you use TES", value: facts.roles.map((r) => ROLE_NAME[r]).join(", "), done: true }); break;
      case "alerts": rows.push({ step: s, label: "Alerts", value: done ? alertSummary(facts) : progress.answered.includes("alerts") ? "Waiting for you to finish connecting" : "Not set up", done }); break;
      case "payout": rows.push({ step: s, label: "Bank account for payouts", value: "Payout setup is not enabled in this deployment", done }); break;
      case "twostep": rows.push({ step: s, label: "Two-step sign-in", value: done ? "On" : "Not set up", done }); break;
    }
  }
  return rows;
}
const ROLE_NAME: Record<Role, string> = { buyer: "Buyer", seller: "Seller", agent: "Transporter", sourcer: "Sourcer" };
function alertSummary(f: Facts): string {
  return [f.push === "on" ? "This device" : "", f.channelsConnected > 0 ? "Chat app connected" : ""].filter(Boolean).join(" and ");
}

export interface FirstAction { title: string; text: string; cta: string; href: string; note?: string }
/** The first useful thing to do, by role. Notes only state rules the app really applies (a buyer pays no TES fee; a seller's first deal is free). */
export function firstAction(role: Role): FirstAction {
  switch (role) {
    case "buyer": return { title: "Ask for what you need", text: "Describe it once. Sellers and Sourcers nearby see it, and the first to accept gets the order.", cta: "Request what you need", href: "/buyer/orders/new", note: "Buyers pay no TES fee. Your money stays protected until you confirm delivery." };
    case "seller": return { title: "Make your first deal", text: "Agree terms with someone you know, found by phone or username. Payment is held safely until they receive the goods.", cta: "Propose a deal", href: "/seller/deals/new", note: "Your first deal has no TES service charge." };
    case "agent": return { title: "Find your first delivery", text: "Propose a deal to a seller or buyer you work with, and earn the delivery fee when it is handed over.", cta: "Propose a deal", href: "/transporter/deals/new" };
    case "sourcer": return { title: "See requests near you", text: "Buyers ask Sourcers to find things. The first to accept gets the job.", cta: "See nearby requests", href: "/sourcer/nearby" };
  }
}

export const NEW_ACCOUNT_WINDOW_MS = 3 * 24 * 3_600_000;
/** Open the guide by itself only for a brand-new account that has not seen it. Everyone else finds it in their profile menu. */
export function shouldAutoOpen(accountCreatedAtMs: number | null, nowMs: number, progress: Progress, outstanding: number): boolean {
  if (progress.done || progress.shown || outstanding === 0) return false;
  if (accountCreatedAtMs === null || !Number.isFinite(accountCreatedAtMs)) return false;
  return nowMs - accountCreatedAtMs >= 0 && nowMs - accountCreatedAtMs <= NEW_ACCOUNT_WINDOW_MS;
}

export const markAnswered = (p: Progress, s: StepId): Progress => ({ ...p, answered: [...new Set([...p.answered, s])], skipped: p.skipped.filter((x) => x !== s) });
export const markSkipped = (p: Progress, s: StepId): Progress => ({ ...p, skipped: [...new Set([...p.skipped, s])] });
export const reopen = (p: Progress, s: StepId): Progress => ({ ...p, done: false, answered: p.answered.filter((x) => x !== s), skipped: p.skipped.filter((x) => x !== s) });
export const markShown = (p: Progress): Progress => ({ ...p, shown: true });
export const finish = (p: Progress): Progress => ({ ...p, done: true });
