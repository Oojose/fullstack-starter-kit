import type { Order, Seller, InboxItem, Deal, PaymentIntent } from "@/types/domain";

export const MOCK_SELLERS: Seller[] = [
  { id: "sel_01", name: "Lagos Fresh Farms", categories: ["Produce", "Perishables"], verificationStatus: "verified", leadTimeDays: 3, onTimeRate: 0.97, country: "Nigeria", trustScore: 92 },
  { id: "sel_02", name: "Abuja AgroPack", categories: ["Packaging"], verificationStatus: "verified", leadTimeDays: 5, onTimeRate: 0.91, country: "Nigeria", trustScore: 85 },
  { id: "sel_03", name: "Port Harcourt Cold Chain", categories: ["Frozen Goods", "Logistics"], verificationStatus: "pending", leadTimeDays: 7, onTimeRate: 0.88, country: "Nigeria", trustScore: 78 },
];

/** Pickup city/coordinates per seller, for the distance/fee math (not part of the
 *  core Seller type shown in buyer-facing UI, so kept separate rather than widening it). */
export const MOCK_SELLER_PICKUP: Record<string, { city: string; lat: number; lng: number }> = {
  sel_01: { city: "Lagos", lat: 6.5244, lng: 3.3792 },
  sel_02: { city: "Abuja", lat: 9.0765, lng: 7.3986 },
  sel_03: { city: "Port Harcourt", lat: 4.8156, lng: 7.0498 },
};

export const MOCK_ORDERS: Order[] = [
  { id: "ord_1041", buyerId: "usr_buyer_1", buyerName: "Chidinma Foods Ltd", sellerId: "sel_01", sellerName: "Lagos Fresh Farms", agentId: "usr_agent_1", status: "SHIPPED", total: 180000, currency: "NGN", deliveryDeadline: "2026-10-03", riskState: "normal", itemSummary: "Tomatoes — 120 crates", createdAt: "2026-09-25" },
  { id: "ord_1040", buyerId: "usr_buyer_1", buyerName: "Chidinma Foods Ltd", sellerId: "sel_02", sellerName: "Abuja AgroPack", agentId: null, status: "AT_RISK", total: 160000, currency: "NGN", deliveryDeadline: "2026-09-30", riskState: "at_risk", itemSummary: "Packaging film — 40 rolls", createdAt: "2026-09-22" },
  { id: "ord_1038", buyerId: "usr_buyer_2", buyerName: "Delta Mart", sellerId: "sel_03", sellerName: "Port Harcourt Cold Chain", agentId: "usr_agent_1", status: "DELIVERED_PENDING_REVIEW", total: 160000, currency: "NGN", deliveryDeadline: "2026-09-28", riskState: "normal", itemSummary: "Frozen fish — 200 kg", createdAt: "2026-09-18" },
];

export const MOCK_INBOX: InboxItem[] = [
  { id: "inb_1", kind: "delivery_exception", title: "Packaging film shipment delayed", detail: "ord_1040 — carrier reports a 2-day delay past the delivery deadline.", severity: "warning", createdAt: "2026-09-29" },
  { id: "inb_2", kind: "approval", title: "New order needs approval", detail: "Frozen fish reorder from Port Harcourt Cold Chain — ₦160,000.", severity: "info", createdAt: "2026-09-28" },
];

export const MOCK_PAYMENTS: PaymentIntent[] = [
  { id: "pay_1", orderId: "ord_1041", amount: 180000, currency: "NGN", rail: "bank_transfer", status: "settled", createdAt: "2026-09-25" },
  { id: "pay_2", orderId: "ord_1040", amount: 160000, currency: "NGN", rail: "card", status: "pending", createdAt: "2026-09-22" },
];

export const MOCK_DEALS: Deal[] = [
  { id: "deal_1", agentId: "usr_agent_1", buyerId: "usr_buyer_1", buyerName: "Chidinma Foods Ltd", sellerId: "sel_01", sellerName: "Lagos Fresh Farms", orderId: "ord_1041", status: "in_progress", estValue: 180000, currency: "NGN", commissionPct: 2.5, lastActivity: "2026-09-27" },
  { id: "deal_2", agentId: "usr_agent_1", buyerId: "usr_buyer_2", buyerName: "Delta Mart", sellerId: "sel_03", sellerName: "Port Harcourt Cold Chain", orderId: "ord_1038", status: "completed", estValue: 160000, currency: "NGN", commissionPct: 3, lastActivity: "2026-09-28" },
  { id: "deal_3", agentId: "usr_agent_1", buyerId: "usr_buyer_3", buyerName: "Greenview Retail", sellerId: "sel_02", sellerName: "Abuja AgroPack", orderId: null, status: "negotiating", estValue: 95000, currency: "NGN", commissionPct: 2.5, lastActivity: "2026-09-29" },
];

/** New requests a seller hasn't accepted yet — drives the seller Home action queue. */
export const MOCK_INCOMING_REQUESTS: Order[] = [
  { id: "req_2101", buyerId: "usr_buyer_4", buyerName: "Coastal Retailers", sellerId: "sel_01", sellerName: "Lagos Fresh Farms", agentId: null, status: "SUBMITTED", total: 92000, currency: "NGN", deliveryDeadline: "2026-10-05", riskState: "normal", itemSummary: "Peppers — 60 crates", createdAt: "2026-09-29" },
];

/** Demo-mode stand-in for the conversations/messages tables, mirroring supabase/seed.sql. */
export const MOCK_CONVERSATIONS: { id: string; orderId: string | null; dealId: string | null; subject: string }[] = [
  { id: "conv_1", orderId: "ord_1041", dealId: "deal_1", subject: "Tomatoes — 120 crates" },
];
export const MOCK_MESSAGES = [
  { id: "msg_1", conversationId: "conv_1", sender: "Buyer", channel: "in_app" as const, body: "Can you deliver 120 crates by Friday?", createdAt: "2026-09-27T09:40:00Z" },
  { id: "msg_2", conversationId: "conv_1", sender: "Seller", channel: "whatsapp" as const, body: "Yes, Friday morning.", createdAt: "2026-09-27T09:42:00Z" },
  { id: "msg_3", conversationId: "conv_1", sender: "System", channel: "system" as const, body: "WhatsApp message recorded in TES.", createdAt: "2026-09-27T09:42:30Z" },
  { id: "msg_4", conversationId: "conv_1", sender: "Seller", channel: "in_app" as const, body: "Order accepted.", createdAt: "2026-09-27T10:05:00Z" },
  { id: "msg_5", conversationId: "conv_1", sender: "System", channel: "system" as const, body: "Order status changed from SUBMITTED to IN_FULFILLMENT.", createdAt: "2026-09-27T10:06:00Z" },
  { id: "msg_6", conversationId: "conv_1", sender: "Agent", channel: "telegram" as const, body: "I have confirmed delivery arrangements.", createdAt: "2026-09-27T10:12:00Z" },
];
