import { computeDispatchScore, rankCandidates, type DispatchWeights, type CandidateStats } from "./dispatch.ts";

/**
 * Shared by confirm-deposit (starts a dispatch cycle), decline-delivery (advances past a
 * declined offer), and expire-and-advance-delivery-offer (advances past a timed-out offer).
 * One implementation of "who's next" so the three call sites can't drift out of sync.
 */

// deno-lint-ignore no-explicit-any
export async function loadActiveWeights(db: any): Promise<DispatchWeights> {
  const { data } = await db.from("dispatch_weight_configs").select("*").eq("is_active", true).single();
  if (!data) {
    // Hard-fail would take down every delivery in the platform if the config table is ever
    // empty — fall back to the migration's documented defaults instead, but this should never
    // actually happen outside a broken deployment.
    return {
      availabilityWeight: 10, serviceAreaMatchWeight: 15, categoryMatchWeight: 10,
      acceptancePerformanceWeight: 20, completionPerformanceWeight: 25, reliabilityWeight: 15,
      ratingWeight: 10, activeWorkloadPenalty: 8, recentFailurePenalty: 20, offerTimeoutMinutes: 10,
    };
  }
  return {
    availabilityWeight: Number(data.availability_weight), serviceAreaMatchWeight: Number(data.service_area_match_weight),
    categoryMatchWeight: Number(data.category_match_weight), acceptancePerformanceWeight: Number(data.acceptance_performance_weight),
    completionPerformanceWeight: Number(data.completion_performance_weight), reliabilityWeight: Number(data.reliability_weight),
    ratingWeight: Number(data.rating_weight), activeWorkloadPenalty: Number(data.active_workload_penalty),
    recentFailurePenalty: Number(data.recent_failure_penalty), offerTimeoutMinutes: data.offer_timeout_minutes,
  };
}

/** Eligible = same city, same vehicle, available, verified AND has the delivery capability. Returns them best-first with display names. */
// deno-lint-ignore no-explicit-any
export async function rankEligibleAgents(db: any, opts: { pickupCity: string; vehicleMode: string }) {
  const weights = await loadActiveWeights(db);
  const { data: candidates } = await db.from("agent_profiles")
    .select("user_id, is_available, service_city, vehicle_type, total_offered, total_accepted, total_declined, total_expired, total_completed, total_failed, rating, last_failure_at")
    .eq("service_city", opts.pickupCity).eq("vehicle_type", opts.vehicleMode).eq("is_available", true).eq("verification_status", "verified").contains("capabilities", ["delivery"]);
  if (!candidates || candidates.length === 0) return { weights, ranked: [] as (CandidateStats & { agentId: string; rank: number; score: number; name: string })[] };
  const ids = candidates.map((c: { user_id: string }) => c.user_id);
  const [{ data: workloadRows }, { data: names }] = await Promise.all([
    db.from("orders").select("agent_id").in("agent_id", ids).in("status", ["IN_FULFILLMENT", "SHIPPED"]),
    db.from("profiles").select("id, display_name").in("id", ids),
  ]);
  const workload = new Map<string, number>();
  for (const row of workloadRows ?? []) workload.set(row.agent_id, (workload.get(row.agent_id) ?? 0) + 1);
  // deno-lint-ignore no-explicit-any
  const stats: (CandidateStats & { agentId: string })[] = candidates.map((c: any) => ({
    agentId: c.user_id, isAvailable: c.is_available, serviceAreaMatches: true, categoryMatches: true,
    totalOffered: c.total_offered, totalAccepted: c.total_accepted, totalDeclined: c.total_declined, totalExpired: c.total_expired,
    totalCompleted: c.total_completed, totalFailed: c.total_failed, rating: Number(c.rating), activeWorkload: workload.get(c.user_id) ?? 0, lastFailureAt: c.last_failure_at,
  }));
  // deno-lint-ignore no-explicit-any
  const nameOf = (id: string) => (names ?? []).find((n: any) => n.id === id)?.display_name ?? "Transporter";
  return { weights, ranked: rankCandidates(stats, weights).map((r) => ({ ...r, name: nameOf(r.agentId) })) };
}

