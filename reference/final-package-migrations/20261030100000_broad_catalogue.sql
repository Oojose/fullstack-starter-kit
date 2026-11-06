-- Broad catalogue (item 3): free-text products stay free; categories are only a guide. Idempotent. Apply after 20261030090000.
-- 1. Seed the catalogue into category_schemas so every existing check that validates a category id (save_sourcer_profile, create-sourcing-request,
--    the profile form) accepts it. Rows that already exist (electronics, food, meat, general) keep their richer form fields.
insert into category_schemas (id, label, allow_custom_attributes) values
  ('electronics', 'Phones & electronics', true),
  ('computers', 'Computers & office technology', true),
  ('fashion', 'Clothing & fashion', true),
  ('footwear-bags', 'Footwear & bags', true),
  ('beauty', 'Beauty & personal care', true),
  ('health-supplies', 'Health & wellness supplies (non-prescription)', true),
  ('home-furniture', 'Home & furniture', true),
  ('appliances', 'Kitchen & home appliances', true),
  ('building', 'Building & hardware', true),
  ('electrical-energy', 'Electrical, solar & power', true),
  ('industrial', 'Industrial & machinery', true),
  ('auto-parts', 'Vehicles & spare parts', true),
  ('agri-inputs', 'Farm inputs & equipment', true),
  ('baby-kids', 'Baby & children', true),
  ('stationery-books', 'Books, stationery & school supplies', true),
  ('sports-leisure', 'Sports, music & leisure', true),
  ('jewellery', 'Jewellery & watches', true),
  ('art-crafts', 'Art, crafts & collectibles', true),
  ('textiles', 'Fabrics & textiles', true),
  ('packaging-print', 'Packaging & printing materials', true),
  ('pets', 'Pets & pet supplies', true),
  ('rare-imported', 'Scarce or imported items', true),
  ('food', 'Food & groceries', true),
  ('produce', 'Fresh produce (fruit, vegetables, tubers)', true),
  ('meat', 'Meat, fish & poultry', true),
  ('market-wholesale', 'Wholesale & bulk stock', true),
  ('market-stall', 'Market-stall goods (mixed)', true),
  ('thrift', 'Second-hand & thrift', true),
  ('svc-repairs', 'Repairs & maintenance', true),
  ('svc-installation', 'Installation & fitting', true),
  ('svc-cleaning', 'Cleaning & facility services', true),
  ('svc-events', 'Events, catering & hospitality', true),
  ('svc-design-print', 'Design, printing & media', true),
  ('svc-professional', 'Professional & business services', true),
  ('svc-tech', 'Software & IT services', true),
  ('svc-moving', 'Moving, hauling & errands', true),
  ('svc-personal', 'Beauty, tailoring & personal services', true),
  ('svc-education', 'Training & tutoring', true),
  ('svc-construction', 'Construction & renovation work', true),
  ('general', 'General goods', true),
  ('other', 'Something else — I''ll describe it', true)
on conflict (id) do nothing;
-- Keep the friendlier labels for the three that existed before without touching their fields.
update category_schemas set label = 'Phones & electronics' where id = 'electronics' and label = 'Electronics';
update category_schemas set label = 'Food & groceries' where id = 'food' and label = 'Food';
update category_schemas set label = 'Meat, fish & poultry' where id = 'meat' and label = 'Meat';

-- 2. Orders remember the category (free-text item_summary is unchanged and remains the source of truth for what was ordered).
alter table orders add column if not exists category text;
alter table orders drop constraint if exists orders_category_len;
alter table orders add constraint orders_category_len check (category is null or length(category) <= 60);
alter table orders drop constraint if exists orders_item_summary_len;
alter table orders add constraint orders_item_summary_len check (length(item_summary) between 1 and 300) not valid;   -- not valid: existing rows are not re-checked

-- 3. Free-text "what I offer" for sellers and sourcers (matching uses it next to the category list). At most 30 entries of 60 characters.
alter table sourcer_profiles add column if not exists offerings text[] not null default '{}';
alter table seller_profiles  add column if not exists offerings text[] not null default '{}';
alter table sourcer_profiles drop constraint if exists sourcer_offerings_limits;
alter table sourcer_profiles add constraint sourcer_offerings_limits check (cardinality(offerings) <= 30);
alter table seller_profiles drop constraint if exists seller_offerings_limits;
alter table seller_profiles add constraint seller_offerings_limits check (cardinality(offerings) <= 30);
grant select (offerings) on public.seller_profiles to authenticated;   -- seller_profiles uses column-level grants since 20261030090000

