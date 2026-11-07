-- 0043: back-office reporting. Every number comes from the live tables (orders, ledger, settlements, withdrawals, sourcing, activity); nothing is
-- estimated or hard-coded. All functions are administrator-only (assert_platform_admin) and read-only. Money is returned in MINOR units per currency
-- and is never added across currencies.
--
-- DEFINITIONS (also shown in the admin screen):
--   Active user      someone who did something meaningful in the window: created or acted on an order, created or acted on a sourcing request,
--                    sent a message (order, deal or sourcing), took a deal action, asked for a withdrawal or wrote a dispute entry.
--                    Merely signing in, loading a page, or any automatic/background event does NOT count.
--   DAU / WAU / MAU  distinct active users in the 1 / 7 / 30 days ending at the end of the selected period.
--   GMV              value (order total) of orders that were funded or went further, created in the period. Not revenue.
--   Platform revenue what TES kept: credits to the platform_revenue account in the period (commission and platform fees), from the ledger.
--   Participant earnings  amounts paid out to a role by settlements in the period (settlement lines), by role.
--   Refunds          ledger entries of type refund in the period.
--   Held in escrow   current balance of all escrow accounts (ledger credits minus debits), by currency.
--   Outstanding payouts  withdrawal requests still requested or processing.

create or replace function _admin_activity(p_from timestamptz, p_to timestamptz) returns table (user_id uuid, at timestamptz)
language sql stable security definer set search_path = public as $$
  select actor_user_id, created_at from order_events where actor_user_id is not null and created_at >= p_from and created_at < p_to
  union all select buyer_id, created_at from orders where created_at >= p_from and created_at < p_to
  union all select client_id, created_at from sourcing_requests where created_at >= p_from and created_at < p_to
  union all select actor_id, created_at from sourcing_events where actor_id is not null and created_at >= p_from and created_at < p_to
  union all select sender_id, created_at from sourcing_messages where created_at >= p_from and created_at < p_to
  union all select sender_user_id, created_at from messages where sender_user_id is not null and created_at >= p_from and created_at < p_to
  union all select actor_user_id, created_at from deal_events where actor_user_id is not null and created_at >= p_from and created_at < p_to
  union all select user_id, requested_at from withdrawal_requests where requested_at >= p_from and requested_at < p_to
  union all select author_id, created_at from dispute_entries where created_at >= p_from and created_at < p_to
$$;
revoke all on function _admin_activity(timestamptz, timestamptz) from public, anon, authenticated;

