-- 0049: country-aware configuration, currencies, exchange-rate snapshots and per-country payment methods.
-- Nothing here assumes Nigeria. A country is data: turning one on is a configuration change plus provider setup, not a code change.

create table if not exists currencies (
  code text primary key check (code ~ '^[A-Z]{3}$'),
  name text not null,
  minor_units int not null default 2 check (minor_units between 0 and 4),
  symbol text,
  enabled boolean not null default false
);
create table if not exists countries (
  iso2 text primary key check (iso2 ~ '^[A-Z]{2}$'),
  name text not null,
  default_currency text not null references currencies(code),
  phone_code text not null,
  phone_pattern text not null,                      -- regex for the NATIONAL number, digits only, no trunk prefix
  postal_pattern text,
  address_fields jsonb not null,                    -- ordered [{key,label,required}]
  default_timezone text not null,
  timezones text[] not null,
  locale text not null,
  languages text[] not null,
  features jsonb not null default '{}',             -- e.g. {"sourcing":true,"transport":true,"deposits":true}
  data_retention jsonb not null default '{}',       -- e.g. {"verification_days":1825,"tracking_days":30}
  enabled boolean not null default false,
  updated_at timestamptz not null default now()
);
create table if not exists country_payment_methods (
  country text not null references countries(iso2),
  method text not null check (method in ('bank_transfer','virtual_account','card','mobile_money','crypto')),
  provider text not null,
  currency text not null references currencies(code),
  enabled boolean not null default false,
  min_minor bigint check (min_minor is null or min_minor >= 0),
  max_minor bigint check (max_minor is null or max_minor > 0),
  note text,
  primary key (country, method, provider)
);
create table if not exists fx_rates (
  id uuid primary key default gen_random_uuid(),
  base text not null references currencies(code),
  quote text not null references currencies(code),
  rate numeric(24,10) not null check (rate > 0),
  source text not null check (char_length(trim(source)) >= 2),
  as_of timestamptz not null,
  recorded_by uuid references profiles(id),
  created_at timestamptz not null default now(),
  check (base <> quote),
  unique (base, quote, as_of)
);
create index if not exists fx_rates_pair_idx on fx_rates(base, quote, as_of desc);
-- A snapshot is what a person was shown and agreed to: the rate, where it came from, and the fee. It is never edited.
create table if not exists fx_snapshots (
  id uuid primary key default gen_random_uuid(),
  base text not null references currencies(code),
  quote text not null references currencies(code),
  rate numeric(24,10) not null check (rate > 0),
  source text not null,
  as_of timestamptz not null,
  fee_bps int not null default 0 check (fee_bps between 0 and 2000),
  base_amount_minor bigint not null check (base_amount_minor > 0),
  quote_amount_minor bigint not null check (quote_amount_minor >= 0),
  fee_minor bigint not null default 0 check (fee_minor >= 0),          -- in quote currency minor units
  purpose text not null default 'display',
  created_by uuid references profiles(id),
  created_at timestamptz not null default now()
);
create trigger fx_snapshots_append_only before update or delete on fx_snapshots for each row execute function block_ledger_mutation();
create trigger fx_rates_append_only before update or delete on fx_rates for each row execute function block_ledger_mutation();

alter table currencies enable row level security; alter table countries enable row level security; alter table country_payment_methods enable row level security;
alter table fx_rates enable row level security; alter table fx_snapshots enable row level security;
create policy currencies_read on currencies for select using (true);
create policy countries_read on countries for select using (true);
create policy country_methods_read on country_payment_methods for select using (enabled or caller_is_platform_admin());
create policy fx_rates_read on fx_rates for select using (auth.uid() is not null);
create policy fx_snapshots_own on fx_snapshots for select using (created_by = auth.uid() or caller_is_platform_admin());

insert into currencies (code, name, minor_units, symbol, enabled) values
  ('NGN','Nigerian naira',2,'₦',true),('GHS','Ghanaian cedi',2,'GH₵',false),('KES','Kenyan shilling',2,'KSh',false),('ZAR','South African rand',2,'R',false),
  ('GBP','Pound sterling',2,'£',false),('EUR','Euro',2,'€',false),('USD','US dollar',2,'$',false)
on conflict do nothing;

