-- Create the seller's own setup row only when they explicitly save pickup or catalogue settings.
-- This avoids reporting a successful UPDATE that matched zero rows for a newly assigned Seller.
CREATE OR REPLACE FUNCTION public.ensure_seller_profile()
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_business_name text;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION USING ERRCODE = '28000', MESSAGE = 'Sign in to set up a seller profile.';
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM public.profile_roles
    WHERE user_id = v_uid AND role = 'seller'
  ) THEN
    RAISE EXCEPTION USING ERRCODE = '42501', MESSAGE = 'Only accounts with the Seller role can create a seller profile.';
  END IF;

  SELECT coalesce(nullif(btrim(p.display_name), ''), 'Seller')
    INTO v_business_name
    FROM public.profiles AS p
   WHERE p.id = v_uid;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'Your account profile could not be found.';
  END IF;

  INSERT INTO public.seller_profiles (user_id, business_name)
  VALUES (v_uid, v_business_name)
  ON CONFLICT (user_id) DO NOTHING;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_seller_profile() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.ensure_seller_profile() TO authenticated;
