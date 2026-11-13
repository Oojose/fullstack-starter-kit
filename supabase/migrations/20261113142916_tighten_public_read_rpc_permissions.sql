alter function public.phone_is_valid(text,text) security invoker;
alter function public.phone_is_valid(text,text) set search_path = public, pg_temp;
revoke all on function public.country_payment_methods_available(text) from anon;
grant execute on function public.country_payment_methods_available(text) to authenticated,service_role;