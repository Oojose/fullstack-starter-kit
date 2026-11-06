import type { OrderStatus } from "@/types/domain";

/**
 * Where an order is on its way to being paid out, in plain steps (like a pizza tracker). Pure. The screen draws it; this decides what is done, what is happening now and what to say.
 * Orders that left the happy path (disputed, rejected, cancelled, refunded) show a single banner instead of steps: the earlier progress no longer says anything useful.
 */
export type StepState = "done" | "current" | "upcoming";
export interface ProgressStep { key: string; label: string; state: StepState }
export interface OrderProgressView { steps: ProgressStep[]; offTrack: { label: string; danger: boolean } | null; hint: string | null }

const STEPS = [
  ["placed", "Order placed"], ["accepted", "Seller accepted"], ["paid", "Payment in escrow"], ["preparing", "Being prepared"],
  ["on_the_way", "On the way"], ["delivered", "Delivered"], ["complete", "Paid out"],
] as const;

type Viewer = "buyer" | "seller" | "agent";
interface Input { status: OrderStatus; termsAcceptedAt?: string | null }

const OFF_TRACK: Partial<Record<OrderStatus, { label: string; danger: boolean }>> = {
  DISPUTED: { label: "In dispute: payment is on hold until it is resolved", danger: true },
  REJECTED: { label: "The seller declined this order", danger: false },
  CANCELLED: { label: "This order was cancelled", danger: false },
  REFUNDED: { label: "This order was refunded", danger: false },
};

/** Index of the step happening now (STEPS.length = everything done). */
function currentIndex(o: Input): number {
  switch (o.status) {
    case "DRAFT": return 0;
    case "SUBMITTED": return o.termsAcceptedAt ? 2 : 1;
    case "APPROVED": return 2;
    case "FUNDED": case "IN_FULFILLMENT": return 3;
    case "SHIPPED": case "AT_RISK": return 4;
    case "DELIVERED_PENDING_REVIEW": return 5;
    default: return STEPS.length;   // SETTLED, CLOSED, RESOLVED
  }
}

const HINTS: Record<string, Partial<Record<Viewer, string>>> = {
  accepted: { buyer: "Waiting for the seller to accept.", seller: "Accept this order from Requests to move it on." },
  paid: { buyer: "Deposit to start. Your money is held safely until you confirm delivery.", seller: "Waiting for the buyer's deposit." },
  preparing: { buyer: "The seller is getting your order ready.", seller: "Get the order ready and arrange delivery.", agent: "Collect the goods when the seller is ready." },
  on_the_way: { buyer: "Your order is on its way. Have your handover code ready.", seller: "Delivery is under way.", agent: "Record the handover with the buyer's code." },
  delivered: { buyer: "Check what arrived, then confirm to release payment.", seller: "Waiting for the buyer to confirm receipt.", agent: "Delivered. Waiting for the buyer to confirm." },
};

export function orderProgress(o: Input, viewer: Viewer): OrderProgressView {
  const off = OFF_TRACK[o.status];
  if (off) return { steps: [], offTrack: off, hint: null };
  const at = currentIndex(o);
  const steps = STEPS.map(([key, label], i): ProgressStep => ({ key, label, state: i < at ? "done" : i === at ? "current" : "upcoming" }));
  const current = steps.find((s) => s.state === "current");
  return { steps, offTrack: null, hint: current ? HINTS[current.key]?.[viewer] ?? null : null };
}
