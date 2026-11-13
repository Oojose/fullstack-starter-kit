revoke all on function public.country_payment_methods_available(text) from public, anon;
grant execute on function public.country_payment_methods_available(text) to authenticated, service_role;