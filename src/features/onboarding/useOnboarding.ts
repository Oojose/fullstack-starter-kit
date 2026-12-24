import { useCallback, useEffect, useState } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import { useRole } from "@/app/RoleContext";
import { routeBase } from "@/app/nav";
import { useLocation, useNavigate } from "@/lib/router-compat";
import { FEATURES } from "@/lib/feature-flags";
import { pushState } from "@/lib/push";
import { channelsRepository, profilesRepository, escrowpayRepository } from "@/lib/repositories";
import { mfaRepository } from "@/lib/repositories/mfa";
import { MFA_STATUS_KEY } from "@/features/security/TwoStepCard";
import { EMPTY_PROGRESS, markShown, outstandingSteps, parseProgress, progressKey, serializeProgress, shouldAutoOpen, type Facts, type Progress } from "@/lib/onboarding";

const store = (): Storage | null => { try { return window.localStorage; } catch { return null; } };   // blocked storage: the guide still works, it just will not remember

export function readProgress(userId: string | null): Progress {
  const s = userId ? store() : null;
  try { return s && userId ? parseProgress(s.getItem(progressKey(userId))) : EMPTY_PROGRESS; } catch { return EMPTY_PROGRESS; }
}
function writeProgress(userId: string | null, p: Progress) {
  const s = userId ? store() : null;
  try { if (s && userId) s.setItem(progressKey(userId), serializeProgress(p)); } catch { /* storage full or blocked: not worth interrupting anyone */ }
}

/** What the guide remembers for this account on this device. */
export function useOnboardingProgress(): { progress: Progress; update: (change: (p: Progress) => Progress) => void } {
  const { userId } = useRole();
  const [progress, setProgress] = useState<Progress>(() => readProgress(userId));
  useEffect(() => { setProgress(readProgress(userId)); }, [userId]);
  const update = useCallback((change: (p: Progress) => Progress) => {
    const next = change(readProgress(userId));     // always from what is stored, so two screens never overwrite each other
    writeProgress(userId, next);
    setProgress(next);
  }, [userId]);
  return { progress, update };
}

/**
 * What is really set up for this account, read from the same places the rest of the app uses. `null` until every lookup has finished.
 * A lookup that fails counts as "not set up" (the person can skip the question); it never counts as done.
 */
export function useOnboardingFacts(enabled = true): { facts: Facts | null; isError: boolean; refetch: () => void } {
  const { roles } = useRole();
  const results = useQueries({
    queries: [
      { queryKey: ["onboarding", "push"], queryFn: () => pushState(), enabled, retry: false },
      { queryKey: ["channels"], queryFn: () => channelsRepository.list(), enabled, retry: false },
      { queryKey: ["escrowpay-setup-status"], queryFn: () => escrowpayRepository.getSetupStatus(), enabled, retry: false },
      { queryKey: MFA_STATUS_KEY, queryFn: () => mfaRepository.status(), enabled, retry: false },
    ],
  });
  const [push, channels, escrowpay, mfa] = results;
  const settled = results.every((r) => !r.isPending);
  const facts: Facts | null = settled ? {
    roles,
    push: push.data ?? "unsupported",
    channelsConnected: (channels.data ?? []).filter((c) => c.status === "connected").length,
    chatApps: { whatsapp: FEATURES.whatsapp, telegram: FEATURES.telegram },
    payoutAccounts: escrowpay.data?.payoutAccountVerified === true ? 1 : 0,
    twoStepEnrolled: mfa.data?.enrolled === true,
  } : null;
  return { facts, isError: results.some((r) => r.isError), refetch: () => { for (const r of results) void r.refetch(); } };
}

/**
 * Called once from the app shell. For a brand-new account, opens the guide the first time they land on their Home screen, and never again.
 * A deep link (for example a link to an order) is never interrupted: only Home is a place it will open.
 */
export function useOnboardingAutoOpen() {
  const { role, userId } = useRole();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  const base = role ? routeBase(role) : null;
  const onHome = base !== null && (pathname === `/${base}/home` || (role === "sourcer" && pathname === "/sourcer/sourcing"));
  const stored = userId ? readProgress(userId) : EMPTY_PROGRESS;
  const candidate = Boolean(role && userId && onHome && !stored.done && !stored.shown);
  const created = useQuery({ queryKey: ["account-created-at"], queryFn: () => profilesRepository.createdAtMs(), enabled: candidate, staleTime: Infinity, retry: false });
  const young = candidate && created.data != null && shouldAutoOpen(created.data, Date.now(), stored, 1);
  const { facts } = useOnboardingFacts(young);

  useEffect(() => {
    if (!role || !userId || !young || !facts || !base) return;
    const current = readProgress(userId);
    if (!shouldAutoOpen(created.data ?? null, Date.now(), current, outstandingSteps(role, facts, current).length)) return;
    writeProgress(userId, markShown(current));
    navigate(`/${base}/welcome`);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [young, facts, role, userId]);
}
