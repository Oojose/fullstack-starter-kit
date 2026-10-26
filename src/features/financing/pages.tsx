import { Landmark } from "lucide-react";
import { useNavigate } from "@/lib/router-compat";
import { EmptyState } from "@/components/ui/EmptyState";

/** No underwriting exists yet, so this page shows no borrowing capacity or APR — inventing those
 *  numbers would mislead a buyer making a real financial decision. */
export function FinancingPage() {
  const navigate = useNavigate();
  return (
    <div className="space-y-4">
      <h1>Financing</h1>
      <EmptyState
        icon={Landmark}
        title="Financing isn't available yet"
        description="Trade financing will appear here once eligibility checks are connected. Until then, completed orders build the track record it will be based on."
        actionLabel="View my orders"
        onAction={() => navigate("/buyer/orders")}
      />
    </div>
  );
}
