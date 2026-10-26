import { supabase } from "@/lib/supabase";
import { isProductionMode } from "@/lib/app-mode";
import { RepositoryError, notConfiguredError } from "./errors";
import * as mockDb from "@/lib/mock-db";
import type { SourcerProfileRec } from "@/lib/mock-db";
import { validateSourcerProfile, type SourcerProfileInput } from "@/lib/governance";
import { DEFAULT_CATEGORY_SCHEMAS, SEED_MARKETS, type CategorySchema, type MarketRef } from "@/lib/sourcing";

function client() { if (!supabase) throw notConfiguredError("Supabase"); return supabase; }

/** DB row (+ its service areas) → the shape the screens use. Shared with the admin repository. */
// deno-lint-ignore no-explicit-any
export function mapSourcerProfile(p: any, areas: any[]): SourcerProfileRec {
  return {
    userId: p.user_id, displayName: p.display_name, categories: p.categories ?? [], languages: p.languages ?? [], handling: p.handling ?? [], isAvailable: p.is_available,
    areas: areas.map((a) => ({ marketId: a.market_id, country: a.country, state: a.state, lga: a.lga, city: a.city, radiusKm: a.service_radius_km == null ? null : Number(a.service_radius_km) })),
    verification: p.verification_status, verificationNote: p.verification_note ?? null, submittedAt: p.submitted_at ?? null, reviewedAt: p.reviewed_at ?? null, reviewedBy: p.reviewed_by ?? null, applicationNote: p.application_note ?? null,
  };
}

export const sourcerRepository = {
  /** null = this Sourcer hasn't registered yet (the screen then shows first-time setup). */
  async getMine(): Promise<SourcerProfileRec | null> {
    if (!isProductionMode) return mockDb.getMySourcerProfile();
    const db = client(); const { data: auth } = await db.auth.getUser(); if (!auth.user) return null;
    const [{ data: p, error }, { data: areas }] = await Promise.all([db.from("sourcer_profiles").select("*").eq("user_id", auth.user.id).maybeSingle(), db.from("sourcer_service_areas").select("*").eq("sourcer_id", auth.user.id)]);
    if (error) throw new RepositoryError(error.message, "network");
    return p ? mapSourcerProfile(p, areas ?? []) : null;
  },
  async saveMine(input: SourcerProfileInput): Promise<void> {
    const errs = validateSourcerProfile(input, (await this.listCategorySchemas()).map((c) => c.id), (await this.listMarkets()).map((m) => m.id));
    const first = Object.values(errs)[0]; if (first) throw new RepositoryError(first, "validation");
    if (!isProductionMode) { await mockDb.saveMySourcerProfile(input); return; }
    const { error } = await client().rpc("save_sourcer_profile", { p: input });
    if (error) throw new RepositoryError(error.message, "business");
  },
  async submitVerification(applicationNote: string): Promise<void> {
    if (!isProductionMode) { await mockDb.submitSourcerVerification(applicationNote); return; }
    const { error } = await client().rpc("submit_sourcer_verification", { p_note: applicationNote });
    if (error) throw new RepositoryError(error.message, "business");
  },

  /** The "Request a Sourcer" forms an admin has published (falls back to the shipped defaults). */
  async listCategorySchemas(): Promise<CategorySchema[]> {
    if (!isProductionMode) return mockDb.getActiveCategorySchemas();
    const { data, error } = await client().from("category_schemas").select("*").eq("is_active", true);
    if (error || !data?.length) return DEFAULT_CATEGORY_SCHEMAS;
    // deno-lint-ignore no-explicit-any
    return data.map((r: any): CategorySchema => ({ id: r.id, label: r.label, allowCustomAttributes: r.allow_custom_attributes, fields: r.fields ?? [] }));
  },
  async listMarkets(): Promise<MarketRef[]> {
    if (!isProductionMode) return SEED_MARKETS;
    const { data, error } = await client().from("markets").select("*").eq("is_active", true).order("name");
    if (error || !data?.length) return SEED_MARKETS;
    // deno-lint-ignore no-explicit-any
    return data.map((m: any): MarketRef => ({ id: m.id, name: m.name, aliases: m.aliases ?? [], country: m.country, state: m.state, lga: m.lga, city: m.city, lat: m.latitude == null ? null : Number(m.latitude), lng: m.longitude == null ? null : Number(m.longitude) }));
  },
};
