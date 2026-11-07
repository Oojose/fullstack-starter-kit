-- Explicit terms-acceptance tracking, so "buyer accepts the deal" is a real, auditable step
-- rather than implied by whoever creates the order. Any role can initiate (initiated_by);
-- whichever side didn't initiate has to accept before an order gets created from the deal.
-- Agent-initiated deals need BOTH buyer and seller to accept, since the agent is proposing on
-- behalf of two people who may not have talked yet.
alter table deals
  add column initiated_by uuid references profiles(id),
  add column initiator_role user_role,
  add column buyer_accepted_at timestamptz,
  add column seller_accepted_at timestamptz;

-- Backfill existing seed rows (all agent-initiated in seed.sql) so they read as already-agreed.
update deals set initiated_by = agent_id, initiator_role = 'agent', buyer_accepted_at = created_at, seller_accepted_at = created_at
  where initiated_by is null;
