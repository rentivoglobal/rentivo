BEGIN;
CREATE FUNCTION pg_temp.act_as(p TEXT) RETURNS VOID LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', CASE WHEN p = '' THEN '' ELSE '00000000-0000-0000-0000-00000000000' || p END, TRUE) $$;
CREATE FUNCTION pg_temp.refused(p_sql TEXT, p_like TEXT) RETURNS VOID LANGUAGE plpgsql AS $$
BEGIN
  BEGIN EXECUTE p_sql; EXCEPTION WHEN OTHERS THEN
    IF SQLERRM ILIKE '%' || p_like || '%' THEN RETURN; END IF;
    RAISE EXCEPTION 'Wrong refusal for [%]: %', p_sql, SQLERRM;
  END;
  RAISE EXCEPTION 'Was allowed but should be refused: %', p_sql;
END $$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO anon, authenticated;
INSERT INTO auth.users (id, email, raw_user_meta_data) VALUES
 ('00000000-0000-0000-0000-00000000000a', 'team@x.test', '{"full_name":"Team"}'),
 ('00000000-0000-0000-0000-00000000000b', 'land@x.test', '{"full_name":"Land Lord","role":"landlord","phone":"08030000000"}'),
 ('00000000-0000-0000-0000-00000000000c', 'rent@x.test', '{"full_name":"Rent Er"}'),
 ('00000000-0000-0000-0000-00000000000d', 'rent2@x.test', '{"full_name":"Second Renter"}');
UPDATE public.users SET role = 'admin' WHERE email = 'team@x.test';
INSERT INTO public.lister_applications (user_id, status) VALUES ('00000000-0000-0000-0000-00000000000b', 'approved');
-- Five approved listings; L1 is oldest.
INSERT INTO public.listings (id, owner_user_id, title, description, category, property_type, status, is_approved, price_amount, city_id, area_id, address_summary, created_at)
 SELECT ('10000000-0000-0000-0000-00000000000' || n)::uuid, '00000000-0000-0000-0000-00000000000b', 'L' || n, 'd', 'residential', 'duplex',
  (CASE WHEN n <= 3 THEN 'active' ELSE 'unavailable' END)::listing_status, TRUE, 100, a.city_id, a.id, 'x', NOW() - make_interval(days => 10 - n)
 FROM generate_series(1, 5) n, (SELECT id, city_id FROM public.areas LIMIT 1) a;

SET LOCAL ROLE authenticated;
-- Free plan: three live, a fourth is refused with a clear reason.
SELECT pg_temp.act_as('b');
SELECT pg_temp.refused($$UPDATE listings SET status='active' WHERE title='L4'$$, 'allows 3 live');
SELECT pg_temp.refused($$SELECT use_featured_spot('10000000-0000-0000-0000-000000000001')$$, 'used your featured');
SELECT pg_temp.refused($$SELECT record_boost('10000000-0000-0000-0000-000000000001',auth.uid(),'r',200000)$$, 'permission denied');
SELECT pg_temp.refused($$INSERT INTO subscriptions (user_id,plan_id,audience,current_period_start,current_period_end) SELECT auth.uid(),id,'lister',NOW(),NOW()+INTERVAL '1y' FROM subscription_plans WHERE code='lister_pro'$$, 'permission denied');

-- Renter: cannot invent a paid enquiry; can ask; cannot see the number until yes.
SELECT pg_temp.act_as('c');
SELECT pg_temp.refused($$INSERT INTO availability_requests (listing_id,renter_user_id,renter_name,renter_phone,renter_email,status) VALUES ('10000000-0000-0000-0000-000000000001',auth.uid(),'x','1','e','paid')$$, 'permission denied');
SELECT pg_temp.refused($$SELECT create_enquiry('10000000-0000-0000-0000-000000000004','Rent Er','08031112222')$$, 'not taking enquiries');
DO $$ DECLARE a UUID; b UUID; BEGIN
  a := create_enquiry('10000000-0000-0000-0000-000000000001', 'Rent Er', '08031112222', 'Is there water?');
  b := create_enquiry('10000000-0000-0000-0000-000000000001', 'Rent Er', '08031112222');
  ASSERT a = b, 'asking twice must give the same enquiry';
END $$;
SELECT pg_temp.refused($$SELECT get_unlocked_lister_contact((SELECT id FROM availability_requests))$$, 'once the landlord says yes');
SELECT pg_temp.refused($$SELECT email_confirmation_token_hash FROM availability_requests$$, 'permission denied');
SELECT pg_temp.act_as('d');
SELECT create_enquiry('10000000-0000-0000-0000-000000000001', 'Second Renter', '08031112223');
SELECT pg_temp.act_as('b');
SELECT pg_temp.refused($$SELECT create_enquiry('10000000-0000-0000-0000-000000000001','Me','08031112222')$$, 'own listing');

-- The emailed link works for someone who is not signed in, once.
CREATE TEMP TABLE t AS SELECT encode(sha256(convert_to(split_part(link, 'token=', 2), 'UTF8')), 'hex') h FROM notifications WHERE body LIKE '%water%';
GRANT SELECT ON t TO anon;
RESET ROLE; SET LOCAL ROLE anon; SELECT pg_temp.act_as('');
DO $$ BEGIN
  ASSERT (SELECT get_enquiry_by_token(h) ->> 'title' FROM t) = 'L1';
  ASSERT (SELECT verify_availability_token(h, 'yes') ->> 'status' FROM t) = 'confirmed';
