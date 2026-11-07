GRANT SELECT ON public.user_roles TO anon;
CREATE POLICY user_roles_anonymous_none ON public.user_roles FOR SELECT TO anon USING (false);
CREATE OR REPLACE FUNCTION public.caller_is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY INVOKER SET search_path = public AS $$ SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'platform_admin') $$;