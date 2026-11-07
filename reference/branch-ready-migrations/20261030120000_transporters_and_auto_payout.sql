-- Item 4: sellers and sourcers choose transporters they know (on the app or not); the transporter is paid automatically after the buyer signs off.
-- Apply AFTER 20261030110000. NOT RUN against a live database when written (no Postgres available to the author): use a Supabase branch and the checks at the bottom.
--
--  * "My transporters": a personal address book (known_transporters). Entries are on-app transporters, or GENERATED ACCOUNTS for people who aren't on the app yet
--    (agent_profiles.managed = true). A generated account is a real TES account created from a name and phone number; the person can claim it later by signing in
--    with that phone number (needs Phone sign-in enabled in Supabase Auth) and proving they know the payout account's last 4 digits.
--  * Until it is claimed, a generated account CANNOT withdraw (request-withdrawal refuses it); the only money movement is the automatic payout to the bank account
--    whose holder name the bank itself confirmed matches the transporter's name.
--  * Payout: after settlement, the delivery fee goes to the transporter's wallet as before, and if auto_payout is on and a verified bank account exists, the same
--    amount is sent to that account through the existing withdrawal machinery (hold -> transfer -> webhook/reconcile).

-- ============================================================ A. generated accounts
alter table agent_profiles
  add column if not exists managed boolean not null default false,
  add column if not exists created_by uuid references profiles(id),
  add column if not exists phone text,
  add column if not exists claimed_at timestamptz,
  add column if not exists auto_payout boolean not null default false;
create unique index if not exists agent_profiles_phone_uniq on agent_profiles (phone) where phone is not null;

-- Normalise a phone number to E.164 (Nigerian local formats 080…/234…, or an international +number). Mirrors normalizePhone() in _shared/phone.ts.
create or replace function _norm_phone(p text) returns text language sql immutable as $$
  select case
    when regexp_replace(coalesce(p, ''), '[^0-9+]', '', 'g') ~ '^\+[1-9][0-9]{7,14}$' then regexp_replace(p, '[^0-9+]', '', 'g')
    when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') ~ '^0[789][01][0-9]{8}$' then '+234' || substr(regexp_replace(p, '[^0-9]', '', 'g'), 2)
    when regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') ~ '^234[789][01][0-9]{8}$' then '+' || regexp_replace(p, '[^0-9]', '', 'g')
    else null end;
$$;

-- ============================================================ B. the address book
create table if not exists known_transporters (
  owner_id uuid not null references profiles(id) on delete cascade,
  agent_id uuid not null references profiles(id) on delete cascade,
  nickname text check (nickname is null or length(nickname) <= 60),
  created_at timestamptz not null default now(),
  primary key (owner_id, agent_id)
);
GRANT SELECT ON public.known_transporters TO authenticated;
GRANT ALL ON public.known_transporters TO service_role;

alter table known_transporters enable row level security;
drop policy if exists known_transporters_select_own on known_transporters;
create policy known_transporters_select_own on known_transporters for select using (owner_id = auth.uid());
revoke insert, update, delete on known_transporters from authenticated, anon;   -- written only by the functions below and the add-transporter Edge Function

