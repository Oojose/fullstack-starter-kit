-- 0020: atomic "publish a new version" for admin-tunable config. Each call deactivates the current
-- active row and inserts the new one in ONE transaction (the unique "one active" indexes would
-- otherwise make a two-step client write fail or leave zero active rows). History is preserved:
-- old rows stay, inactive, with who/when/why. Admin-only, enforced inside the function.
create or replace function assert_platform_admin() returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and is_platform_admin) then
    raise exception 'Platform admin only.' using errcode = 'insufficient_privilege';
  end if;
end $$;

create or replace function admin_publish_fee_rule(p_vehicle vehicle_type, p_base numeric, p_per_km numeric, p_cross numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update fee_rules set is_active = false where vehicle_type = p_vehicle and is_active;
  insert into fee_rules(vehicle_type, base_fee, per_km_rate, cross_city_multiplier, is_active, created_by, note)
    values (p_vehicle, p_base, p_per_km, p_cross, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'FEE_RULE_PUBLISHED', 'fee_rule', v_id, jsonb_build_object('vehicle', p_vehicle, 'base', p_base, 'per_km', p_per_km, 'cross', p_cross, 'note', p_note));
  return v_id;
end $$;

create or replace function admin_publish_commission(p_pct numeric, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update platform_commission_configs set is_active = false where is_active;
  insert into platform_commission_configs(commission_pct, is_active, created_by, note) values (p_pct, true, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (auth.uid(), 'COMMISSION_PUBLISHED', 'commission_config', v_id, jsonb_build_object('pct', p_pct, 'note', p_note));
  return v_id;
end $$;

create or replace function admin_publish_dispatch_weights(p jsonb, p_note text)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  if coalesce(trim(p_note), '') = '' then raise exception 'A note explaining the change is required.'; end if;
  update dispatch_weight_configs set is_active = false where is_active;
  insert into dispatch_weight_configs(is_active, availability_weight, service_area_match_weight, category_match_weight, acceptance_performance_weight,
    completion_performance_weight, reliability_weight, rating_weight, active_workload_penalty, recent_failure_penalty, offer_timeout_minutes, created_by, note)
  values (true, (p->>'availabilityWeight')::numeric, (p->>'serviceAreaMatchWeight')::numeric, (p->>'categoryMatchWeight')::numeric,
    (p->>'acceptancePerformanceWeight')::numeric, (p->>'completionPerformanceWeight')::numeric, (p->>'reliabilityWeight')::numeric,
    (p->>'ratingWeight')::numeric, (p->>'activeWorkloadPenalty')::numeric, (p->>'recentFailurePenalty')::numeric,
    (p->>'offerTimeoutMinutes')::int, auth.uid(), p_note) returning id into v_id;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state) values (auth.uid(), 'DISPATCH_WEIGHTS_PUBLISHED', 'dispatch_config', v_id, p || jsonb_build_object('note', p_note));
  return v_id;
end $$;

revoke all on function admin_publish_fee_rule(vehicle_type, numeric, numeric, numeric, text) from public, anon;
revoke all on function admin_publish_commission(numeric, text) from public, anon;
revoke all on function admin_publish_dispatch_weights(jsonb, text) from public, anon;
grant execute on function admin_publish_fee_rule(vehicle_type, numeric, numeric, numeric, text) to authenticated;
grant execute on function admin_publish_commission(numeric, text) to authenticated;
grant execute on function admin_publish_dispatch_weights(jsonb, text) to authenticated;