create or replace function public._clean_offerings(p jsonb) returns text[] language sql immutable as $$
  select coalesce(array(
    select distinct left(regexp_replace(trim(o), '\s+', ' ', 'g'), 60)
    from jsonb_array_elements_text(coalesce(p, '[]'::jsonb)) o
    where length(trim(o)) >= 2
    limit 30), '{}'::text[]);
$$;

-- 4. Sourcer profile now saves offerings too (everything else is exactly as in 0028).
create or replace function save_sourcer_profile(p jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid(); v_exists boolean; v_area jsonb;
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if not exists (select 1 from profiles where id = v_uid and role = 'sourcer') then raise exception 'Only Sourcers have a Sourcer profile.'; end if;
  if length(trim(coalesce(p->>'displayName',''))) < 2 then raise exception 'Enter the name clients will see.'; end if;
  if jsonb_array_length(coalesce(p->'categories','[]')) = 0 then raise exception 'Choose at least one category you can buy.'; end if;
  if jsonb_array_length(coalesce(p->'languages','[]')) = 0 then raise exception 'Choose at least one language you can work in.'; end if;
  if jsonb_array_length(coalesce(p->'areas','[]')) = 0 then raise exception 'Add at least one market or area you buy in.'; end if;
  if exists (select 1 from jsonb_array_elements_text(p->'categories') c where c not in (select id from category_schemas where is_active)) then raise exception 'One of the chosen categories doesn''t exist.'; end if;
  select exists (select 1 from sourcer_profiles where user_id = v_uid) into v_exists;
  insert into sourcer_profiles(user_id, display_name, categories, offerings, languages, handling, is_available)
    values (v_uid, trim(p->>'displayName'), array(select jsonb_array_elements_text(p->'categories')), _clean_offerings(p->'offerings'), array(select jsonb_array_elements_text(p->'languages')),
            array(select jsonb_array_elements_text(coalesce(p->'handling','[]'))), coalesce((p->>'isAvailable')::boolean, true))
  on conflict (user_id) do update set display_name = excluded.display_name, categories = excluded.categories, offerings = excluded.offerings, languages = excluded.languages,
            handling = excluded.handling, is_available = excluded.is_available, updated_at = now();
  delete from sourcer_service_areas where sourcer_id = v_uid;
  for v_area in select * from jsonb_array_elements(p->'areas') loop
    insert into sourcer_service_areas(sourcer_id, country, state, lga, city, market_id, service_radius_km)
      values (v_uid, coalesce(v_area->>'country','NG'), v_area->>'state', nullif(v_area->>'lga',''), nullif(v_area->>'city',''), nullif(v_area->>'marketId',''), nullif(v_area->>'radiusKm','')::numeric)
      on conflict do nothing;
  end loop;
  insert into audit_log(actor_user_id, action, entity_type, entity_id, after_state)
    values (v_uid, case when v_exists then 'SOURCER_PROFILE_UPDATED' else 'SOURCER_REGISTERED' end, 'sourcer', v_uid, jsonb_build_object('summary', trim(p->>'displayName') || case when v_exists then ' updated their profile' else ' registered as a Sourcer' end));
end $$;
revoke all on function save_sourcer_profile(jsonb) from public, anon;
grant execute on function save_sourcer_profile(jsonb) to authenticated, service_role;

-- 5. Sellers choose what they sell (categories + free text) themselves.
create or replace function public.save_seller_catalog(p_categories text[], p_offerings jsonb) returns void language plpgsql security definer set search_path = public as $$
declare v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Not authenticated.'; end if;
  if not exists (select 1 from seller_profiles where user_id = v_uid) then raise exception 'Only sellers can set what they sell.'; end if;
  if coalesce(cardinality(p_categories), 0) = 0 then raise exception 'Choose at least one category.'; end if;
  if cardinality(p_categories) > 40 then raise exception 'Choose at most 40 categories.'; end if;
  if exists (select 1 from unnest(p_categories) c where c not in (select id from category_schemas where is_active)) then raise exception 'One of the chosen categories doesn''t exist.'; end if;
  update seller_profiles set categories = (select array_agg(distinct c) from unnest(p_categories) c), offerings = _clean_offerings(p_offerings), updated_at = now() where user_id = v_uid;
end $$;
revoke all on function public.save_seller_catalog(text[], jsonb) from public, anon;
grant execute on function public.save_seller_catalog(text[], jsonb) to authenticated, service_role;
revoke all on function public._clean_offerings(jsonb) from public, anon;
grant execute on function public._clean_offerings(jsonb) to authenticated, service_role;

-- Checks (signed in): select count(*) from category_schemas;   -- expect 41 or more
--   select save_seller_catalog(array['food','svc-repairs'], '["jollof rice trays","generator repair"]');   -- as a seller
-- Rollback: delete from category_schemas where id not in ('electronics','food','meat','general'); alter table orders drop column category;