create or replace function my_transporters() returns table (
  agent_id uuid, name text, phone text, nickname text, managed boolean, claimed boolean, on_app boolean, auto_payout boolean,
  bank_name text, account_last4 text, has_payout boolean, created_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  return query
    select k.agent_id, p.display_name, coalesce(ap.phone, p.phone), k.nickname, ap.managed, (ap.claimed_at is not null), (not ap.managed or ap.claimed_at is not null), ap.auto_payout,
           pp.bank_name, right(regexp_replace(coalesce(pp.account_identifier, ''), '[\s-]', '', 'g'), 4), (pp.id is not null), k.created_at
    from known_transporters k
    join profiles p on p.id = k.agent_id
    join agent_profiles ap on ap.user_id = k.agent_id
    left join lateral (select x.* from payout_profiles x where x.user_id = k.agent_id and x.verification_status = 'verified' order by x.is_default desc, x.created_at desc limit 1) pp on true
    where k.owner_id = auth.uid()
    order by k.created_at desc;
end $$;

-- Look up a transporter who is ALREADY on TES by phone number (so people aren't duplicated). Returns a first name and nothing else; limited to 20 lookups an hour.
create or replace function find_transporter(p_phone text) returns table (agent_id uuid, name text, on_app boolean, already_known boolean)
language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_phone text := _norm_phone(p_phone); v_n int;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if v_phone is null then raise exception 'Enter a valid phone number, for example 0803 123 4567.'; end if;
  select count(*) into v_n from audit_log where actor_user_id = v_uid and action = 'TRANSPORTER_LOOKUP' and created_at > now() - interval '1 hour';
  if v_n >= 20 then raise exception 'Too many lookups this hour. Please wait a little.'; end if;
  insert into audit_log (actor_user_id, action, entity_type) values (v_uid, 'TRANSPORTER_LOOKUP', 'transporter');
  return query
    select ap.user_id, split_part(p.display_name, ' ', 1), (not ap.managed or ap.claimed_at is not null),
           exists (select 1 from known_transporters k where k.owner_id = v_uid and k.agent_id = ap.user_id)
    from agent_profiles ap join profiles p on p.id = ap.user_id
    where ap.phone = v_phone or _norm_phone(p.phone) = v_phone
    limit 1;
end $$;

create or replace function add_known_transporter(p_agent uuid, p_nickname text default null) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if p_agent = v_uid then raise exception 'You can''t add yourself.'; end if;
  if not exists (select 1 from agent_profiles where user_id = p_agent) then raise exception 'That person isn''t a transporter on TES.'; end if;
  insert into known_transporters (owner_id, agent_id, nickname) values (v_uid, p_agent, nullif(left(trim(coalesce(p_nickname, '')), 60), '')) on conflict (owner_id, agent_id) do update set nickname = excluded.nickname;
end $$;

create or replace function remove_known_transporter(p_agent uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  delete from known_transporters where owner_id = auth.uid() and agent_id = p_agent;
end $$;

-- Used by the add-transporter Edge Function (service role only): is a number already attached to an agent account?
create or replace function _find_agent_by_phone(p_phone text) returns uuid language sql stable security definer set search_path = public as $$
  select ap.user_id from agent_profiles ap join profiles p on p.id = ap.user_id where ap.phone = _norm_phone(p_phone) or _norm_phone(p.phone) = _norm_phone(p_phone) limit 1;
$$;

-- ============================================================ C. claiming a generated account
create or replace function claim_managed_account(p_last4 text) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_ap agent_profiles%rowtype; v_last4 text; v_avail bigint;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_ap from agent_profiles where user_id = v_uid for update;
  if not found or not v_ap.managed then raise exception 'There is nothing to claim on this account.'; end if;
  if v_ap.claimed_at is not null then return; end if;
  select right(regexp_replace(account_identifier, '[\s-]', '', 'g'), 4) into v_last4 from payout_profiles where user_id = v_uid and verification_status = 'verified' order by is_default desc, created_at desc limit 1;
  if v_last4 is not null then
    if coalesce(trim(p_last4), '') <> v_last4 then raise exception 'Those digits don''t match the account we pay into. Check and try again.'; end if;
  else
    select coalesce(sum(available_minor), 0) into v_avail from wallet_balances where user_id = v_uid;
    if v_avail > 0 then raise exception 'There is money waiting on this account. Please contact TES support to claim it.'; end if;
  end if;
  update agent_profiles set claimed_at = now() where user_id = v_uid;
  insert into audit_log (actor_user_id, action, entity_type, entity_id) values (v_uid, 'MANAGED_ACCOUNT_CLAIMED', 'profile', v_uid);
end $$;

-- ============================================================ D. delivery by a transporter the seller knows
alter table orders drop constraint if exists orders_delivery_selection_mode_check;
alter table orders add constraint orders_delivery_selection_mode_check check (delivery_selection_mode in ('seller_selects', 'buyer_seller_agree', 'tes_auto', 'tes_recommended', 'seller_known'));
-- A transporter who isn't on the app can't enter the buyer's handover code, so the seller records the delivery for them; the buyer's receipt confirmation is still what releases money.
alter table delivery_evidence drop constraint if exists delivery_evidence_kind_check;
alter table delivery_evidence add constraint delivery_evidence_kind_check check (kind in ('agent_handover', 'seller_self_delivery', 'seller_attested_off_app_transporter'));
alter table orders add column if not exists agent_payout_withdrawal_id uuid references withdrawal_requests(id);
alter table orders add column if not exists agent_payout_note text;

-- ============================================================ E. payout accounts confirmed by the bank
alter table payout_profiles add column if not exists verified_via text check (verified_via is null or verified_via in ('ops', 'bank_resolution'));

create table if not exists auto_payout_config (
  id boolean primary key default true check (id),
  enabled boolean not null default true,
  max_transfer_minor bigint not null default 20000000 check (max_transfer_minor > 0)       -- 200,000 NGN per automatic transfer; above this, operations review it
);
GRANT SELECT ON public.auto_payout_config TO authenticated;
GRANT ALL ON public.auto_payout_config TO service_role;

insert into auto_payout_config default values on conflict do nothing;
alter table auto_payout_config enable row level security;
drop policy if exists auto_payout_config_read on auto_payout_config;
create policy auto_payout_config_read on auto_payout_config for select using (auth.uid() is not null);

-- What the buyer / seller of an order sees about paying the transporter. Never shows the full account number.
create or replace function order_transporter_payout(p_order uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_o orders%rowtype; v_agent uuid; v_ap agent_profiles%rowtype; v_name text; v_pp payout_profiles%rowtype; v_w withdrawal_requests%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_o from orders where id = p_order;
  if not found or v_uid not in (v_o.buyer_id, v_o.seller_id) then raise exception 'Order not found.'; end if;
  v_agent := coalesce(v_o.agent_id, v_o.selected_delivery_agent_id);
  if v_agent is null then return jsonb_build_object('hasTransporter', false); end if;
  select * into v_ap from agent_profiles where user_id = v_agent;
  select display_name into v_name from profiles where id = v_agent;
  select * into v_pp from payout_profiles where user_id = v_agent and verification_status = 'verified' order by is_default desc, created_at desc limit 1;
  if v_o.agent_payout_withdrawal_id is not null then select * into v_w from withdrawal_requests where id = v_o.agent_payout_withdrawal_id; end if;
  return jsonb_build_object(
    'hasTransporter', true, 'agentId', v_agent, 'name', v_name, 'managed', coalesce(v_ap.managed, false), 'claimed', v_ap.claimed_at is not null,
    'canEnterPayout', coalesce(v_ap.managed, false) and v_ap.claimed_at is null,
    'hasPayout', v_pp.id is not null, 'bankName', v_pp.bank_name, 'accountLast4', case when v_pp.id is null then null else right(regexp_replace(v_pp.account_identifier, '[\s-]', '', 'g'), 4) end,
    'autoPayout', coalesce(v_ap.auto_payout, false), 'orderStatus', v_o.status::text,
    'payoutStatus', v_w.status, 'payoutNote', v_o.agent_payout_note);
end $$;

-- ============================================================ F. a Sourcer's (or client's) chosen transporter for a sourcing request
alter table sourcing_requests add column if not exists transporter_id uuid references profiles(id);
create or replace function set_sourcing_transporter(p_request uuid, p_agent uuid) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_r sourcing_requests%rowtype;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  select * into v_r from sourcing_requests where id = p_request;
  if not found or v_uid not in (v_r.client_id, v_r.sourcer_id) then raise exception 'Request not found.'; end if;
  if p_agent is not null and not exists (select 1 from known_transporters where owner_id = v_uid and agent_id = p_agent) then raise exception 'Add this transporter to your list first.'; end if;
  update sourcing_requests set transporter_id = p_agent where id = p_request;
  insert into audit_log (actor_user_id, action, entity_type, entity_id, after_state) values (v_uid, 'SOURCING_TRANSPORTER_SET', 'sourcing_request', p_request, jsonb_build_object('transporter', p_agent));
end $$;

-- ============================================================ G. small read helpers for the screens
-- Am I a generated account that hasn't been claimed yet? (drives the "Confirm your account" card)
create or replace function my_managed_state() returns jsonb language sql stable security definer set search_path = public as $$
  select coalesce((select jsonb_build_object('managed', ap.managed, 'claimed', ap.claimed_at is not null,
           'hasPayout', exists (select 1 from payout_profiles x where x.user_id = ap.user_id and x.verification_status = 'verified'))
         from agent_profiles ap where ap.user_id = auth.uid()), jsonb_build_object('managed', false, 'claimed', false, 'hasPayout', false));
$$;

-- Who is the chosen transporter on a sourcing request? (only the client and the Sourcer may ask)
create or replace function sourcing_transporter(p_request uuid) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v_r sourcing_requests%rowtype; v_ap agent_profiles%rowtype; v_name text;
begin
  if auth.uid() is null then raise exception 'Not authenticated.'; end if;
  select * into v_r from sourcing_requests where id = p_request;
  if not found or auth.uid() not in (v_r.client_id, v_r.sourcer_id) then raise exception 'Request not found.'; end if;
  if v_r.transporter_id is null then return jsonb_build_object('chosen', false); end if;
  select * into v_ap from agent_profiles where user_id = v_r.transporter_id;
  select display_name into v_name from profiles where id = v_r.transporter_id;
  return jsonb_build_object('chosen', true, 'agentId', v_r.transporter_id, 'name', v_name, 'onApp', not coalesce(v_ap.managed, false) or v_ap.claimed_at is not null);
end $$;

-- ============================================================ permissions
do $$
declare f text;
begin
  foreach f in array array['my_transporters()', 'find_transporter(text)', 'add_known_transporter(uuid,text)', 'remove_known_transporter(uuid)', 'claim_managed_account(text)', 'order_transporter_payout(uuid)', 'set_sourcing_transporter(uuid,uuid)', 'my_managed_state()', 'sourcing_transporter(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated, service_role', f);
  end loop;
  revoke all on function public._find_agent_by_phone(text) from public, anon, authenticated;
  grant execute on function public._find_agent_by_phone(text) to service_role;
  revoke all on function public._norm_phone(text) from public, anon;
  grant execute on function public._norm_phone(text) to authenticated, service_role;
end $$;

-- ============================================================ checks (branch, signed-in users)
--  1. As a seller: select * from find_transporter('0803 123 4567');         -- nothing, or a first name if that number is already a transporter
--  2. Call the add-transporter Edge Function with a name and phone          -- creates a generated account; select * from my_transporters();
--  3. As that transporter's account (phone sign-in): request-withdrawal     -- refused until claim_managed_account('<last 4 of the account>') succeeds
--  4. Assign them to a FUNDED order (select-delivery-agent mode seller_known) -> order becomes IN_FULFILLMENT with agent_id set
--  5. Ship, mark delivered (seller attests), buyer confirms receipt          -> settlement, then a withdrawal_requests row 'autopay:<order>:1' appears; with Paystack TEST keys it completes
--  6. select order_transporter_payout('<order id>');                         -- bank + last 4 only
-- Rollback: drop the functions above; drop table known_transporters, auto_payout_config; alter table agent_profiles drop column managed, created_by, phone, claimed_at, auto_payout;
--           restore the two check constraints from migrations 0022; alter table orders drop column agent_payout_withdrawal_id, agent_payout_note.
