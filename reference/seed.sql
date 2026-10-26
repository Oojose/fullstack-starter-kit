-- Development/demo seed data. Clearly synthetic — do not confuse with real provider IDs.
-- Assumes auth.users rows already exist for these UUIDs (create via Supabase Auth first,
-- e.g. through the signup flow or `supabase auth admin` — this file only seeds app tables).

-- ---- Buyers (2) ----
insert into profiles (id, role, display_name, email, country, verification_status) values
  ('11111111-1111-1111-1111-111111111101', 'buyer', 'Chidinma Foods Ltd', 'buyer1@example.dev', 'Nigeria', 'verified'),
  ('11111111-1111-1111-1111-111111111102', 'buyer', 'Delta Mart', 'buyer2@example.dev', 'Nigeria', 'verified');
insert into buyer_profiles (user_id, buyer_name, country, default_currency) values
  ('11111111-1111-1111-1111-111111111101', 'Chidinma Foods Ltd', 'Nigeria', 'NGN'),
  ('11111111-1111-1111-1111-111111111102', 'Delta Mart', 'Nigeria', 'NGN');

-- ---- Sellers (3) ----
insert into profiles (id, role, display_name, email, country, verification_status) values
  ('22222222-2222-2222-2222-222222222201', 'seller', 'Lagos Fresh Farms', 'seller1@example.dev', 'Nigeria', 'verified'),
  ('22222222-2222-2222-2222-222222222202', 'seller', 'Abuja AgroPack', 'seller2@example.dev', 'Nigeria', 'verified'),
  ('22222222-2222-2222-2222-222222222203', 'seller', 'Port Harcourt Cold Chain', 'seller3@example.dev', 'Nigeria', 'pending');
insert into seller_profiles (user_id, business_name, categories, country, lead_time_days, verification_status, on_time_rate, trust_score) values
  ('22222222-2222-2222-2222-222222222201', 'Lagos Fresh Farms', '{Produce,Perishables}', 'Nigeria', 3, 'verified', 0.97, 92),
  ('22222222-2222-2222-2222-222222222202', 'Abuja AgroPack', '{Packaging}', 'Nigeria', 5, 'verified', 0.91, 85),
  ('22222222-2222-2222-2222-222222222203', 'Port Harcourt Cold Chain', '{"Frozen Goods",Logistics}', 'Nigeria', 7, 'pending', 0.88, 78);

-- ---- Agents (1) ----
insert into profiles (id, role, display_name, email, country, verification_status) values
  ('33333333-3333-3333-3333-333333333301', 'agent', 'Ifeoma Okafor', 'agent1@example.dev', 'Nigeria', 'verified');
insert into agent_profiles (user_id, display_name, commission_default_pct, verification_status) values
  ('33333333-3333-3333-3333-333333333301', 'Ifeoma Okafor', 2.5, 'verified');

-- ---- Orders across the state machine ----
insert into orders (id, buyer_id, seller_id, agent_id, status, currency, subtotal, fees, total, delivery_deadline, item_summary, accepted_at, shipped_at, delivered_at, settled_at) values
  ('44444444-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','22222222-2222-2222-2222-222222222202', null, 'SUBMITTED', 'NGN', 95000, 0, 95000, current_date + 7, 'Packaging film — 40 rolls', null, null, null, null),
  ('44444444-0000-0000-0000-000000000002','11111111-1111-1111-1111-111111111101','22222222-2222-2222-2222-222222222201','33333333-3333-3333-3333-333333333301', 'IN_FULFILLMENT', 'NGN', 180000, 0, 180000, current_date + 4, 'Tomatoes — 120 crates', now() - interval '2 days', null, null, null),
  ('44444444-0000-0000-0000-000000000003','11111111-1111-1111-1111-111111111102','22222222-2222-2222-2222-222222222203','33333333-3333-3333-3333-333333333301', 'SHIPPED', 'NGN', 160000, 0, 160000, current_date + 1, 'Frozen fish — 200 kg', now() - interval '4 days', now() - interval '1 day', null, null),
  ('44444444-0000-0000-0000-000000000004','11111111-1111-1111-1111-111111111102','22222222-2222-2222-2222-222222222201', null, 'DELIVERED_PENDING_REVIEW', 'NGN', 220000, 0, 220000, current_date - 1, 'Peppers — 150 crates', now() - interval '6 days', now() - interval '3 days', now() - interval '4 hours', null),
  ('44444444-0000-0000-0000-000000000005','11111111-1111-1111-1111-111111111101','22222222-2222-2222-2222-222222222202', null, 'DISPUTED', 'NGN', 60000, 0, 60000, current_date - 3, 'Packaging film — 25 rolls (short delivery)', now() - interval '10 days', now() - interval '7 days', now() - interval '5 days', null),
  ('44444444-0000-0000-0000-000000000006','11111111-1111-1111-1111-111111111102','22222222-2222-2222-2222-222222222201','33333333-3333-3333-3333-333333333301', 'SETTLED', 'NGN', 160000, 0, 160000, current_date - 10, 'Frozen fish — 200 kg (reorder)', now() - interval '14 days', now() - interval '12 days', now() - interval '9 days', now() - interval '8 days');

insert into payments (order_id, payer_id, payee_id, rail, amount, currency, status, settled_at) values
  ('44444444-0000-0000-0000-000000000006','11111111-1111-1111-1111-111111111102','22222222-2222-2222-2222-222222222201','bank_transfer', 160000, 'NGN', 'settled', now() - interval '8 days');

