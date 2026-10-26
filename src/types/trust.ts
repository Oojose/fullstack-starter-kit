/** Shapes returned by the trust-layer database functions (support, disputes, jury, verification, wallet, tracking). Field names mirror the database. */
export type SupportCategory = "account_access" | "registration_verification" | "deposit_payment" | "withdrawal_payout" | "sourcing_request" | "seller_issue" | "transporter_issue" | "delivery_incident" | "fraud_suspicious" | "technical" | "privacy" | "general" | "transaction_dispute";
export const SUPPORT_CATEGORIES: { value: SupportCategory; label: string }[] = [
  { value: "account_access", label: "Account access" }, { value: "registration_verification", label: "Registration or verification" },
  { value: "deposit_payment", label: "Deposit or payment" }, { value: "withdrawal_payout", label: "Withdrawal or payout" },
  { value: "sourcing_request", label: "Sourcing request" }, { value: "seller_issue", label: "A seller" },
  { value: "transporter_issue", label: "A transporter" }, { value: "delivery_incident", label: "Delivery incident" },
  { value: "fraud_suspicious", label: "Fraud or suspicious activity" }, { value: "technical", label: "Something isn't working" },
  { value: "privacy", label: "Privacy or my data" }, { value: "general", label: "Something else" },
];
export type TicketStatus = "open" | "assigned" | "awaiting_user" | "under_investigation" | "escalated" | "resolved" | "closed";
export interface SupportTicket { id: string; ref: string; category: SupportCategory; subject: string; priority: "low" | "normal" | "high" | "urgent"; status: TicketStatus; related_type: string | null; related_id: string | null; sla_due_at: string; created_at: string; updated_at: string; resolution_summary: string | null }
export interface SupportMessage { id: string; ticket_id: string; author_id: string; author_kind: "user" | "staff" | "system"; author_name?: string; visibility: "public" | "internal"; body: string; created_at: string }
export interface SupportQueueRow { id: string; ref: string; subject: string; category: string; priority: string; status: string; assigned_to: string | null; assignee_name: string | null; user_name: string; sla_due_at: string; overdue: boolean; created_at: string; updated_at: string; reopened_count: number }

export type DisputeCategory = "not_delivered" | "not_as_described" | "damaged_or_short" | "quality" | "payment" | "price_or_fee" | "sourcing_conduct" | "transporter_conduct" | "communication" | "suspected_fraud" | "other";
export const DISPUTE_CATEGORIES: { value: DisputeCategory; label: string }[] = [
  { value: "not_delivered", label: "It never arrived" }, { value: "not_as_described", label: "Not as described" }, { value: "damaged_or_short", label: "Damaged or short" },
  { value: "quality", label: "Quality problem" }, { value: "payment", label: "Payment problem" }, { value: "price_or_fee", label: "Price or fee disagreement" },
  { value: "transporter_conduct", label: "Transporter conduct" }, { value: "communication", label: "Communication problem" }, { value: "suspected_fraud", label: "Suspected fraud" }, { value: "other", label: "Something else" },
];
export type DisputeStatus = import("@/lib/rules/disputeMachine").DisputeStatus;
export interface DisputeListItem { id: string; ref: string; subject_type: string; subject_id: string; category: string; status: DisputeStatus; created_at: string; updated_at: string; party_role: string; needs_my_response: boolean }
export interface DisputeQueueRow { id: string; ref: string; subject_type: string; category: string; status: DisputeStatus; urgency: string; safety_or_fraud_concern: boolean; amount_minor: number | null; currency: string | null; mediator_id: string | null; mediator_name: string | null; created_at: string; updated_at: string; overdue: boolean }
export interface DisputeProposal { id: string; version: number; status: string; summary: string; established_facts: string[]; findings: string; outcome_kind: "release_to_seller" | "refund_buyer" | "split" | "no_financial_action"; seller_bps: number | null; fee_allocation: string | null; required_actions: { party: string; action: string; due?: string }[]; implementation_note: string; required_parties: string[]; response_deadline: string | null; published_at: string | null; responses: { user_id: string; decision: "accept" | "reject"; reason: string | null; created_at: string }[] }
export interface DisputeCase {
  dispute: { id: string; ref: string; subject_type: string; subject_id: string; opened_by: string; category: string; description: string; requested_outcome: string; amount_minor: number | null; currency: string | null; status: DisputeStatus; urgency: string; safety_or_fraud_concern: boolean; mediator_id: string | null; hold_applied: boolean; resolution_summary: string | null; created_at: string; updated_at: string };
  participants: { user_id: string; party_role: string; name: string | null }[];
  events: { seq: number; kind: string; detail: Record<string, unknown>; actor_id: string | null; created_at: string }[];
  evidence: { id: string; kind: string; author_id: string; body: string; attachments: unknown[]; created_at: string }[];
  bundle: string[];
  info_requests: { id: string; asked_of: string; question: string; kind: string; due_at: string; status: string }[];
  messages: { id: string; author_id: string; author_kind: string; body: string; created_at: string }[];
  restrictions: { id: string; reason: string; created_at: string; lifted_at: string | null }[];
  proposals: DisputeProposal[];
  tasks: { id: string; kind: string; status: string; amount_minor: number; currency: string | null; failure_reason: string | null; needs_second_approval: boolean; created_at: string }[];
  my: { user_id: string; is_party: boolean; is_mediator: boolean; is_staff: boolean };
}
export interface JuryAssignment { assignment_id: string; panel_id: string; dispute_ref: string; status: string; panel_status: string; alias: string; closes_at: string; has_voted: boolean }
export interface JuryProfile { opted_in: boolean; confidentiality_agreed_at: string | null; eligible?: boolean; reasons?: string[] }

