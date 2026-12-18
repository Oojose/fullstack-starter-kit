-- Cover the remaining high-impact foreign-key lookup paths.
-- Orders and messages already have leading-column indexes; avoid redundant duplicates.
CREATE INDEX IF NOT EXISTS idx_audit_log_actor_user_id
  ON public.audit_log (actor_user_id);

CREATE INDEX IF NOT EXISTS idx_settlement_lines_payee_id
  ON public.settlement_lines (payee_id);

CREATE INDEX IF NOT EXISTS idx_shipments_transporter_id
  ON public.shipments (transporter_id);
