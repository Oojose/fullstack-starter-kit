BEGIN;

DROP POLICY IF EXISTS logistics_config_read ON public.logistics_config;
CREATE POLICY logistics_config_read
  ON public.logistics_config FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS deposit_settings_read ON public.deposit_settings;
CREATE POLICY deposit_settings_read
  ON public.deposit_settings FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS markets_read ON public.markets;
CREATE POLICY markets_read
  ON public.markets FOR SELECT TO authenticated
  USING (is_active);

DROP POLICY IF EXISTS verification_policies_read ON public.verification_policies;
CREATE POLICY verification_policies_read
  ON public.verification_policies FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS sourcer_profiles_read ON public.sourcer_profiles;
CREATE POLICY sourcer_profiles_read
  ON public.sourcer_profiles FOR SELECT TO authenticated
  USING (user_id = (SELECT auth.uid()) OR public.caller_is_platform_admin());

DROP POLICY IF EXISTS fx_rates_read ON public.fx_rates;
CREATE POLICY fx_rates_read
  ON public.fx_rates FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS jury_policy_read ON public.jury_policy;
CREATE POLICY jury_policy_read
  ON public.jury_policy FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS dispute_settings_read ON public.dispute_settings;
CREATE POLICY dispute_settings_read
  ON public.dispute_settings FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS dispatch_weights_select_all ON public.dispatch_weight_configs;
CREATE POLICY dispatch_weights_select_all
  ON public.dispatch_weight_configs FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS fee_rules_select_all ON public.fee_rules;
CREATE POLICY fee_rules_select_all
  ON public.fee_rules FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

DROP POLICY IF EXISTS sourcer_areas_read ON public.sourcer_service_areas;
CREATE POLICY sourcer_areas_read
  ON public.sourcer_service_areas FOR SELECT TO authenticated
  USING (sourcer_id = (SELECT auth.uid()) OR public.caller_is_platform_admin());

DROP POLICY IF EXISTS adjudication_terms_read ON public.adjudication_terms;
CREATE POLICY adjudication_terms_read
  ON public.adjudication_terms FOR SELECT TO authenticated
  USING (is_current);
REVOKE SELECT ON TABLE public.adjudication_terms FROM anon;
GRANT SELECT ON TABLE public.adjudication_terms TO authenticated;

DROP POLICY IF EXISTS commission_configs_select_all ON public.platform_commission_configs;
CREATE POLICY commission_configs_select_all
  ON public.platform_commission_configs FOR SELECT TO authenticated
  USING (public.caller_is_platform_admin());

COMMIT;