insert into countries (iso2, name, default_currency, phone_code, phone_pattern, postal_pattern, address_fields, default_timezone, timezones, locale, languages, features, data_retention, enabled) values
 ('NG','Nigeria','NGN','234','^[789][01][0-9]{8}$',null,'[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"City / town","required":true},{"key":"lga","label":"Local government area","required":false},{"key":"state","label":"State","required":true}]','Africa/Lagos','{Africa/Lagos}','en-NG','{en}','{"sourcing":true,"transport":true,"deposits":true}','{"verification_days":1825,"tracking_days":30}',true),
 ('GH','Ghana','GHS','233','^[235][0-9]{8}$',null,'[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"City / town","required":true},{"key":"region","label":"Region","required":true}]','Africa/Accra','{Africa/Accra}','en-GH','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('KE','Kenya','KES','254','^[17][0-9]{8}$','^[0-9]{5}$','[{"key":"line1","label":"Street address","required":true},{"key":"city","label":"Town","required":true},{"key":"county","label":"County","required":true},{"key":"postal","label":"Postal code","required":false}]','Africa/Nairobi','{Africa/Nairobi}','en-KE','{en,sw}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('ZA','South Africa','ZAR','27','^[1-8][0-9]{8}$','^[0-9]{4}$','[{"key":"line1","label":"Street address","required":true},{"key":"suburb","label":"Suburb","required":false},{"key":"city","label":"City","required":true},{"key":"province","label":"Province","required":true},{"key":"postal","label":"Postal code","required":true}]','Africa/Johannesburg','{Africa/Johannesburg}','en-ZA','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('GB','United Kingdom','GBP','44','^[1-9][0-9]{9}$','^[A-Za-z]{1,2}[0-9][A-Za-z0-9]? ?[0-9][A-Za-z]{2}$','[{"key":"line1","label":"Address line 1","required":true},{"key":"line2","label":"Address line 2","required":false},{"key":"city","label":"Town / city","required":true},{"key":"postal","label":"Postcode","required":true}]','Europe/London','{Europe/London}','en-GB','{en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":2190,"tracking_days":30}',false),
 ('DE','Germany','EUR','49','^[1-9][0-9]{6,12}$','^[0-9]{5}$','[{"key":"line1","label":"Street and number","required":true},{"key":"postal","label":"Postleitzahl","required":true},{"key":"city","label":"City","required":true}]','Europe/Berlin','{Europe/Berlin}','de-DE','{de,en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('FR','France','EUR','33','^[1-9][0-9]{8}$','^[0-9]{5}$','[{"key":"line1","label":"Number and street","required":true},{"key":"postal","label":"Code postal","required":true},{"key":"city","label":"City","required":true}]','Europe/Paris','{Europe/Paris}','fr-FR','{fr,en}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false),
 ('US','United States','USD','1','^[2-9][0-9]{9}$','^[0-9]{5}(-[0-9]{4})?$','[{"key":"line1","label":"Street address","required":true},{"key":"line2","label":"Apt / suite","required":false},{"key":"city","label":"City","required":true},{"key":"state","label":"State","required":true},{"key":"postal","label":"ZIP code","required":true}]','America/New_York','{America/New_York,America/Chicago,America/Denver,America/Los_Angeles}','en-US','{en,es}','{"sourcing":false,"transport":false,"deposits":false}','{"verification_days":1825,"tracking_days":30}',false)
on conflict do nothing;

-- Methods are listed but all OFF: a method is switched on only after its provider is configured and tested.
insert into country_payment_methods (country, method, provider, currency, enabled, note) values
  ('NG','virtual_account','paystack','NGN',false,'Paystack dedicated virtual accounts (registered businesses in Nigeria and Ghana). Needs go-live and provider credentials.'),
  ('NG','bank_transfer','paystack','NGN',false,'Provider-hosted checkout with bank transfer.'),
  ('NG','card','paystack','NGN',false,'Provider-hosted card checkout only. TES never sees card numbers.'),
  ('NG','crypto','none','NGN',false,'No crypto provider is integrated.'),
  ('GH','virtual_account','paystack','GHS',false,'Paystack DVA is offered in Ghana; not configured.')
on conflict do nothing;

create or replace function country_payment_methods_available(p_country text) returns table (method text, provider text, currency text, min_minor bigint, max_minor bigint)
language sql stable security definer set search_path = public as $$
  select m.method, m.provider, m.currency, m.min_minor, m.max_minor from country_payment_methods m join countries c on c.iso2 = m.country where m.country = p_country and m.enabled and c.enabled
$$;
grant execute on function country_payment_methods_available(text) to authenticated, anon;

create or replace function admin_set_country(p_iso2 text, p_enabled boolean, p_features jsonb, p_note text) returns void language plpgsql security definer set search_path = public as $$
declare v_before jsonb;
begin
  perform assert_platform_admin();
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  select to_jsonb(c) into v_before from countries c where iso2 = p_iso2;
  if v_before is null then raise exception 'Unknown country.'; end if;
  update countries set enabled = p_enabled, features = coalesce(p_features, features), updated_at = now() where iso2 = p_iso2;
  insert into audit_log (actor_user_id, action, entity_type, before_state, after_state, metadata) values (auth.uid(), 'COUNTRY_SET', 'country', v_before, jsonb_build_object('enabled', p_enabled, 'features', p_features), jsonb_build_object('iso2', p_iso2, 'note', p_note));
end $$;
grant execute on function admin_set_country(text, boolean, jsonb, text) to authenticated;

create or replace function admin_set_payment_method(p_country text, p_method text, p_provider text, p_enabled boolean, p_note text) returns void language plpgsql security definer set search_path = public as $$
begin
  perform assert_platform_admin();
  if char_length(trim(coalesce(p_note, ''))) < 5 then raise exception 'A note is required.'; end if;
  update country_payment_methods set enabled = p_enabled, note = coalesce(p_note, note) where country = p_country and method = p_method and provider = p_provider;
  if not found then raise exception 'That method is not configured for this country.'; end if;
  insert into audit_log (actor_user_id, action, entity_type, after_state, metadata) values (auth.uid(), 'PAYMENT_METHOD_SET', 'country_payment_method', jsonb_build_object('enabled', p_enabled), jsonb_build_object('country', p_country, 'method', p_method, 'provider', p_provider, 'note', p_note));
end $$;
grant execute on function admin_set_payment_method(text, text, text, boolean, text) to authenticated;

create or replace function admin_record_fx_rate(p_base text, p_quote text, p_rate numeric, p_source text, p_as_of timestamptz) returns uuid language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  perform assert_platform_admin();
  insert into fx_rates (base, quote, rate, source, as_of, recorded_by) values (p_base, p_quote, p_rate, p_source, coalesce(p_as_of, now()), auth.uid()) returning id into v_id;
  return v_id;
end $$;
grant execute on function admin_record_fx_rate(text, text, numeric, text, timestamptz) to authenticated;

-- Convert using the latest recorded rate and keep the evidence. All arithmetic is exact decimal; amounts are minor units.
-- Rates are never invented: with no recorded rate the call fails instead of guessing.
create or replace function fx_quote(p_base text, p_quote text, p_base_minor bigint, p_fee_bps int default 0, p_purpose text default 'display') returns fx_snapshots
language plpgsql security definer set search_path = public as $$
declare v_rate fx_rates; v_mu_b int; v_mu_q int; v_gross numeric; v_fee numeric; v_s fx_snapshots;
begin
  if auth.uid() is null then raise exception 'Sign in first.' using errcode = 'insufficient_privilege'; end if;
  if p_base = p_quote then raise exception 'Both currencies are the same; no conversion is needed.'; end if;
  if p_base_minor <= 0 then raise exception 'Amount must be positive.'; end if;
  select * into v_rate from fx_rates where base = p_base and quote = p_quote order by as_of desc limit 1;
  if not found then raise exception 'There is no exchange rate on record for % to %.', p_base, p_quote using errcode = 'no_data_found'; end if;
  select minor_units into v_mu_b from currencies where code = p_base; select minor_units into v_mu_q from currencies where code = p_quote;
  v_gross := (p_base_minor::numeric / power(10::numeric, v_mu_b)) * v_rate.rate * power(10::numeric, v_mu_q);
  v_fee := round(v_gross * p_fee_bps / 10000);
  insert into fx_snapshots (base, quote, rate, source, as_of, fee_bps, base_amount_minor, quote_amount_minor, fee_minor, purpose, created_by)
  values (p_base, p_quote, v_rate.rate, v_rate.source, v_rate.as_of, p_fee_bps, p_base_minor, greatest(round(v_gross) - v_fee, 0), v_fee, p_purpose, auth.uid()) returning * into v_s;
  return v_s;
end $$;
grant execute on function fx_quote(text, text, bigint, int, text) to authenticated;

-- Phone validation that follows the country configuration.
create or replace function phone_is_valid(p_country text, p_national text) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select regexp_replace(p_national, '[^0-9]', '', 'g') ~ phone_pattern from countries where iso2 = p_country), false)
$$;
grant execute on function phone_is_valid(text, text) to authenticated, anon;
