do $$
declare r record;
begin
 for r in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace
 where n.nspname='public' and p.proname=any(array[
 'block_ledger_mutation','verification_checks_no_raw_ids','support_transition_allowed','set_updated_at','touch_conversation',
 'is_seller_of_order','is_buyer_of_order','is_agent_of_order','orders_inspection_flag','orders_contract_immutable',
 'payout_profile_guard','sourcer_profile_guard','payout_recipient_guard','sourcing_messages_append_only','support_priority_for',
 'support_sla_hours','dispute_events_chain','dispute_proposals_freeze','dispute_transition_allowed','geo_distance_m',
 'geo_point_segment_m','seller_profiles_guard','agent_profiles_guard'])
 loop execute format('alter function %s set search_path = public, pg_temp',r.signature); end loop;
end $$;
revoke all privileges on table public.dispatch_scores,public.dispute_bundle_items,public.idempotency_keys,
 public.jury_deliberation_messages,public.payment_webhook_events,public.rate_limit_events,public.route_deviation_alerts,
 public.scheduled_jobs,public.sourcer_dispatch_weight_configs,public.verification_provider_events,public.webhook_events
 from anon,authenticated;
grant all privileges on table public.dispatch_scores,public.dispute_bundle_items,public.idempotency_keys,
 public.jury_deliberation_messages,public.payment_webhook_events,public.rate_limit_events,public.route_deviation_alerts,
 public.scheduled_jobs,public.sourcer_dispatch_weight_configs,public.verification_provider_events,public.webhook_events
 to service_role;
revoke all on function public.enforce_dispute_chat_restriction(),public.handle_new_user(),
 public.queue_notification_deliveries(),public.shipment_close_on_order(),public.sync_admin_role_compatibility()
 from public,anon,authenticated;