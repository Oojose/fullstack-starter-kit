import type { ReactNode } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState } from "@/components/ui/ErrorState";
import { Card } from "@/components/ui/Card";
import { mfaRepository } from "@/lib/repositories";
import { CodeForm } from "./CodeForm";
import { MFA_STATUS_KEY, TwoStepCard } from "./TwoStepCard";

/**
 * The back office opens only after the second step. This is the screen half: the Edge Functions that decide disputes and move money refuse
 * a session that has not passed it, whatever the screen shows.
 */
export function AdminMfaGate({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  const status = useQuery({ queryKey: MFA_STATUS_KEY, queryFn: () => mfaRepository.status() });
  if (status.isLoading) return <div className="p-8"><Skeleton className="h-24 max-w-md" /></div>;
  if (status.isError || !status.data) return <div className="p-8"><ErrorState message="Couldn't check two-step sign-in." onRetry={() => status.refetch()} /></div>;
  const s = status.data;
  if (s.enrolled && s.verifiedThisSession) return <>{children}</>;

  return (
    <div className="mx-auto max-w-md space-y-4 p-4 pt-10">
      {!s.enrolled ? (
        <TwoStepCard intro="The back office needs two-step sign-in. Set it up once, then you will enter a code each time you sign in." />
      ) : (
        <Card className="space-y-3">
          <h2>Enter your code</h2>
          <p className="text-[13.5px] text-body">Open your authenticator app and enter the 6-digit code for TES.</p>
          <CodeForm submitLabel="Open back office" onSubmit={async (code) => { try { await mfaRepository.verify(s.factorId!, code); await qc.invalidateQueries({ queryKey: MFA_STATUS_KEY }); return null; } catch (e) { return (e as Error).message; } }} />
        </Card>
      )}
    </div>
  );
}
