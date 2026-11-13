revoke all on function public.capability_check(uuid,text),public.verification_summary(uuid) from public,anon,authenticated;
grant execute on function public.capability_check(uuid,text),public.verification_summary(uuid) to service_role;
revoke all on function public.rls_auto_enable() from public,anon,authenticated;
revoke all on function public.verify_audit_chain() from public,anon;
grant execute on function public.verify_audit_chain() to authenticated,service_role;