END $$;
SELECT pg_temp.refused($$SELECT verify_availability_token(h, 'no') FROM t$$, 'already been answered');
SELECT pg_temp.refused($$SELECT run_scheduled_rules()$$, 'permission denied');
RESET ROLE; SET LOCAL ROLE authenticated; SELECT pg_temp.act_as('c');
DO $$ BEGIN ASSERT (SELECT get_unlocked_lister_contact(id) ->> 'phone' FROM availability_requests) = '08030000000'; END $$;
RESET ROLE;

-- The second renter is left waiting: remind, offer similar homes, pause. An answer brings it back.
UPDATE availability_requests SET created_at = NOW() - INTERVAL '25 hours' WHERE status = 'availability_pending';
DO $$ BEGIN
  ASSERT (run_scheduled_rules() ->> 'reminded')::int = 1; ASSERT (run_scheduled_rules() ->> 'reminded')::int = 0, 'one reminder only';
  UPDATE availability_requests SET created_at = NOW() - INTERVAL '73 hours' WHERE status = 'availability_pending';
  ASSERT (run_scheduled_rules() ->> 'similarOffered')::int = 1;
  ASSERT (run_scheduled_rules() ->> 'paused')::int = 1;
  ASSERT (SELECT paused_reason FROM listings WHERE title = 'L1') = 'no_reply';
  ASSERT get_listing_state('10000000-0000-0000-0000-000000000001') ->> 'state' = 'paused';
  ASSERT NOT get_listing_state('10000000-0000-0000-0000-000000000001') ? 'paused_reason', 'never say why';
END $$;
SET LOCAL ROLE authenticated; SELECT pg_temp.act_as('b');
SELECT respond_to_availability((SELECT id FROM availability_requests WHERE status = 'manual_escalation'), 'yes');
DO $$ BEGIN ASSERT (SELECT status FROM listings WHERE title = 'L1') = 'active'; END $$;
RESET ROLE;

-- Paying brings paused listings back; losing the plan pauses down to the ones they chose.
UPDATE listings SET paused_reason = 'plan' WHERE title IN ('L4', 'L5');
INSERT INTO subscriptions (user_id, plan_id, audience, status, current_period_start, current_period_end)
 SELECT '00000000-0000-0000-0000-00000000000b', id, 'lister', 'active', NOW(), NOW() + INTERVAL '1 month' FROM subscription_plans WHERE code = 'lister_growth';
DO $$ BEGIN ASSERT private.live_listings('00000000-0000-0000-0000-00000000000b') = 5, 'paying must restore straight away'; END $$;
SET LOCAL ROLE authenticated; SELECT pg_temp.act_as('b');
SELECT use_featured_spot('10000000-0000-0000-0000-000000000001');
SELECT pg_temp.refused($$SELECT choose_listings_to_keep(ARRAY(SELECT id FROM listings))$$, 'up to 3');
SELECT choose_listings_to_keep(ARRAY['10000000-0000-0000-0000-000000000001'::uuid]);
RESET ROLE;
UPDATE subscriptions SET current_period_end = NOW() - INTERVAL '2 days';
DO $$ BEGIN
  PERFORM run_scheduled_rules();
  ASSERT (SELECT status FROM subscriptions) = 'attention', 'missed renewal starts the 7 days';
  ASSERT private.live_listings('00000000-0000-0000-0000-00000000000b') = 5, 'still live during the 7 days';
  UPDATE subscriptions SET grace_until = NOW() - INTERVAL '1 minute';
  PERFORM run_scheduled_rules();
  ASSERT (SELECT status FROM subscriptions) = 'expired';
  ASSERT (SELECT string_agg(title, ',' ORDER BY title) FROM listings WHERE status = 'active') = 'L1,L4,L5', 'their choice, then the newest';
  ASSERT record_boost('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', 'ref1', 200000)
       = record_boost('10000000-0000-0000-0000-000000000004', '00000000-0000-0000-0000-00000000000b', 'ref1', 200000), 'a repeated webhook must not boost twice';
  UPDATE listings SET last_confirmed_at = NOW() - INTERVAL '15 days' WHERE title = 'L5';
  ASSERT (run_scheduled_rules() ->> 'reconfirmAsked')::int = 1;
  UPDATE listings SET reconfirm_asked_at = NOW() - INTERVAL '4 days' WHERE title = 'L5';
  ASSERT (run_scheduled_rules() ->> 'paused')::int = 1;
END $$;
SET LOCAL ROLE authenticated; SELECT pg_temp.act_as('b');
SELECT confirm_listing_available('10000000-0000-0000-0000-000000000005');
-- The team approving a sixth listing when there is no room keeps it waiting instead of failing.
INSERT INTO listings (id, owner_user_id,title,description,category,property_type,price_amount,city_id,area_id,address_summary)
 SELECT '10000000-0000-0000-0000-000000000006', auth.uid(),'L6','d','residential','duplex',1,city_id,id,'x' FROM areas LIMIT 1;
SELECT pg_temp.act_as('a');
DO $$ BEGIN ASSERT (SELECT paused_reason FROM admin_moderate_listing('10000000-0000-0000-0000-000000000006', 'approve')) = 'plan'; END $$;
SELECT pg_temp.act_as('c');
SELECT cancel_enquiry((SELECT id FROM availability_requests));
SELECT pg_temp.refused($$SELECT cancel_enquiry((SELECT id FROM availability_requests))$$, 'already ended');
ROLLBACK;
