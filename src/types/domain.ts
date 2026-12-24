import { z } from "zod/v3";

/** Domain types. Individual accounts with a role — not multi-tenant orgs.
 *  A person is a buyer, a seller, or an agent (and can hold more than one role over time,
 *  but experiences the product as one at a time through a dedicated interface).
 */

export const Role = z.enum(["buyer", "seller", "agent", "sourcer"]);
export type Role = z.infer<typeof Role>;

export const OrderStatus = z.enum([
  "DRAFT", "SUBMITTED", "APPROVED", "FUNDED", "IN_FULFILLMENT",
  "SHIPPED", "AT_RISK", "DELIVERED_PENDING_REVIEW", "DISPUTED", "SETTLED", "CLOSED",
  "REJECTED", "CANCELLED", "REFUNDED", "RESOLVED",
]);
export type OrderStatus = z.infer<typeof OrderStatus>;

export const VehicleMode = z.enum(["bicycle", "bike", "car", "van", "truck"]);
export type VehicleMode = z.infer<typeof VehicleMode>;
export const FeePayer = z.enum(["seller_pays", "buyer_pays", "split", "platform_absorbs"]);
export type FeePayer = z.infer<typeof FeePayer>;

export const OrderSchema = z.object({
  id: z.string(),
  buyerId: z.string(),
  buyerName: z.string(),
  sellerId: z.string(),
  sellerName: z.string(),
  agentId: z.string().nullable(),
  status: OrderStatus,
  total: z.number(),
  currency: z.string(), // ISO 4217, e.g. "NGN", "USD"
  deliveryDeadline: z.string().nullable(),
  riskState: z.enum(["normal", "watch", "at_risk"]),
  itemSummary: z.string(),
  quantity: z.number().nullable().optional(),
  createdAt: z.string(),
  // Delivery location, computed distance/ETA, fee and commission (see docs/JOURNEYS.md)
  deliveryCity: z.string().nullable().optional(),
  distanceKm: z.number().nullable().optional(),
  estimatedMinutes: z.number().nullable().optional(),
  deliveryMode: VehicleMode.nullable().optional(),
  feePayer: FeePayer.nullable().optional(),
  deliveryFee: z.number().nullable().optional(),
  platformCommissionAmount: z.number().nullable().optional(),
  readyAt: z.string().nullable().optional(),
  // Delivered != Settled: window during which the buyer may approve or dispute (see inspection.ts)
  inspectionHours: z.number().optional(),
  inspectionEndsAt: z.string().nullable().optional(),
  settlementReason: z.string().nullable().optional(),
  // Terms acceptance + broker separation (migration 0018)
  termsAcceptedAt: z.string().nullable().optional(),
  dealAgentId: z.string().nullable().optional(),
  platformCommissionPct: z.number().optional(),
  // Set by the database when this was the seller's first deal: no TES service charge (migration 20261103090000)
  feeWaiver: z.enum(["first_deal"]).nullable().optional(),
  // Contract terms (spec §3-§12): inspection is OFF unless BOTH sides agreed before funding
  inspectionBuyerAgreedAt: z.string().nullable().optional(),
  inspectionSellerAgreedAt: z.string().nullable().optional(),
  receiptConfirmedAt: z.string().nullable().optional(),
  feeSharePaidAt: z.string().nullable().optional(),
  /** One-time handover code, shown ONLY to the buyer once the order has shipped. */
  handoverOtp: z.string().nullable().optional(),
  // Delivery-agent selection (spec §6-§7)
  deliverySelectionMode: z.enum(["tes_auto", "seller_selects", "buyer_seller_agree", "tes_recommended"]).nullable().optional(),
  selectedDeliveryAgentId: z.string().nullable().optional(),
  selectedDeliveryAgentName: z.string().nullable().optional(),
  deliveryAgentAgreedByBuyer: z.boolean().optional(),
  deliveryAgentAgreedBySeller: z.boolean().optional(),
  /** What the buyer asked of the delivery (call first, gate code, leave with security…) — shown to the agent. */
  deliveryRequirements: z.string().nullable().optional(),
  specialHandling: z.string().nullable().optional(),
  deliveryLat: z.number().nullable().optional(),
  deliveryLng: z.number().nullable().optional(),
  /** What the delivery agent attested at handover, and what the buyer separately recorded on receipt. Kept apart on purpose. */
  handoverReport: z.object({
    condition: z.enum(["good", "damaged", "partial", "unknown"]), quantityDelivered: z.number().nullable(), recipientName: z.string(), note: z.string(), hasSignature: z.boolean(),
    signature: z.string().nullable().optional(),
    evidence: z.array(z.object({ kind: z.string(), caption: z.string(), fileName: z.string().nullable(), storagePath: z.string().nullable(), mime: z.string().nullable(), sizeBytes: z.number().nullable() })),
    location: z.object({ lat: z.number(), lng: z.number(), accuracyM: z.number().nullable() }).nullable(), recordedAt: z.string(),
  }).nullable().optional(),
  receiptReport: z.object({ quantityReceived: z.number().nullable(), condition: z.enum(["good", "damaged", "partial", "unknown"]), note: z.string(), recordedAt: z.string() }).nullable().optional(),
  /** Commission % the deal agent earns on this order (from the deal), shown in the money breakdown. */
  dealCommissionPct: z.number().optional(),
});
export type Order = z.infer<typeof OrderSchema>;

