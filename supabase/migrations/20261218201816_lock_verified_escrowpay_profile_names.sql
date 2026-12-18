-- A provider-verified identity name is immutable to the account owner.
-- The profile trigger is the authoritative control; the narrow RPC only tells the owner
-- whether the UI should render the name field as read-only.
CREATE OR REPLACE FUNCTION public.prevent_verified_escrowpay_name_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $$
BEGIN
  IF NEW.display_name IS DISTINCT FROM OLD.display_name
     AND EXISTS (
       SELECT 1
       FROM public.marketplace_provider_participants AS participant
       WHERE participant.user_id = OLD.id
         AND participant.provider_name = 'escrowpay'
         AND participant.verification_status = 'verified'
         AND participant.verified_name_match IS TRUE
     ) THEN
    RAISE EXCEPTION USING
      ERRCODE = '23514',
      MESSAGE = 'Your name is locked after provider identity verification.';
  END IF;

  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.prevent_verified_escrowpay_name_change() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS profiles_verified_identity_name_guard ON public.profiles;
CREATE TRIGGER profiles_verified_identity_name_guard
  BEFORE UPDATE OF display_name ON public.profiles
  FOR EACH ROW
  EXECUTE FUNCTION public.prevent_verified_escrowpay_name_change();

CREATE OR REPLACE FUNCTION public.my_escrowpay_identity_name_locked()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.marketplace_provider_participants AS participant
    WHERE participant.user_id = (SELECT auth.uid())
      AND participant.provider_name = 'escrowpay'
      AND participant.verification_status = 'verified'
      AND participant.verified_name_match IS TRUE
  );
$$;

REVOKE ALL ON FUNCTION public.my_escrowpay_identity_name_locked() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.my_escrowpay_identity_name_locked() TO authenticated;
