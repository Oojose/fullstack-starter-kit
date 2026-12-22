import { buildSourcingTransition, type SourcingStatus } from "./sourcingStateMachine.ts";
import { rankSourcers, DEFAULT_SOURCER_WEIGHTS, sourcerMarketCoords, type SourcerCandidate, type SourcingRequestFacts, type SourcerWeights } from "./sourcerMatching.ts";

// deno-lint-ignore no-explicit-any
type Db = any;

/** Every status change goes through here: validated by the pure state machine, logged to sourcing_events + audit_log. */
export async function transitionSourcing(db: Db, req: { id: string; status: string }, to: SourcingStatus, actorId: string | null, reason?: string, metadata: Record<string, unknown> = {}, patch: Record<string, unknown> = {}) {
  const ev = buildSourcingTransition({ from: req.status as SourcingStatus, to, actorId, reason, metadata });
  const { error } = await db.rpc("transition_sourcing_request", {
    p_request_id: req.id,
    p_expected_status: ev.from,
    p_to_status: ev.to,
    p_actor_id: actorId,
    p_reason: ev.reason,
    p_metadata: ev.metadata,
    p_patch: patch,
  });
  if (error) throw new Error("The sourcing transition, event and audit record could not be committed.");
  req.status = to;
  Object.assign(req, patch);
}

export async function loadWeights(db: Db): Promise<SourcerWeights> {
  const { data } = await db.from("sourcer_dispatch_weight_configs").select("weights").eq("is_active", true).maybeSingle();
  return { ...DEFAULT_SOURCER_WEIGHTS, ...(data?.weights ?? {}) };
}

export async function loadCandidates(db: Db): Promise<SourcerCandidate[]> {
  const [{ data: profiles }, { data: areas }, { data: metrics }, { data: markets }] = await Promise.all([
    db.from("sourcer_profiles").select("*"), db.from("sourcer_service_areas").select("*"),
    db.from("worker_performance_metrics").select("*").eq("kind", "sourcer"), db.from("markets").select("id, latitude, longitude"),
  ]);
  for (const m of markets ?? []) if (m.latitude != null && m.longitude != null) sourcerMarketCoords.set(m.id, { lat: Number(m.latitude), lng: Number(m.longitude) });
  return (profiles ?? []).map((p: any) => {
    const m = (metrics ?? []).find((x: any) => x.user_id === p.user_id);
    return {
      id: p.user_id, name: p.display_name, verificationStatus: p.verification_status, categories: p.categories, offerings: p.offerings ?? [], languages: p.languages, handling: p.handling, isAvailable: p.is_available,
      areas: (areas ?? []).filter((a: any) => a.sourcer_id === p.user_id).map((a: any) => ({ marketId: a.market_id, country: a.country, state: a.state, lga: a.lga, city: a.city, radiusKm: a.service_radius_km })),
      stats: { offered: m?.offered ?? 0, accepted: m?.accepted ?? 0, rejected: m?.rejected ?? 0, expired: m?.expired ?? 0, cancelledAfterAccept: m?.cancelled_after_accept ?? 0, completed: m?.completed ?? 0, failed: m?.failed ?? 0, disputes: m?.disputes ?? 0, avgResponseMinutes: m?.avg_response_minutes ?? null, rating: m?.rating ?? null, activeJobs: 0, lastFailureAt: m?.last_failure_at ?? null },
    } as SourcerCandidate;
  });
}

export function requestFacts(r: any, marketRow: any | null): SourcingRequestFacts {
  return { category: r.category, productText: [r.product_type, r.description].filter(Boolean).join(" "), market: marketRow ? { id: marketRow.id, name: marketRow.name, country: marketRow.country, state: marketRow.state, lga: marketRow.lga, city: marketRow.city, lat: marketRow.latitude, lng: marketRow.longitude } : null, country: r.country, state: r.state, lga: r.lga, city: r.city, languages: [], handling: [], requireVerified: (r.verification_requirements ?? []).includes("verified_sourcer") };
}

/** Rank eligible Sourcers, queue them, and offer rank 1 (sequential, not blasted). Returns how many were queued. */
export async function startSourcerMatching(db: Db, r: any) {
  const [{ data: marketRow }, weights, cands] = await Promise.all([r.market_id ? db.from("markets").select("*").eq("id", r.market_id).maybeSingle() : Promise.resolve({ data: null }), loadWeights(db), loadCandidates(db)]);
  let ranked = rankSourcers(cands.filter((c) => c.id !== r.client_id), requestFacts(r, marketRow), weights);
  if (r.preferred_sourcer_id) ranked = [...ranked.filter((x) => x.candidate.id === r.preferred_sourcer_id), ...ranked.filter((x) => x.candidate.id !== r.preferred_sourcer_id)]; // client's pick goes first, never skips eligibility
  if (ranked.length === 0) return 0;
  await db.from("sourcing_offers").upsert(ranked.map((x, i) => ({ request_id: r.id, sourcer_id: x.candidate.id, rank: i + 1, score: x.score, score_breakdown: x.breakdown, status: "queued" })), { onConflict: "request_id,sourcer_id" });
  await offerNext(db, r, weights);
  return ranked.length;
}

export async function offerNext(db: Db, r: any, weights?: SourcerWeights): Promise<boolean> {
  const w = weights ?? await loadWeights(db);
  const { data: next } = await db.from("sourcing_offers").select("*").eq("request_id", r.id).eq("status", "queued").order("rank").limit(1).maybeSingle();
  if (!next) return false;
  const now = new Date();
  await db.from("sourcing_offers").update({ status: "offered", offered_at: now.toISOString(), expires_at: new Date(now.getTime() + w.offerTimeoutMinutes * 60_000).toISOString() }).eq("id", next.id);
  await db.from("notifications").insert({ user_id: next.sourcer_id, event_type: "new_lead", title: "New sourcing request", body: `${r.product_type}${r.preferred_market_text ? " in " + r.preferred_market_text : ""} — open TES to accept or reject.` });
  return true;
}
