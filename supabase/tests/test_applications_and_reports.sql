BEGIN;
CREATE FUNCTION pg_temp.act_as(p UUID) RETURNS VOID LANGUAGE sql AS $$ SELECT set_config('request.jwt.claim.sub', COALESCE(p::text, ''), TRUE) $$;
-- Runs a statement and passes only if it is refused with a message containing p_like.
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
 ('00000000-0000-0000-0000-00000000000b', 'land@x.test', '{"full_name":"Land Lord","role":"landlord"}'),
 ('00000000-0000-0000-0000-00000000000c', 'rent@x.test', '{"full_name":"Rent Er"}'),
 ('00000000-0000-0000-0000-00000000000d', 'other@x.test', '{"full_name":"Other Lord","role":"landlord"}');
UPDATE public.users SET role = 'admin' WHERE email = 'team@x.test';

SET LOCAL ROLE authenticated;
-- A renter cannot apply; a landlord cannot use someone else's file or fake a bank match.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
SELECT pg_temp.refused($$SELECT public.save_lister_application('{}')$$, 'landlord or agent');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SELECT pg_temp.refused($$SELECT public.save_lister_application('{"papers":{"id":{"path":"00000000-0000-0000-0000-00000000000d/id.png"}}}')$$, 'does not belong');
SELECT pg_temp.refused($$INSERT INTO public.lister_applications (user_id, status) VALUES (auth.uid(), 'approved')$$, 'permission denied');
SELECT pg_temp.refused($$INSERT INTO public.bank_name_checks VALUES (auth.uid(),'057','0123456789','X','X',true)$$, 'permission denied');
SELECT public.save_lister_application('{"connection":"owner","phone":"08031234567","bank_code":"057","account_number":"0123456789"}');
SELECT pg_temp.refused($$SELECT public.submit_lister_application()$$, 'Add your ID');
SELECT public.save_lister_application('{"papers":{"id":{"path":"00000000-0000-0000-0000-00000000000b/id.png","name":"id.png"},"right_to_let":{"path":"00000000-0000-0000-0000-00000000000b/r.pdf","name":"r.pdf"}}}');
SELECT pg_temp.refused($$SELECT public.submit_lister_application()$$, 'bank');
RESET ROLE;
INSERT INTO public.bank_name_checks VALUES ('00000000-0000-0000-0000-00000000000b', '057', '0123456789', 'LORD LAND', 'Land Lord', TRUE);
SET LOCAL ROLE authenticated;

-- Listings: draft allowed before approval, sending is not.
SELECT pg_temp.refused($$INSERT INTO public.listings (owner_user_id,title,description,category,property_type,price_amount,city_id,area_id,address_summary)
 SELECT auth.uid(),'t','d','residential','duplex',100,c.id,a.id,'x' FROM cities c JOIN areas a ON a.city_id=c.id LIMIT 1$$, 'papers need to be approved');

SELECT public.submit_lister_application();
SELECT public.submit_lister_application(); -- a second press changes nothing
SELECT pg_temp.refused($$SELECT public.save_lister_application('{"phone":"1"}')$$, 'already with us');
SELECT pg_temp.refused($$SELECT public.admin_review_lister_application(auth.uid(), 'approved')$$, 'Only the Rentivo team');
DO $$ BEGIN
  ASSERT (SELECT status = 'pending' AND bank_matched FROM public.lister_applications), 'should be pending with a real bank match';
  ASSERT (SELECT COUNT(*) FROM public.notifications) = 1, 'one receipt, no team messages visible';
END $$;
-- Another landlord sees nothing.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000d');
DO $$ BEGIN ASSERT (SELECT COUNT(*) FROM public.lister_applications) = 0, 'leak'; END $$;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SELECT pg_temp.refused($$SELECT public.admin_review_lister_application('00000000-0000-0000-0000-00000000000b', 'rejected', '')$$, 'Tell them');
SELECT public.admin_review_lister_application('00000000-0000-0000-0000-00000000000b', 'changes_requested', 'The second page is missing.', '{Page missing}');
SELECT pg_temp.refused($$SELECT public.admin_review_lister_application('00000000-0000-0000-0000-00000000000b', 'approved')$$, 'already dealt with');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SELECT public.submit_lister_application();
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SELECT public.admin_review_lister_application('00000000-0000-0000-0000-00000000000b', 'approved');