-- ---- Deals (2) ----
insert into deals (id, agent_id, buyer_id, seller_id, order_id, status, estimated_value, currency, commission_pct, commission_amount) values
  ('55555555-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','11111111-1111-1111-1111-111111111101','22222222-2222-2222-2222-222222222201','44444444-0000-0000-0000-000000000002','in_progress', 180000, 'NGN', 2.5, null),
  ('55555555-0000-0000-0000-000000000002','33333333-3333-3333-3333-333333333301','11111111-1111-1111-1111-111111111102','22222222-2222-2222-2222-222222222201','44444444-0000-0000-0000-000000000006','completed', 160000, 'NGN', 3.0, 4800);

-- ---- Conversation with mixed-channel messages (Buyer/TES, Seller/WhatsApp, Agent/Telegram, System) ----
insert into conversations (id, buyer_id, seller_id, agent_id, order_id, subject) values
  ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','22222222-2222-2222-2222-222222222201','33333333-3333-3333-3333-333333333301','44444444-0000-0000-0000-000000000002','Tomatoes — 120 crates');
insert into conversation_participants (conversation_id, user_id, participant_role) values
  ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','buyer'),
  ('66666666-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222201','seller'),
  ('66666666-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','agent');
insert into messages (conversation_id, sender_user_id, direction, channel, body, created_at) values
  ('66666666-0000-0000-0000-000000000001','11111111-1111-1111-1111-111111111101','outbound','in_app','Can you deliver 120 crates by Friday?', now() - interval '2 days' + interval '9 hours 40 minutes'),
  ('66666666-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222201','inbound','whatsapp','Yes, Friday morning.', now() - interval '2 days' + interval '9 hours 42 minutes'),
  ('66666666-0000-0000-0000-000000000001', null, 'system','system','WhatsApp message recorded in TES.', now() - interval '2 days' + interval '9 hours 42 minutes'),
  ('66666666-0000-0000-0000-000000000001','22222222-2222-2222-2222-222222222201','outbound','in_app','Order accepted.', now() - interval '2 days' + interval '10 hours 5 minutes'),
  ('66666666-0000-0000-0000-000000000001', null, 'system','system','Order status changed from SUBMITTED to IN_FULFILLMENT.', now() - interval '2 days' + interval '10 hours 6 minutes'),
  ('66666666-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','inbound','telegram','I have confirmed delivery arrangements.', now() - interval '2 days' + interval '10 hours 12 minutes');

-- ---- Phase 5: seller pickup locations, agent delivery capability ----
update seller_profiles set pickup_city = 'Lagos', pickup_latitude = 6.5244, pickup_longitude = 3.3792 where user_id = '22222222-2222-2222-2222-222222222201';
update seller_profiles set pickup_city = 'Abuja', pickup_latitude = 9.0765, pickup_longitude = 7.3986 where user_id = '22222222-2222-2222-2222-222222222202';
update seller_profiles set pickup_city = 'Port Harcourt', pickup_latitude = 4.8156, pickup_longitude = 7.0498 where user_id = '22222222-2222-2222-2222-222222222203';

update agent_profiles set vehicle_type = 'bike', service_city = 'Lagos', service_radius_km = 25, is_available = true where user_id = '33333333-3333-3333-3333-333333333301';

-- ---- A deal still awaiting the buyer's acceptance (exercises PendingDealsCard) ----
insert into deals (id, agent_id, buyer_id, seller_id, status, item_summary, estimated_value, currency, commission_pct, initiated_by, initiator_role, seller_accepted_at) values
  ('55555555-0000-0000-0000-000000000003', null, '11111111-1111-1111-1111-111111111102', '22222222-2222-2222-2222-222222222202', 'prospecting', 'Packaging film — 60 rolls, monthly', 220000, 'NGN', 0, '22222222-2222-2222-2222-222222222202', 'seller', now() - interval '3 hours');

-- ---- Agent activity trail (seller/buyer-visible movement checkpoints) ----
insert into agent_checkins (order_id, deal_id, agent_id, status, note, created_at) values
  ('44444444-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','assigned', null, now() - interval '2 days'),
  ('44444444-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','heading_to_seller', null, now() - interval '2 days' + interval '15 minutes'),
  ('44444444-0000-0000-0000-000000000002','55555555-0000-0000-0000-000000000001','33333333-3333-3333-3333-333333333301','at_seller', 'Confirming crate count', now() - interval '1 day 22 hours');

-- ---- Call log (manual — see migration 0010 for why this isn't automatic) ----
insert into calls (conversation_id, order_id, initiated_by, counterparty_id, channel, outcome, duration_seconds, logged_by, note) values
  ('66666666-0000-0000-0000-000000000001','44444444-0000-0000-0000-000000000002','33333333-3333-3333-3333-333333333301','22222222-2222-2222-2222-222222222201','telegram','completed', 272, '33333333-3333-3333-3333-333333333301','Confirmed delivery arrangements for Friday.');

-- ---- Notifications (multiple event types) ----
insert into notifications (user_id, event_type, title, body, related_order_id) values
  ('22222222-2222-2222-2222-222222222201', 'new_order', 'New order request', 'Tomatoes — 120 crates from Chidinma Foods Ltd', '44444444-0000-0000-0000-000000000002'),
  ('11111111-1111-1111-1111-111111111101', 'order_status_change', 'Order shipped', 'Your Tomatoes order is on its way', '44444444-0000-0000-0000-000000000002'),
  ('11111111-1111-1111-1111-111111111102', 'delivery_exception', 'Delivery review needed', 'Peppers order is awaiting your confirmation', '44444444-0000-0000-0000-000000000004'),
  ('33333333-3333-3333-3333-333333333301', 'deal_update', 'Deal commission recorded', 'Frozen fish reorder settled — ₦4,800 commission', null);
