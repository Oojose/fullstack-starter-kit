/**
 * Record shapes shared by the repositories and screens. Every value comes from Supabase.
 */
import type { Role } from "@/types/domain";
import type { SourcingStatus } from "@/lib/sourcing";
import type { VerificationStatus, SourcerProfileInput } from "@/lib/governance";
import type { EvidenceItem, VerificationOutcome, ClientAck } from "@/lib/collaboration";
import type { SeenBy } from "@/lib/seenBy";

export interface SourcerProfileRec {
  userId: string; displayName: string; categories: string[]; offerings?: string[]; languages: string[]; handling: string[]; isAvailable: boolean;
  areas: SourcerProfileInput["areas"]; verification: VerificationStatus; verificationNote: string | null; submittedAt: string | null; reviewedAt: string | null; reviewedBy: string | null; applicationNote: string | null;
}

export interface AccountRequestRec { id: string; userId: string; userName: string; userEmail: string | null; role: Role; kind: "data_export" | "account_deletion"; status: "open" | "in_review" | "completed" | "declined"; reason: string | null; resolutionNote: string | null; createdAt: string; resolvedAt: string | null }

export interface SourcingRequestRec {
  id: string; clientId: string; clientName: string; clientRole: Role; sourcerId: string | null; sourcerName: string | null; status: SourcingStatus;
  category: string; productType: string; quantity: number; unit: string | null; attributes: Record<string, unknown>;
  marketId: string | null; marketName: string | null; transporterId?: string | null; deliveryDestination?: Record<string, unknown> | null; locationText?: string | null; locationLat?: number | null; locationLng?: number | null; marketAutoResolved?: boolean; country: string; currency: string; budgetMinor: number; reservedMinor: number;
  requiredBy: string | null; bargainingMode: "sourcer" | "client" | "both"; instructions: string | null; createdAt: string; updatedAt: string;
  /** Frozen from the approved quote — settlement is computed from THESE, never from anything editable later. */
  quotedGoodsMinor: number; quotedSourcerFeeMinor: number; quotedDeliveryFeeMinor: number; quotedPlatformFeeMinor: number; escrowMinor: number;
  actualGoodsMinor: number | null; savingMinor: number | null; purchase: { sellerName: string; paymentMethod: string; receiptNumber: string | null; notes: string | null; evidence?: EvidenceItem[]; externalSellerId?: string | null } | null;
}

export interface SourcingVerificationRec { id: string; requestId: string; sourcerId: string; targetItem: string; evidence: EvidenceItem[]; notes: string; outcome: VerificationOutcome; clientAck: ClientAck | "pending"; clientNote: string | null; createdAt: string; acknowledgedAt: string | null }

export interface SourcingMessageRec { id: string; requestId: string; senderId: string; senderName: string; body: string; createdAt: string; seenBy: SeenBy[] }

export interface ExternalSellerRec { id: string; sourcerId: string; name: string; marketId: string | null; location: string | null; phone: string | null }

export interface SourcingOfferRec { requestId: string; sourcerId: string; status: "queued" | "offered" | "accepted" | "rejected" | "expired" | "cancelled"; rank: number; score: number; offeredAt: string | null; expiresAt: string | null; rejectReason: string | null }

export interface SourcingQuoteRec { id: string; requestId: string; version: number; proposedBy: string; proposerRole: "sourcer" | "client"; goodsCostMinor: number; sourcerFeeMinor: number; deliveryFeeMinor: number; platformFeeMinor: number; totalMinor: number; note: string | null; createdAt: string; accepted: boolean }

export interface SourcingEventRec { requestId: string; at: string; from: SourcingStatus | null; to: SourcingStatus; actorId: string | null; reason: string | null }

export interface CreateSourcingInput { category: string; productType: string; quantity: number; unit?: string; attributes: Record<string, unknown>; marketId?: string | null; location?: { text: string; lat: number; lng: number } | null; currency: string; maxBudget: number; requiredBy?: string | null; bargainingMode: "sourcer" | "client" | "both"; instructions?: string; preferredSourcerId?: string }

export type SourcingAction = "start_procurement" | "record_purchase" | "procurement_failed" | "arrange_delivery" | "in_transit" | "mark_delivered";

export interface AdminUserRow { id: string; name: string; email: string | null; role: Role; verification: string; isAdmin: boolean; createdAt: string; ordersCount: number; lastActive: string | null }