create or replace function admin_overview(p_from timestamptz, p_to timestamptz) returns jsonb language plpgsql stable security definer set search_path = public as $$
declare r jsonb;
begin
  perform assert_platform_admin();
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Choose a valid period.'; end if;
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'users', jsonb_build_object(
      'registered', (select count(*) from profiles),
      'newInPeriod', (select count(*) from profiles where created_at >= p_from and created_at < p_to),
      'byRole', coalesce((select jsonb_object_agg(role, n) from (select role::text, count(*) n from profiles group by role) x), '{}'),
      'verifiedByRole', jsonb_build_object(
        'seller', (select count(*) from seller_profiles where verification_status = 'verified'),
        'agent', (select count(*) from agent_profiles where verification_status = 'verified'),
        'sourcer', (select count(*) from sourcer_profiles where verification_status = 'verified')),
      'suspended', (select count(*) from seller_profiles where verification_status = 'suspended') + (select count(*) from agent_profiles where verification_status = 'suspended') + (select count(*) from sourcer_profiles where verification_status = 'suspended'),
      'activeInPeriod', (select count(distinct user_id) from _admin_activity(p_from, p_to)),
      'dau', (select count(distinct user_id) from _admin_activity(p_to - interval '1 day', p_to)),
      'wau', (select count(distinct user_id) from _admin_activity(p_to - interval '7 days', p_to)),
      'mau', (select count(distinct user_id) from _admin_activity(p_to - interval '30 days', p_to))),
    'orders', jsonb_build_object(
      'total', (select count(*) from orders where status <> 'DRAFT' and created_at >= p_from and created_at < p_to),
      'completed', (select count(*) from orders where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to),
      'pending', (select count(*) from orders where status in ('SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK','DELIVERED_PENDING_REVIEW') and created_at >= p_from and created_at < p_to),
      'cancelled', (select count(*) from orders where status in ('CANCELLED','REJECTED') and created_at >= p_from and created_at < p_to),
      'disputed', (select count(*) from orders where status = 'DISPUTED' and created_at >= p_from and created_at < p_to),
      'resolvedDisputes', (select count(*) from orders where status = 'RESOLVED' and created_at >= p_from and created_at < p_to),
      'refunded', (select count(*) from orders where status = 'REFUNDED' and created_at >= p_from and created_at < p_to),
      'atRisk', (select count(*) from orders where status = 'AT_RISK'),
      'stalled', (select count(*) from orders where status in ('SUBMITTED','APPROVED','FUNDED','IN_FULFILLMENT','SHIPPED','AT_RISK') and updated_at < now() - interval '7 days'),
      'avgDeliveryHours', (select round((avg(extract(epoch from (delivered_at - created_at)) / 3600))::numeric, 1) from orders where delivered_at is not null and created_at >= p_from and created_at < p_to),
      'gmvMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, round(sum(total) * 100)::bigint v from orders where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'avgValueMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, round(avg(total) * 100)::bigint v from orders where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by currency) x), '{}')),
    'sourcing', jsonb_build_object(
      'total', (select count(*) from sourcing_requests where status <> 'DRAFT' and created_at >= p_from and created_at < p_to),
      'open', (select count(*) from sourcing_requests where status in ('SUBMITTED','MATCHING','SOURCER_OFFERED') and created_at >= p_from and created_at < p_to),
      'accepted', (select count(*) from sourcing_requests where sourcer_id is not null and created_at >= p_from and created_at < p_to),
      'completed', (select count(*) from sourcing_requests where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to),
      'disputed', (select count(*) from sourcing_requests where status = 'DISPUTED')),
    'money', jsonb_build_object(
      'platformRevenueMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(case direction when 'credit' then amount_minor else -amount_minor end) v from financial_ledger where account = 'platform_revenue' and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'earningsByRoleMinor', coalesce((select jsonb_object_agg(k, v) from (select l.role || ':' || s.currency k, sum(l.amount_minor) v from settlement_lines l join settlements s on s.id = l.settlement_id where l.role <> 'platform' and s.created_at >= p_from and s.created_at < p_to group by l.role, s.currency) x), '{}'),
      'refundsMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from financial_ledger where entry_type = 'refund' and direction = 'credit' and created_at >= p_from and created_at < p_to group by currency) x), '{}'),
      'heldInEscrowMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(case direction when 'credit' then amount_minor else -amount_minor end) v from financial_ledger where account like 'escrow:%' group by currency) x where v <> 0), '{}'),
      'outstandingPayoutsMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from withdrawal_requests where status in ('requested','processing') group by currency) x), '{}'),
      'paidOutMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from withdrawal_requests where status = 'completed' and completed_at >= p_from and completed_at < p_to group by currency) x), '{}'),
      'buyerSpendMinor', coalesce((select jsonb_object_agg(currency, v) from (select currency, sum(amount_minor) v from financial_ledger where entry_type = 'buyer_funding' and direction = 'credit' and created_at >= p_from and created_at < p_to group by currency) x), '{}')),
    'attention', jsonb_build_object(
      'openAccountRequests', (select count(*) from account_requests where status in ('open','in_review')),
      'accountsAwaitingReview', (select count(*) from seller_profiles where verification_status = 'pending') + (select count(*) from agent_profiles where verification_status = 'pending') + (select count(*) from sourcer_profiles where verification_status = 'pending'),
      'withdrawalsStuck', (select count(*) from withdrawal_requests where status in ('requested','processing') and coalesce(processed_at, requested_at) < now() - interval '1 day'),
      'activeOrderDisputes', (select count(*) from orders where status = 'DISPUTED'),
      'activeSourcingDisputes', (select count(*) from sourcing_requests where status = 'DISPUTED'))
  ) into r;
  return r;
end $$;

