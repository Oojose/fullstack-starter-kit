-- Record the provider result while holding the profile row lock.
-- This closes the race between the profile-name snapshot used for provider matching
-- and a concurrent profile-name update while the provider request is in flight.
CREATE OR REPLACE FUNCTION public.record_escrowpay_participant_verification(
  p_user_id uuid,
  p_expected_profile_name text,
  p_party_id text,
  p_subject_type text,
  p_verification_status text,
  p_verified_name_match boolean,
  p_verified_at timestamptz,
  p_last_checked_at timestamptz,
  p_safe_metadata jsonb
)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog, public
SET row_security = off
AS $$
DECLARE
  current_profile_name text;
BEGIN
  IF p_user_id IS NULL OR p_party_id IS NULL OR length(trim(p_party_id)) = 0 THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'A valid user and provider party are required.';
  END IF;
  IF p_subject_type NOT IN ('individual', 'business') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid provider subject type.';
  END IF;
  IF p_verification_status NOT IN ('verified', 'rejected', 'pending') THEN
    RAISE EXCEPTION USING ERRCODE = '22023', MESSAGE = 'Invalid provider verification status.';
  END IF;
  IF p_verification_status = 'verified' AND p_verified_name_match IS DISTINCT FROM TRUE THEN
    RAISE EXCEPTION USING ERRCODE = '23514', MESSAGE = 'A verified participant must have a confirmed name match.';
  END IF;

  SELECT profile.display_name
    INTO current_profile_name
    FROM public.profiles AS profile
   WHERE profile.id = p_user_id
   FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION USING ERRCODE = 'P0002', MESSAGE = 'The account profile could not be found.';
  END IF;
  IF current_profile_name IS DISTINCT FROM p_expected_profile_name THEN
    RAISE EXCEPTION USING ERRCODE = '40001', MESSAGE = 'Profile name changed while provider verification was processing.';
  END IF;

  INSERT INTO public.marketplace_provider_participants (
    user_id, provider_name, provider_environment, party_id, subject_type,
    verification_status, verified_name_match, verified_at, last_checked_at,
    safe_metadata, updated_at
  ) VALUES (
    p_user_id, 'escrowpay', 'test', p_party_id, p_subject_type,
    p_verification_status, p_verified_name_match, p_verified_at, p_last_checked_at,
    coalesce(p_safe_metadata, '{}'::jsonb), coalesce(p_last_checked_at, now())
  )
  ON CONFLICT (provider_name, provider_environment, user_id)
  DO UPDATE SET
    party_id = EXCLUDED.party_id,
    subject_type = EXCLUDED.subject_type,
    verification_status = EXCLUDED.verification_status,
    verified_name_match = EXCLUDED.verified_name_match,
    verified_at = EXCLUDED.verified_at,
    last_checked_at = EXCLUDED.last_checked_at,
    safe_metadata = EXCLUDED.safe_metadata,
    updated_at = EXCLUDED.updated_at;

  RETURN p_verification_status = 'verified' AND p_verified_name_match IS TRUE;
END;
$$;

REVOKE ALL ON FUNCTION public.record_escrowpay_participant_verification(uuid, text, text, text, text, boolean, timestamptz, timestamptz, jsonb)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_escrowpay_participant_verification(uuid, text, text, text, text, boolean, timestamptz, timestamptz, jsonb)
  TO service_role;
