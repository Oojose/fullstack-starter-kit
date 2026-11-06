CREATE TABLE public.user_roles (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
 role text NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(user_id, role)
);
GRANT SELECT ON public.user_roles TO authenticated;
GRANT ALL ON public.user_roles TO service_role;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
CREATE POLICY user_roles_read_own ON public.user_roles FOR SELECT TO authenticated USING (user_id = auth.uid());
INSERT INTO public.user_roles(user_id, role) SELECT id, 'platform_admin' FROM public.profiles WHERE is_platform_admin = true ON CONFLICT DO NOTHING;
CREATE OR REPLACE FUNCTION public.caller_is_platform_admin() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
 SELECT EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = auth.uid() AND role = 'platform_admin')
$$;
REVOKE ALL ON FUNCTION public.caller_is_platform_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.caller_is_platform_admin() TO anon, authenticated, service_role;
CREATE OR REPLACE FUNCTION public.assert_platform_admin() RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
 IF NOT public.caller_is_platform_admin() THEN RAISE EXCEPTION 'Platform admin only.' USING errcode = 'insufficient_privilege'; END IF;
END $$;
CREATE OR REPLACE FUNCTION public.profiles_guard() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
 IF auth.uid() IS NOT NULL THEN
  IF new.is_platform_admin IS DISTINCT FROM old.is_platform_admin THEN
   RAISE EXCEPTION 'Administrator access is managed by trusted operations.' USING errcode = 'insufficient_privilege';
  END IF;
  IF NOT public.caller_is_platform_admin() AND (new.role IS DISTINCT FROM old.role OR new.verification_status IS DISTINCT FROM old.verification_status) THEN
   RAISE EXCEPTION 'Only TES operations can change role or verification.' USING errcode = 'insufficient_privilege';
  END IF;
 END IF;
 RETURN new;
END $$;
CREATE FUNCTION public.sync_admin_role_compatibility() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE target uuid;
BEGIN
 IF TG_OP = 'DELETE' THEN target := OLD.user_id; ELSE target := NEW.user_id; END IF;
 UPDATE public.profiles SET is_platform_admin = EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = target AND role = 'platform_admin') WHERE id = target;
 IF TG_OP = 'UPDATE' AND OLD.user_id IS DISTINCT FROM NEW.user_id THEN
  UPDATE public.profiles SET is_platform_admin = EXISTS(SELECT 1 FROM public.user_roles WHERE user_id = OLD.user_id AND role = 'platform_admin') WHERE id = OLD.user_id;
 END IF;
 IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION public.sync_admin_role_compatibility() FROM PUBLIC;
CREATE TRIGGER user_roles_sync_admin AFTER INSERT OR UPDATE OR DELETE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.sync_admin_role_compatibility();
CREATE FUNCTION public.user_roles_updated_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$ BEGIN NEW.updated_at := now(); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.user_roles_updated_at() FROM PUBLIC;
CREATE TRIGGER user_roles_updated_at BEFORE UPDATE ON public.user_roles FOR EACH ROW EXECUTE FUNCTION public.user_roles_updated_at();