-- Time series in long format (bucket, metric, currency, value) so the screen can switch metric without mixing currencies.
-- metrics: registrations | orders | completed_orders | sourcing_requests | active_users | gmv | platform_revenue
create or replace function admin_timeseries(p_from timestamptz, p_to timestamptz, p_bucket text default 'day')
returns table (bucket timestamptz, metric text, currency text, value numeric) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_bucket not in ('day','week','month','quarter','year') then raise exception 'bucket must be day, week, month, quarter or year.'; end if;
  if p_from is null or p_to is null or p_to <= p_from then raise exception 'Choose a valid period.'; end if;
  if (p_to - p_from) > interval '800 days' then raise exception 'Choose a period of at most 800 days.'; end if;
  return query
    select date_trunc(p_bucket, created_at), 'registrations'::text, ''::text, count(*)::numeric from profiles where created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'orders', '', count(*)::numeric from orders where status <> 'DRAFT' and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'completed_orders', '', count(*)::numeric from orders where status in ('SETTLED','CLOSED') and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, created_at), 'sourcing_requests', '', count(*)::numeric from sourcing_requests where status <> 'DRAFT' and created_at >= p_from and created_at < p_to group by 1
    union all select date_trunc(p_bucket, a.at), 'active_users', '', count(distinct a.user_id)::numeric from _admin_activity(p_from, p_to) a group by 1
    union all select date_trunc(p_bucket, created_at), 'gmv', o.currency, round(sum(total) * 100) from orders o where status not in ('DRAFT','SUBMITTED','APPROVED','REJECTED','CANCELLED') and created_at >= p_from and created_at < p_to group by 1, o.currency
    union all select date_trunc(p_bucket, f.created_at), 'platform_revenue', f.currency, sum(case f.direction when 'credit' then f.amount_minor else -f.amount_minor end)::numeric from financial_ledger f where f.account = 'platform_revenue' and f.created_at >= p_from and f.created_at < p_to group by 1, f.currency
    order by 1, 2;
end $$;

