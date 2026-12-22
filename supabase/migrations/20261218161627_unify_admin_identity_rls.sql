-- Keep every back-office read and privileged assertion on the same authoritative
-- identity source: user_roles.platform_admin plus the current AAL2 session.
-- The compatibility profile flag remains synchronized by its existing trigger,
-- but it is not used as an independent authorization source.

ALTER POLICY audit_admin_read
ON public.audit_log
TO authenticated
USING (public.caller_is_platform_admin());

ALTER POLICY category_versions_admin_read
ON public.category_schema_versions
TO authenticated
USING (public.caller_is_platform_admin());

ALTER POLICY dispute_entries_read
ON public.dispute_entries
TO authenticated
USING (
  EXISTS (
    SELECT 1
    FROM public.orders o
    WHERE o.id = dispute_entries.order_id
      AND (
        (SELECT auth.uid()) = o.buyer_id
        OR (SELECT auth.uid()) = o.seller_id
        OR (SELECT auth.uid()) = o.agent_id
      )
  )
  OR EXISTS (
    SELECT 1
    FROM public.sourcing_requests r
    WHERE r.id = dispute_entries.sourcing_request_id
      AND (
        (SELECT auth.uid()) = r.client_id
        OR (SELECT auth.uid()) = r.sourcer_id
      )
  )
  OR public.caller_is_platform_admin()
);

CREATE OR REPLACE FUNCTION public.assert_platform_admin()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
begin
  if not public.caller_is_platform_admin_identity() then
    raise exception 'Platform admin only.' using errcode='insufficient_privilege';
  end if;

  if not public.admin_session_ok() then
    raise exception 'Enter your two-step sign-in code to continue.'
      using errcode='insufficient_privilege', hint='mfa_verify_required';
  end if;
end
$function$;

CREATE OR REPLACE FUNCTION public.verify_audit_chain()
RETURNS TABLE(broken_seq bigint, reason text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO 'public', 'pg_temp'
AS $function$
declare
  r public.audit_log;
  v_prev text := null;
  v_expect bigint := 0;
begin
  if auth.role() <> 'service_role' and not public.caller_is_platform_admin() then
    raise exception 'Only platform admins can verify the audit trail.'
      using errcode='insufficient_privilege';
  end if;

  for r in select * from public.audit_log order by seq loop
    v_expect := v_expect + 1;
    if r.seq <> v_expect then
      broken_seq := r.seq;
      reason := 'a row is missing or out of order before this one';
      return next;
      return;
    end if;
    if r.prev_hash is distinct from v_prev then
      broken_seq := r.seq;
      reason := 'link to the previous row does not match';
      return next;
      return;
    end if;
    if r.row_hash is distinct from public.audit_log_row_hash(r) then
      broken_seq := r.seq;
      reason := 'this row was changed after it was written';
      return next;
      return;
    end if;
    v_prev := r.row_hash;
  end loop;
end
$function$;
