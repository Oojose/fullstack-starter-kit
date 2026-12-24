begin;
select plan(11);

-- Deterministic, transaction-scoped fixtures. The auth trigger creates profiles.
insert into auth.users (id, aud, role, email, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
values
  ('10000000-0000-4000-8000-000000000001','authenticated','authenticated','rls-a-0001@example.test',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{"username":"rls-a-0001","display_name":"RLS Buyer","role":"buyer"}'::jsonb,now(),now()),
  ('10000000-0000-4000-8000-000000000002','authenticated','authenticated','rls-b-0002@example.test',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{"username":"rls-b-0002","display_name":"RLS Seller","role":"seller"}'::jsonb,now(),now()),
  ('10000000-0000-4000-8000-000000000003','authenticated','authenticated','rls-c-0003@example.test',now(),'{"provider":"email","providers":["email"]}'::jsonb,'{"username":"rls-c-0003","display_name":"RLS Outsider","role":"buyer"}'::jsonb,now(),now());

insert into public.orders (id,buyer_id,seller_id,subtotal,total,item_summary)
values ('20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002',100,100,'RLS cross-user test order');

insert into public.payments (id,order_id,payer_id,payee_id,rail,amount,provider_name,payment_model)
values ('30000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','bank_transfer',100,'escrowpay','escrowpay_marketplace');

insert into public.call_sessions (id,order_id,started_by,kind,room_name,status,participants,expires_at)
values
  ('40000000-0000-4000-8000-000000000001','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001','audio','rls-a-room','ended',array['10000000-0000-4000-8000-000000000001'::uuid],now()+interval '1 hour'),
  ('40000000-0000-4000-8000-000000000002','20000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','audio','rls-b-room','ended',array['10000000-0000-4000-8000-000000000002'::uuid],now()+interval '1 hour');

set local role authenticated;
set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000001","role":"authenticated","aal":"aal1"}';
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000001';
select is((select count(*)::integer from public.orders),1,'buyer can read their own order');
select is((select count(*)::integer from public.payments),1,'payer can read their own payment');
select is((select count(*)::integer from public.call_sessions),1,'buyer can read only their own call session');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000002","role":"authenticated","aal":"aal1"}';
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000002';
select is((select count(*)::integer from public.orders),1,'seller can read their own order');
select is((select count(*)::integer from public.payments),1,'payee can read their own payment');
select is((select count(*)::integer from public.call_sessions),1,'seller can read only their own call session');

set local request.jwt.claims = '{"sub":"10000000-0000-4000-8000-000000000003","role":"authenticated","aal":"aal1"}';
set local request.jwt.claim.sub = '10000000-0000-4000-8000-000000000003';
select is((select count(*)::integer from public.orders),0,'unrelated user cannot read another order');
select is((select count(*)::integer from public.payments),0,'unrelated user cannot read another payment');
select is((select count(*)::integer from public.call_sessions),0,'unrelated user cannot read another call session');
select is((select count(*)::integer from public.profiles),1,'unrelated user sees only their own profile');
select is((with changed as (update public.orders set item_summary='cross-user write' where id='20000000-0000-4000-8000-000000000001' returning id) select count(*)::integer from changed),0,'unrelated user cannot update another order');

select * from finish();
rollback;