/** Offer the job to ONE specific agent (seller-selected / agreed). No queue: if they decline, the seller is told to choose again. */
// deno-lint-ignore no-explicit-any
export async function offerToSpecificAgent(db: any, opts: { orderId: string; agentId: string; itemSummary: string; pickupCity: string; deliveryCity: string | null }) {
  const weights = await loadActiveWeights(db);
  await db.from("delivery_matches").delete().eq("order_id", opts.orderId).in("status", ["queued", "offered"]);
  await db.from("delivery_matches").insert({ order_id: opts.orderId, agent_id: opts.agentId, status: "offered", rank: 1, score: null, expires_at: new Date(Date.now() + weights.offerTimeoutMinutes * 60_000).toISOString() });
  const { data: ap } = await db.from("agent_profiles").select("total_offered").eq("user_id", opts.agentId).single();
  await db.from("agent_profiles").update({ total_offered: (ap?.total_offered ?? 0) + 1 }).eq("user_id", opts.agentId);
  await db.from("notifications").insert({ user_id: opts.agentId, event_type: "new_lead", title: "Delivery job — you were chosen", body: `${opts.itemSummary} · ${opts.pickupCity} → ${opts.deliveryCity ?? "buyer"}`, related_order_id: opts.orderId });
}

/** Rank eligible agents, queue them, and offer rank 1. Returns how many candidates there were (0 = nobody to dispatch to). */
// deno-lint-ignore no-explicit-any
export async function startDispatchCycle(db: any, opts: { orderId: string; pickupCity: string; vehicleMode: string; itemSummary: string; deliveryCity: string | null }): Promise<number> {
  const { weights, ranked } = await rankEligibleAgents(db, opts);
  if (ranked.length === 0) return 0;
  await db.from("delivery_matches").delete().eq("order_id", opts.orderId).in("status", ["queued", "offered"]);
  await db.from("delivery_matches").insert(ranked.map((r) => ({
    order_id: opts.orderId, agent_id: r.agentId, status: r.rank === 1 ? "offered" : "queued",
    rank: r.rank, score: r.score, expires_at: r.rank === 1 ? new Date(Date.now() + weights.offerTimeoutMinutes * 60_000).toISOString() : null,
  })));
  await db.from("agent_profiles").update({ total_offered: ranked[0].totalOffered + 1 }).eq("user_id", ranked[0].agentId);
  await db.from("notifications").insert({
    user_id: ranked[0].agentId, event_type: "new_lead", title: "Delivery job available",
    body: `${opts.itemSummary} · ${opts.pickupCity} → ${opts.deliveryCity ?? "buyer"}`, related_order_id: opts.orderId,
  });
  return ranked.length;
}

/**
 * Called when the current top offer is declined or expires. Marks it accordingly, finds the
 * next-ranked 'queued' candidate, and offers it to them. Returns the newly-offered agent id,
 * or null if the ranked list is exhausted (nobody left to offer — a real operational gap the
 * caller should surface, not silently swallow).
 */
// deno-lint-ignore no-explicit-any
export async function advanceToNextCandidate(db: any, orderId: string): Promise<string | null> {
  const weights = await loadActiveWeights(db);
  const { data: next } = await db.from("delivery_matches").select("*").eq("order_id", orderId).eq("status", "queued").order("rank", { ascending: true }).limit(1).maybeSingle();
  if (!next) return null;

  await db.from("delivery_matches").update({ status: "offered", expires_at: new Date(Date.now() + weights.offerTimeoutMinutes * 60_000).toISOString() }).eq("order_id", orderId).eq("agent_id", next.agent_id);

  const { data: order } = await db.from("orders").select("item_summary, delivery_city").eq("id", orderId).single();
  const { data: agentProfile } = await db.from("agent_profiles").select("total_offered").eq("user_id", next.agent_id).single();
  await db.from("agent_profiles").update({ total_offered: (agentProfile?.total_offered ?? 0) + 1 }).eq("user_id", next.agent_id);
  await db.from("notifications").insert({ user_id: next.agent_id, event_type: "new_lead", title: "Delivery job available", body: `${order?.item_summary ?? "Order"} — you're next in line.`, related_order_id: orderId });

  return next.agent_id;
}
