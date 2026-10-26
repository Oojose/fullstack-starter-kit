/**
 * These integration tests need a real, THROWAWAY Supabase project with every migration applied and the Edge Functions deployed.
 * They create their own users and data (unique emails per run) and call the deployed functions over HTTP.
 * Required: SUPABASE_TEST_URL, SUPABASE_TEST_ANON_KEY, SUPABASE_TEST_SERVICE_KEY (used only to create/delete test users and fixtures).
 * Never point these at production. Without all three they are skipped, so `npm test` stays green with no backend.
 */
export const TEST_URL = process.env.SUPABASE_TEST_URL ?? "";
export const TEST_ANON_KEY = process.env.SUPABASE_TEST_ANON_KEY ?? "";
export const TEST_SERVICE_KEY = process.env.SUPABASE_TEST_SERVICE_KEY ?? "";
export const HAS_TEST_PROJECT = Boolean(TEST_URL && TEST_ANON_KEY && TEST_SERVICE_KEY);
