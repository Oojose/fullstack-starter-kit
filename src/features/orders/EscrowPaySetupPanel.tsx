import { useEffect, useState } from "react";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { supabase } from "@/integrations/supabase/client";
import type { Role } from "@/types/domain";

type Bank = { bank_code?: string; code?: string; name?: string; bank_name?: string };
type Props = { role: Role };

export function EscrowPaySetupPanel({ role }: Props) {
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [participantVerified, setParticipantVerified] = useState(false);
  const [payoutVerified, setPayoutVerified] = useState(false);
  const [accountLast4, setAccountLast4] = useState<string | null>(null);
  const [banks, setBanks] = useState<Bank[]>([]);
  const [type, setType] = useState<"nin" | "bvn" | "business_registration">("nin");
  const [identifier, setIdentifier] = useState("");
  const [dob, setDob] = useState("");
  const [companyType, setCompanyType] = useState("rc");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [bankCode, setBankCode] = useState("");
  const [accountNumber, setAccountNumber] = useState("");
  const [onboardKey, setOnboardKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let active = true;
    void (async () => {
      const [statusResult, bankResult] = await Promise.all([
        supabase.functions.invoke("escrowpay-marketplace", { body: { action: "get_setup_status" } }),
        role !== "buyer" ? supabase.functions.invoke("escrowpay-marketplace", { body: { action: "list_banks" } }) : Promise.resolve({ data: null, error: null }),
      ]);
      if (!active) return;
      if (statusResult.data) {
        setParticipantVerified(statusResult.data.participantVerified === true);
        setPayoutVerified(statusResult.data.payoutAccountVerified === true);
        setAccountLast4(statusResult.data.accountLast4 ?? null);
      }
      if (bankResult.data && Array.isArray(bankResult.data.banks)) setBanks(bankResult.data.banks as Bank[]);
      if (statusResult.error) setError("EscrowPay setup status could not be loaded. Please try again.");
      else if (role !== "buyer" && bankResult.error) setError("The sandbox bank list could not be loaded. Refresh the page and try again.");
      setLoading(false);
    })();
    return () => { active = false; };
  }, [role]);

  async function onboard() {
    setBusy(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("escrowpay-marketplace", {
        body: {
          action: "onboard_participant", type, identifier, email, consent,
          consent_reference: `tes-marketplace-consent-${onboardKey}`,
          idempotencyKey: onboardKey,
          ...(type === "business_registration" ? { company_type: companyType } : { date_of_birth: dob }),
        },
      });
      if (invokeError) throw invokeError;
      setIdentifier(""); setDob(""); setConsent(false);
      setParticipantVerified(data?.verified === true);
      if (data?.verified !== true) setError("We couldn't verify these details. Check that they match your official records, then try again.");
    } catch {
      setError("Verification could not be completed. Check the details and try again; your identity number is not saved by TES.");
    } finally { setBusy(false); }
  }

  async function registerPayout() {
    setBusy(true); setError("");
    try {
      const { data, error: invokeError } = await supabase.functions.invoke("escrowpay-marketplace", {
        body: { action: "register_payout_account", bank_code: bankCode, account_number: accountNumber },
      });
      if (invokeError) throw invokeError;
      setAccountNumber("");
      setPayoutVerified(data?.verified === true && data?.payoutEligible === true);
      if (data?.verified && data?.payoutEligible) setAccountLast4(data.accountLast4 ?? null);
      else setError("The payout account is not yet eligible. TES will not release funds to an unverified destination.");
    } catch {
      setError("Bank account verification failed. Confirm the bank and account number.");
    } finally { setBusy(false); }
  }

  const bankOptions = banks.map((bank) => ({
    code: bank.bank_code ?? bank.code ?? "",
    name: bank.name ?? bank.bank_name ?? "",
  })).filter((bank) => bank.code && bank.name);

  if (loading) return <Card><p className="text-[13px] text-body">Checking EscrowPay setup…</p></Card>;

  return (
    <Card className="space-y-3">
      <div>
        <h3 className="font-semibold">EscrowPay test setup</h3>
        <p className="mt-1 text-[12.5px] text-body">Test environment only. Use EscrowPay sandbox test fixtures; never enter real NIN/BVN or bank details here. Values are sent to EscrowPay and are not stored in TES.</p>
      </div>
      <div className="flex flex-wrap gap-2 text-[12px]">
        <span className={participantVerified ? "rounded-full bg-success-subtle px-2 py-1 text-success" : "rounded-full bg-warning-subtle px-2 py-1"}>Identity: {participantVerified ? "verified" : "required"}</span>
        {role !== "buyer" && <span className={payoutVerified ? "rounded-full bg-success-subtle px-2 py-1 text-success" : "rounded-full bg-warning-subtle px-2 py-1"}>Payout account: {payoutVerified ? "verified" : "required"}</span>}
      </div>
      {!participantVerified && (
        <div className="space-y-2">
          <label className="block text-[12.5px]">Verification type
            <select value={type} onChange={(e) => { setType(e.target.value as typeof type); setOnboardKey(crypto.randomUUID()); }} className="mt-1 min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13px]">
              <option value="nin">NIN</option><option value="bvn">BVN</option><option value="business_registration">CAC business registration</option>
            </select>
          </label>
          <label className="block text-[12.5px]">{type === "business_registration" ? "CAC RC / BN number" : type.toUpperCase() + " number"}
            <input value={identifier} onChange={(e) => { setIdentifier(e.target.value); setOnboardKey(crypto.randomUUID()); }} autoComplete="off" inputMode="numeric" className="mt-1 min-h-10 w-full rounded-control border border-border px-3 text-[13px]" />
          </label>
          {type !== "business_registration" ? (
            <label className="block text-[12.5px]">Date of birth
              <input type="date" value={dob} onChange={(e) => { setDob(e.target.value); setOnboardKey(crypto.randomUUID()); }} className="mt-1 min-h-10 w-full rounded-control border border-border px-3 text-[13px]" />
            </label>
          ) : (
            <label className="block text-[12.5px]">CAC company type
              <select value={companyType} onChange={(e) => { setCompanyType(e.target.value); setOnboardKey(crypto.randomUUID()); }} className="mt-1 min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13px]">
                <option value="rc">RC</option><option value="bn">BN</option><option value="it">Incorporated Trustee</option><option value="lp">LP</option><option value="llp">LLP</option>
              </select>
            </label>
          )}
          {type === "business_registration" ? (
            <label className="block text-[12.5px]">Email on the CAC record
              <input type="email" value={email} onChange={(e) => { setEmail(e.target.value); setOnboardKey(crypto.randomUUID()); }} autoComplete="email" className="mt-1 min-h-10 w-full rounded-control border border-border px-3 text-[13px]" />
            </label>
          ) : (
            <p className="text-[12.5px] text-body">EscrowPay will use your verified TES account email for this personal identity check.</p>
          )}
          <label className="flex items-start gap-2 text-[12px] text-body">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" />
            I consent to EscrowPay verifying these details for marketplace transactions.
          </label>
          <Button disabled={!consent || !identifier.trim() || (type === "business_registration" && !email.includes("@")) || (type !== "business_registration" && !dob)} loading={busy} onClick={onboard}>Verify with EscrowPay</Button>
        </div>
      )}
      {role !== "buyer" && participantVerified && !payoutVerified && (
        <div className="space-y-2">
          <label className="block text-[12.5px]">Bank
            <select value={bankCode} onChange={(e) => setBankCode(e.target.value)} className="mt-1 min-h-10 w-full rounded-control border border-border bg-surface px-3 text-[13px]">
              <option value="">Select bank</option>
              {bankOptions.map((bank) => <option key={bank.code} value={bank.code}>{bank.name}</option>)}
            </select>
          </label>
          <label className="block text-[12.5px]">10-digit account number
            <input value={accountNumber} onChange={(e) => setAccountNumber(e.target.value)} inputMode="numeric" maxLength={10} autoComplete="off" className="mt-1 min-h-10 w-full rounded-control border border-border px-3 text-[13px]" />
          </label>
          <Button disabled={!bankCode || !/^\d{10}$/.test(accountNumber)} loading={busy} onClick={registerPayout}>Verify payout account</Button>
        </div>
      )}
      {role !== "buyer" && payoutVerified && <p className="text-[13px] text-success">Verified payout destination ending in {accountLast4 ?? "••••"}.</p>}
      {error && <p role="alert" className="text-[12.5px] text-danger">{error}</p>}
    </Card>
  );
}