-- Leaderboards. Each row says exactly what it measured: `stats` holds named numbers; amounts are minor units in `currency`.
--   buyer      completed orders and verified spending (ledger-funded orders that completed), requests submitted, conversion, disputes/refunds
--   seller     completed orders and sales value, settled net earnings (settlement lines for the seller), cancellations and disputes
--   sourcer    requests received (assigned), completed, success rate, agreed fees on completed requests (quoted fee), settled payouts
--   agent      deliveries assigned, delivered, success rate, delivery fees on delivered orders, settled earnings, failed deliveries
create or replace function admin_leaderboard(p_role text, p_from timestamptz, p_to timestamptz, p_limit int default 10)
returns table (user_id uuid, name text, currency text, rank_value numeric, rank_metric text, stats jsonb) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if p_role not in ('buyer','seller','sourcer','agent') then raise exception 'role must be buyer, seller, sourcer or agent.'; end if;
  p_limit := greatest(1, least(coalesce(p_limit, 10), 50));
  if p_role = 'buyer' then
    return query
      select p.id, p.display_name, o.currency, (sum(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100)::numeric, 'completed spending (minor units)'::text,
        jsonb_build_object('completedOrders', count(*) filter (where o.status in ('SETTLED','CLOSED')), 'requestsSubmitted', count(*) filter (where o.status <> 'DRAFT'),
          'conversionPct', round(100.0 * count(*) filter (where o.status in ('SETTLED','CLOSED')) / nullif(count(*) filter (where o.status <> 'DRAFT'), 0), 1),
          'avgOrderMinor', round(avg(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'refunds', count(*) filter (where o.status = 'REFUNDED'), 'lastOrderAt', max(o.created_at))
      from orders o join profiles p on p.id = o.buyer_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) filter (where o.status in ('SETTLED','CLOSED')) > 0
      order by 4 desc nulls last limit p_limit;
  elsif p_role = 'seller' then
    return query
      select p.id, p.display_name, o.currency, (sum(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100)::numeric, 'completed sales value (minor units)'::text,
        jsonb_build_object('completedOrders', count(*) filter (where o.status in ('SETTLED','CLOSED')), 'avgOrderMinor', round(avg(o.total) filter (where o.status in ('SETTLED','CLOSED')) * 100),
          'netEarningsMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'seller' and l.payee_id = p.id and s.currency = o.currency and s.created_at >= p_from and s.created_at < p_to),
          'cancelled', count(*) filter (where o.status in ('CANCELLED','REJECTED')), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'cancellationPct', round(100.0 * count(*) filter (where o.status in ('CANCELLED','REJECTED')) / nullif(count(*) filter (where o.status <> 'DRAFT'), 0), 1), 'lastOrderAt', max(o.created_at))
      from orders o join profiles p on p.id = o.seller_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) filter (where o.status in ('SETTLED','CLOSED')) > 0
      order by 4 desc nulls last limit p_limit;
  elsif p_role = 'sourcer' then
    return query
      select p.id, p.display_name, r.currency, (coalesce(sum(r.quoted_sourcer_fee_minor) filter (where r.status in ('SETTLED','CLOSED')), 0))::numeric, 'agreed fees on completed requests (minor units)'::text,
        jsonb_build_object('received', count(*), 'completed', count(*) filter (where r.status in ('SETTLED','CLOSED')),
          'successPct', round(100.0 * count(*) filter (where r.status in ('SETTLED','CLOSED')) / nullif(count(*), 0), 1),
          'disputes', count(*) filter (where r.status = 'DISPUTED'),
          'avgCompletionHours', round((avg(extract(epoch from (r.updated_at - r.created_at)) / 3600) filter (where r.status in ('SETTLED','CLOSED')))::numeric, 1),
          'settledPayoutMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'sourcer' and l.payee_id = p.id and s.currency = r.currency and s.created_at >= p_from and s.created_at < p_to))
      from sourcing_requests r join profiles p on p.id = r.sourcer_id where r.created_at >= p_from and r.created_at < p_to
      group by p.id, p.display_name, r.currency having count(*) > 0
      order by 4 desc, 6 desc limit p_limit;
  else
    return query
      select p.id, p.display_name, o.currency, (coalesce(sum(o.delivery_fee) filter (where o.delivered_at is not null), 0) * 100)::numeric, 'delivery fees on delivered orders (minor units)'::text,
        jsonb_build_object('assigned', count(*), 'delivered', count(*) filter (where o.delivered_at is not null),
          'successPct', round(100.0 * count(*) filter (where o.delivered_at is not null) / nullif(count(*), 0), 1),
          'avgDeliveryHours', round((avg(extract(epoch from (o.delivered_at - o.shipped_at)) / 3600) filter (where o.delivered_at is not null and o.shipped_at is not null))::numeric, 1),
          'atRisk', count(*) filter (where o.status = 'AT_RISK'), 'disputes', count(*) filter (where o.status in ('DISPUTED','RESOLVED')),
          'rating', (select ap.rating from agent_profiles ap where ap.user_id = p.id),
          'settledEarningsMinor', (select coalesce(sum(l.amount_minor), 0) from settlement_lines l join settlements s on s.id = l.settlement_id where l.role = 'delivery_agent' and l.payee_id = p.id and s.currency = o.currency and s.created_at >= p_from and s.created_at < p_to))
      from orders o join profiles p on p.id = o.agent_id where o.created_at >= p_from and o.created_at < p_to
      group by p.id, p.display_name, o.currency having count(*) > 0
      order by 4 desc, 6 desc limit p_limit;
  end if;
end $$;

-- Most active users (by the activity definition above), optionally for one role.
create or replace function admin_most_active(p_from timestamptz, p_to timestamptz, p_role text default null, p_limit int default 10)
returns table (user_id uuid, name text, role user_role, actions bigint, last_active timestamptz, is_new boolean) language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select p.id, p.display_name, p.role, count(*), max(a.at), p.created_at >= p_from
    from _admin_activity(p_from, p_to) a join profiles p on p.id = a.user_id
    where p_role is null or p.role::text = p_role
    group by p.id, p.display_name, p.role, p.created_at order by 4 desc, 1 limit greatest(1, least(coalesce(p_limit, 10), 50));
end $$;

-- Operational lists (paginated server-side). Orders: every order with its parties, money and age; filters are all optional.
create or replace function admin_list_orders(p_status text default null, p_search text default null, p_from timestamptz default null, p_to timestamptz default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, status text, item_summary text, currency text, total_minor bigint, buyer_id uuid, buyer_name text, seller_id uuid, seller_name text, transporter_id uuid, transporter_name text, created_at timestamptz, updated_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select o.id, o.status::text, o.item_summary, o.currency, round(o.total * 100)::bigint, o.buyer_id, b.display_name, o.seller_id, s.display_name, o.agent_id, t.display_name, o.created_at, o.updated_at, count(*) over ()
    from orders o join profiles b on b.id = o.buyer_id join profiles s on s.id = o.seller_id left join profiles t on t.id = o.agent_id
    where (p_status is null or o.status::text = p_status)
      and (p_from is null or o.created_at >= p_from) and (p_to is null or o.created_at < p_to)
      and (p_search is null or p_search = '' or o.id::text = p_search or o.item_summary ilike '%' || p_search || '%' or b.display_name ilike '%' || p_search || '%' or s.display_name ilike '%' || p_search || '%' or t.display_name ilike '%' || p_search || '%')
    order by o.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_list_sourcing(p_status text default null, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, status text, product_type text, category text, currency text, budget_minor bigint, client_id uuid, client_name text, sourcer_id uuid, sourcer_name text, created_at timestamptz, updated_at timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select r.id, r.status, r.product_type, r.category, r.currency, coalesce(r.max_budget_minor, r.budget_minor), r.client_id, c.display_name, r.sourcer_id, s.display_name, r.created_at, r.updated_at, count(*) over ()
    from sourcing_requests r join profiles c on c.id = r.client_id left join profiles s on s.id = r.sourcer_id
    where (p_status is null or r.status = p_status)
      and (p_search is null or p_search = '' or r.id::text = p_search or r.product_type ilike '%' || p_search || '%' or c.display_name ilike '%' || p_search || '%' or s.display_name ilike '%' || p_search || '%')
    order by r.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

create or replace function admin_list_withdrawals(p_status text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, user_id uuid, user_name text, amount_minor bigint, currency text, status text, provider_ref text, failure_reason text, requested_at timestamptz, processed_at timestamptz, completed_at timestamptz, stuck boolean, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select w.id, w.user_id, p.display_name, w.amount_minor, w.currency, w.status, w.provider_ref, w.failure_reason, w.requested_at, w.processed_at, w.completed_at,
           (w.status in ('requested','processing') and coalesce(w.processed_at, w.requested_at) < now() - interval '1 day'), count(*) over ()
    from withdrawal_requests w join profiles p on p.id = w.user_id
    where p_status is null or w.status = p_status
    order by (w.status in ('requested','processing')) desc, w.requested_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

-- Accounts: everyone, with role, verification and activity, for search and review.
create or replace function admin_list_users(p_role text default null, p_search text default null, p_limit int default 50, p_offset int default 0)
returns table (id uuid, name text, email text, role user_role, verification text, is_admin boolean, created_at timestamptz, orders_count bigint, last_active timestamptz, total_count bigint)
language plpgsql stable security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  return query
    select p.id, p.display_name, p.email, p.role,
           coalesce((select verification_status::text from seller_profiles where user_id = p.id), (select verification_status::text from agent_profiles where user_id = p.id), (select verification_status::text from sourcer_profiles where user_id = p.id), p.verification_status::text),
           p.is_platform_admin, p.created_at,
           (select count(*) from orders o where o.buyer_id = p.id or o.seller_id = p.id or o.agent_id = p.id),
           (select max(a.at) from _admin_activity(now() - interval '90 days', now() + interval '1 minute') a where a.user_id = p.id),
           count(*) over ()
    from profiles p
    where (p_role is null or p.role::text = p_role)
      and (p_search is null or p_search = '' or p.display_name ilike '%' || p_search || '%' or p.email ilike '%' || p_search || '%' or p.id::text = p_search)
    order by p.created_at desc limit greatest(1, least(coalesce(p_limit, 50), 200)) offset greatest(0, coalesce(p_offset, 0));
end $$;

revoke all on function admin_overview(timestamptz, timestamptz), admin_timeseries(timestamptz, timestamptz, text), admin_leaderboard(text, timestamptz, timestamptz, int),
  admin_most_active(timestamptz, timestamptz, text, int), admin_list_orders(text, text, timestamptz, timestamptz, int, int), admin_list_sourcing(text, text, int, int),
  admin_list_withdrawals(text, int, int), admin_list_users(text, text, int, int) from public, anon;
grant execute on function admin_overview(timestamptz, timestamptz), admin_timeseries(timestamptz, timestamptz, text), admin_leaderboard(text, timestamptz, timestamptz, int),
  admin_most_active(timestamptz, timestamptz, text, int), admin_list_orders(text, text, timestamptz, timestamptz, int, int), admin_list_sourcing(text, text, int, int),
  admin_list_withdrawals(text, int, int), admin_list_users(text, text, int, int) to authenticated;