export type CheckType = import("@/lib/rules/verificationPolicy").CheckType;
export interface VerificationSummary { account_created: boolean; contact_verified: boolean; identity_verified: boolean; business_verified: boolean; aml_screened: boolean; role_credentials_verified: boolean; payout_verified: boolean }
export interface VerificationCase { id: string; ref: string; role: string; subject_type: "individual" | "business"; country: string; stage: string; submitted_at: string | null; decided_at: string | null; rejection_reason: string | null; checks: { check_type: CheckType; status: string; expires_at: string | null }[]; documents: { id: string; doc_type: string; status: string; expires_at: string | null; rejected_reason: string | null }[] }
export interface MyVerification { summary: VerificationSummary; cases: VerificationCase[] }
export interface VerificationQueueRow { id: string; ref: string; role: string; subject_type: string; country: string; stage: string; risk_level: string; escalated: boolean; submitted_at: string | null; first_name: string; pending_checks: number; failed_checks: number; docs_expiring_30d: number }

export interface WalletSummary { balances: { currency: string; available_minor: number; reserved_minor: number; pending_minor: number }[]; pending_deposits: { id: string; amount_minor: number; currency: string; status: string; created_at: string }[]; pending_withdrawals: { id: string; amount_minor: number; currency: string; status: string; requested_at: string }[]; under_dispute: { dispute_id: string; ref: string; amount_minor: number; currency: string; status: string }[]; virtual_accounts: { currency: string; bank_name: string; account_number: string; account_name: string }[]; withdraw: { allowed: boolean; missing: string[] } }
export interface PaymentMethodOption { method: string; provider: string; currency: string; min_minor: number | null; max_minor: number | null }
export interface CountryRow { iso2: string; name: string; default_currency: string; enabled: boolean; features: Record<string, boolean> }

export interface ShipmentView { tracking: "none" | "no_location_yet" | "available"; shipment_id?: string; status?: string; dest?: { lat: number; lng: number } | null; last_location?: { lat: number; lng: number; accuracy_m: number | null; recorded_at: string } | null; stale?: boolean; events?: { kind: string; at: string }[] }
export interface LogisticsAlert { id: string; shipment_id: string; order_id: string; kind: "off_route" | "stale"; distance_m: number | null; status: string; created_at: string; shipment_status: string; last_point_at: string | null }
export interface StaffRow { user_id: string; name: string; roles: string[]; active: boolean }
