import { supabase } from "@/lib/supabase";
import { RepositoryError, notConfiguredError } from "./errors";

export interface EscrowPaySetupStatus {
  participantVerified: boolean;
  participantStatus: string;
  subjectType: string | null;
  payoutAccountVerified: boolean;
  payoutStatus: string;
  accountLast4: string | null;
  bankName: string | null;
}

/** Reads the current account's EscrowPay identity and verified payout setup through the authenticated Edge Function. */
export const escrowpayRepository = {
  async getSetupStatus(): Promise<EscrowPaySetupStatus> {
    if (!supabase) throw notConfiguredError("Supabase");
    const { data, error } = await supabase.functions.invoke("escrowpay-marketplace", {
      body: { action: "get_setup_status" },
    });
    if (error || !data) {
      let message = error?.message ?? "EscrowPay setup status could not be loaded.";
      try {
        const body = await (error as unknown as { context: Response }).context.json();
        message = body.error ?? message;
      } catch { /* keep generic */ }
      throw new RepositoryError(message, "network");
    }
    return {
      participantVerified: data.participantVerified === true,
      participantStatus: String(data.participantStatus ?? "not_started"),
      subjectType: typeof data.subjectType === "string" ? data.subjectType : null,
      payoutAccountVerified: data.payoutAccountVerified === true,
      payoutStatus: String(data.payoutStatus ?? "not_started"),
      accountLast4: typeof data.accountLast4 === "string" ? data.accountLast4 : null,
      bankName: typeof data.bankName === "string" ? data.bankName : null,
    };
  },
};
