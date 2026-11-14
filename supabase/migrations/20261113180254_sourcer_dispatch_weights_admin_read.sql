create policy sourcer_dispatch_weights_admin_read
on public.sourcer_dispatch_weight_configs
for select to authenticated
using (public.caller_is_platform_admin());