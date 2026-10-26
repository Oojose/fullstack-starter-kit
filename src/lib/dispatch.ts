/** Single source of truth: the same pure scoring module the Edge Functions run. Re-exported so the
 *  admin preview can never drift from what dispatch actually does. */
export * from "../../supabase/functions/_shared/dispatch";
