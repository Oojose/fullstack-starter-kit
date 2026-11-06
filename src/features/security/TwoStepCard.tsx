import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { pushToast } from "@/lib/toast-store";
import { mfaRepository, type MfaEnrolment } from "@/lib/repositories";
import { CodeForm } from "./CodeForm";

export const MFA_STATUS_KEY = ["mfa-status"] as const;

/** Set up, use and turn off two-step sign-in. Used in Settings → Security and as the first-time step of the back-office gate. */
export function TwoStepCard({ intro }: { intro?: string }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: MFA_STATUS_KEY, queryFn: () => mfaRepository.status() });
  const [setup, setSetup] = useState<MfaEnrolment | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: MFA_STATUS_KEY });

  const start = useMutation({ mutationFn: () => mfaRepository.startEnrolment(), onSuccess: setSetup, onError: (e: Error) => pushToast("error", e.message) });
  const off = useMutation({
    mutationFn: (id: string) => mfaRepository.disable(id),
    onSuccess: () => { pushToast("success", "Two-step sign-in is off."); refresh(); },
    onError: (e: Error) => pushToast("error", e.message),
  });

  if (status.isLoading) return <Card><Skeleton className="h-24" /></Card>;
  if (status.isError || !status.data) return <ErrorState message="Couldn't load two-step sign-in." onRetry={() => status.refetch()} />;
  const s = status.data;

  return (
    <Card className="space-y-3">
      <div className="flex items-center gap-2"><ShieldCheck className="h-5 w-5 text-primary" aria-hidden /><h2>Two-step sign-in</h2></div>
      {intro && <p className="text-[13.5px] text-body">{intro}</p>}

      {s.enrolled && !setup && (
        <>
          <p className="text-[13.5px]"><b className="text-success">On.</b> Your authenticator app protects withdrawals{s.verifiedThisSession ? "" : " (enter a code to confirm this session)"}.</p>
          {!s.verifiedThisSession && <CodeForm submitLabel="Confirm this session" onSubmit={async (code) => { try { await mfaRepository.verify(s.factorId!, code); refresh(); return null; } catch (e) { return (e as Error).message; } }} />}
          {s.verifiedThisSession && <Button variant="ghost" loading={off.isPending} onClick={() => { if (window.confirm("Turn off two-step sign-in? Your account will be easier to break into.")) off.mutate(s.factorId!); }}>Turn off</Button>}
        </>
      )}

      {!s.enrolled && !setup && (
        <>
          <p className="text-[13.5px] text-body">Use an authenticator app (such as Google Authenticator, Microsoft Authenticator or Authy). Even if someone learns your password, they cannot take money out without the code on your phone.</p>
          <Button loading={start.isPending} onClick={() => start.mutate()}>Set up</Button>
        </>
      )}

      {setup && (
        <div className="space-y-3">
          <ol className="list-decimal space-y-1 pl-5 text-[13.5px]">
            <li>Open your authenticator app and add an account by scanning this picture.</li>
            <li>Or type this key in by hand: <code className="break-all rounded bg-canvas px-1.5 py-0.5 text-[12.5px]">{setup.secret}</code></li>
            <li>Enter the 6-digit code the app shows.</li>
          </ol>
          <img src={setup.qrSvg} alt="QR code for your authenticator app. The same key is written out above as text." className="h-40 w-40 rounded-control border border-border bg-white p-2" />
          <CodeForm submitLabel="Turn on" onSubmit={async (code) => { try { await mfaRepository.verify(setup.factorId, code); setSetup(null); pushToast("success", "Two-step sign-in is on."); refresh(); return null; } catch (e) { return (e as Error).message; } }} />
          <Button variant="ghost" onClick={() => setSetup(null)}>Cancel</Button>
        </div>
      )}
    </Card>
  );
}