export const SellerSchema = z.object({
  id: z.string(),
  name: z.string(),
  categories: z.array(z.string()),
  verificationStatus: z.enum(["unverified", "pending", "verified"]),
  leadTimeDays: z.number(),
  onTimeRate: z.number(),
  country: z.string(),
  trustScore: z.number(),
});
export type Seller = z.infer<typeof SellerSchema>;

/**
 * Payment rail. Traditional currency rails are the default and the ones a buyer sees
 * first; escrow_ton is an opt-in capability a buyer or seller can switch on in Settings,
 * never the default path. See lib/feature-flags.ts and features/settings/PaymentsSettings.
 */
export const PaymentRail = z.enum(["bank_transfer", "card", "mobile_money", "escrow_ton"]);
export type PaymentRail = z.infer<typeof PaymentRail>;

export const PaymentIntentSchema = z.object({
  id: z.string(),
  orderId: z.string(),
  amount: z.number(),
  currency: z.string(),
  rail: PaymentRail,
  status: z.enum(["pending", "processing", "funding_review", "settled", "failed", "refunded"]),
  createdAt: z.string(),
  settledAt: z.string().nullable().optional(),
  payeeRole: z.enum(["seller", "deal_agent", "delivery_agent", "platform"]).nullable().optional(),
  payerId: z.string().nullable().optional(),
  payeeId: z.string().nullable().optional(),
  providerFeePayer: z.enum(["payer", "payee"]).nullable().optional(),
  providerStatus: z.string().nullable().optional(),
  providerSettlementStatus: z.string().nullable().optional(),
  providerFundedAmount: z.number().nullable().optional(),
  providerFundingFeeDeductedAmount: z.number().nullable().optional(),
  providerReleasedAmount: z.number().nullable().optional(),
  providerRefundedAmount: z.number().nullable().optional(),
});
export type PaymentIntent = z.infer<typeof PaymentIntentSchema>;

export const LoanSchema = z.object({
  id: z.string(),
  borrowerId: z.string(),
  principal: z.number(),
  apr: z.number(),
  status: z.enum(["applied", "under_review", "approved", "active", "repaid", "declined"]),
  maturityDate: z.string(),
});
export type Loan = z.infer<typeof LoanSchema>;

export const InboxItemSchema = z.object({
  id: z.string(),
  kind: z.enum(["approval", "dispute", "compliance", "delivery_exception"]),
  title: z.string(),
  detail: z.string(),
  severity: z.enum(["info", "warning", "danger"]),
  createdAt: z.string(),
});
export type InboxItem = z.infer<typeof InboxItemSchema>;

/** An agent brokers/oversees a deal between one buyer and one seller and earns a commission. */
export const DealStatus = z.enum(["prospecting", "negotiating", "order_placed", "in_progress", "completed", "fell_through"]);
export type DealStatus = z.infer<typeof DealStatus>;

export const DealSchema = z.object({
  id: z.string(),
  agentId: z.string().nullable(),
  buyerId: z.string(),
  buyerName: z.string(),
  sellerId: z.string(),
  sellerName: z.string(),
  orderId: z.string().nullable(),
  status: DealStatus,
  estValue: z.number(),
  currency: z.string(),
  commissionPct: z.number(),
  lastActivity: z.string(),
  // Explicit terms-acceptance tracking (docs/JOURNEYS.md, Stage 2)
  itemSummary: z.string().optional(),
  initiatorRole: Role.nullable().optional(),
  buyerAcceptedAt: z.string().nullable().optional(),
  sellerAcceptedAt: z.string().nullable().optional(),
});
export type Deal = z.infer<typeof DealSchema>;

export const AgentDeliveryProfileSchema = z.object({
  vehicleType: VehicleMode.nullable(),
  serviceCity: z.string().nullable(),
  serviceRadiusKm: z.number(),
  isAvailable: z.boolean(),
});
export type AgentDeliveryProfile = z.infer<typeof AgentDeliveryProfileSchema>;

export const DeliveryOfferSchema = z.object({
  orderId: z.string(),
  itemSummary: z.string(),
  pickupCity: z.string().nullable(),
  deliveryCity: z.string().nullable(),
  distanceKm: z.number().nullable(),
  estimatedMinutes: z.number().nullable(),
  deliveryFee: z.number().nullable(),
  offeredAt: z.string(),
  /** When this offer lapses and passes to the next-ranked agent. */
  expiresAt: z.string().nullable().optional(),
});
export type DeliveryOffer = z.infer<typeof DeliveryOfferSchema>;

/** Notification routing preference — where an agent (or any role) wants alerts to land. */
export const NotificationChannel = z.enum(["in_app", "push", "whatsapp", "telegram", "sms", "email"]);
export type NotificationChannel = z.infer<typeof NotificationChannel>;

export const NotificationEventType = z.enum([
  "new_lead", "order_status_change", "payment_settled", "delivery_exception", "dispute_opened", "message_from_counterparty", "broadcast_new",
]);
export type NotificationEventType = z.infer<typeof NotificationEventType>;