-- Approved landlord sends a listing but cannot approve or verify it.
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
INSERT INTO public.listings (id, owner_user_id,title,description,category,property_type,price_amount,city_id,area_id,address_summary,is_verified)
 SELECT '10000000-0000-0000-0000-000000000001', auth.uid(),'Flat','d','residential','duplex',100,c.id,a.id,'x',TRUE FROM cities c JOIN areas a ON a.city_id=c.id LIMIT 1;
UPDATE public.listings SET is_approved = TRUE, is_verified = TRUE;
DO $$ BEGIN ASSERT (SELECT NOT is_approved AND NOT is_verified FROM public.listings), 'landlord approved their own listing'; END $$;
SELECT pg_temp.refused($$UPDATE public.listings SET status = 'active'$$, 'needs to be checked');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SELECT public.admin_moderate_listing('10000000-0000-0000-0000-000000000001', 'approve');

-- Reports
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000c');
SELECT pg_temp.refused($$SELECT public.submit_report('10000000-0000-0000-0000-000000000001','other','')$$, 'Tell us');
SELECT pg_temp.refused($$SELECT public.submit_report('10000000-0000-0000-0000-000000000001','asked_to_pay','x','00000000-0000-0000-0000-00000000000b/a.png')$$, 'does not belong');
SELECT public.submit_report('10000000-0000-0000-0000-000000000001', 'asked_to_pay', 'They asked for 10,000');
SELECT public.submit_report('10000000-0000-0000-0000-000000000001', 'asked_to_pay', 'More detail');
DO $$ BEGIN
  ASSERT (SELECT COUNT(*) FROM public.get_my_reports()) = 1, 'repeat report should join the first';
  ASSERT (SELECT COUNT(*) FROM public.reports) = 0, 'team notes must not be readable by the reporter';
END $$;
SELECT public.create_enquiry('10000000-0000-0000-0000-000000000001', 'Rent Er', '08031112222');
RESET ROLE; SET LOCAL ROLE anon; SELECT pg_temp.act_as(NULL);
SELECT public.submit_report('10000000-0000-0000-0000-000000000001', 'already_taken');
RESET ROLE; SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
DO $$ BEGIN ASSERT (SELECT COUNT(*) FROM public.reports) = 0 AND (SELECT COUNT(*) FROM public.get_my_reports()) = 0, 'landlord can see who reported'; END $$;

SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SELECT public.admin_update_report((SELECT id FROM public.reports WHERE reason = 'asked_to_pay'), 'pause_listing');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000b');
SELECT pg_temp.refused($$UPDATE public.listings SET status = 'active'$$, 'team paused');
SELECT pg_temp.act_as('00000000-0000-0000-0000-00000000000a');
SELECT public.admin_unpause_listing('10000000-0000-0000-0000-000000000001');
SELECT public.admin_update_report((SELECT id FROM public.reports WHERE reason = 'asked_to_pay'), 'close_confirmed');
SELECT pg_temp.refused($$SELECT public.admin_set_account_active(auth.uid(), FALSE, 'testing')$$, 'your own');
DO $$ DECLARE r JSONB; BEGIN
  r := public.admin_set_account_active('00000000-0000-0000-0000-00000000000b', FALSE, 'You asked for money before a viewing.');
  ASSERT r = '{"listings":1,"renters":1}'::jsonb, 'stop result was ' || r;
END $$;
RESET ROLE;
DO $$ BEGIN
  ASSERT (SELECT status FROM public.listings) = 'suspended';
  ASSERT (SELECT status FROM public.availability_requests) = 'cancelled';
  ASSERT (SELECT COUNT(*) FROM public.audit_logs) >= 8, 'actions must be recorded';
  DELETE FROM public.listings;
  ASSERT (SELECT COUNT(*) FROM public.reports) = 2, 'reports must survive a deleted listing';
  ASSERT (SELECT COUNT(*) FROM public.claim_notification_emails(50)) > 5, 'emails should be waiting';
  ASSERT (SELECT COUNT(*) FROM public.claim_notification_emails(50)) = 0, 'an email must never be taken twice';
END $$;
SET LOCAL ROLE authenticated;
SELECT pg_temp.refused($$SELECT * FROM public.claim_notification_emails(1)$$, 'permission denied');
SELECT pg_temp.refused($$SELECT private.notify(auth.uid(),'a','b','c','d')$$, 'permission denied');
ROLLBACK;
