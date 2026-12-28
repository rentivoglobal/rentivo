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
CREATE FUNCTION pg_temp.home(p JSONB DEFAULT '{}') RETURNS JSONB LANGUAGE sql AS $$
  SELECT jsonb_build_object('title', '2-bedroom flat', 'propertyType', 'flat_apartment', 'area', (SELECT name FROM public.areas WHERE is_active ORDER BY name LIMIT 1), 'rent', 650000, 'deposit', 65000.50,
    'bedrooms', 2, 'address', '12 Test Street', 'hasFlooded', false, 'features', '["Gated"]'::jsonb,
    'photos', (SELECT jsonb_agg(jsonb_build_object('url', 'https://x.test/' || n || '.jpg')) FROM generate_series(1, 5) n)) || p
$$;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA pg_temp TO authenticated;
SET LOCAL ROLE authenticated;
-- A renter cannot make a listing.
SELECT pg_temp.act_as('c');
SELECT pg_temp.refused($$SELECT save_listing(NULL, pg_temp.home())$$, 'landlord or agent');
-- Not approved yet: a draft is kept, sending is refused and nothing half-saved is left behind.
RESET ROLE; UPDATE public.lister_applications SET status = 'pending'; SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('b');
SELECT pg_temp.refused($$SELECT save_listing(NULL, pg_temp.home(), TRUE)$$, 'papers need to be approved');
CREATE TEMP TABLE made AS SELECT save_listing(NULL, pg_temp.home('{"photos": [], "rent": null}')) AS id;
DO $$ BEGIN ASSERT (SELECT status = 'draft' AND price_amount = 0 AND NOT is_approved FROM listings JOIN made USING (id)); END $$;
RESET ROLE; UPDATE public.lister_applications SET status = 'approved'; SET LOCAL ROLE authenticated;
SELECT pg_temp.refused($$SELECT save_listing(id, pg_temp.home('{"rent": 0}'), TRUE) FROM made$$, 'Add the rent');
SELECT pg_temp.refused($$SELECT save_listing(id, pg_temp.home('{"photos": []}'), TRUE) FROM made$$, 'at least 5 photos');
SELECT save_listing(id, pg_temp.home(), TRUE) FROM made;
DO $$ BEGIN
  ASSERT (SELECT status = 'pending_approval' AND price_amount = 65000000 AND deposit_amount = 6500050 AND has_flooded = FALSE FROM listings JOIN made USING (id));
  ASSERT (SELECT COUNT(*) = 5 AND COUNT(*) FILTER (WHERE is_primary) = 1 FROM listing_photos p JOIN made m ON m.id = p.listing_id);
END $$;
-- Someone else cannot touch it, and changing the order of photos keeps exactly those photos.
SELECT save_listing(id, pg_temp.home('{"photos": [{"url": "https://x.test/3.jpg"}, {"url": "https://x.test/1.jpg"}]}')) FROM made;
DO $$ BEGIN ASSERT (SELECT string_agg(url, ',' ORDER BY sort_order) = 'https://x.test/3.jpg,https://x.test/1.jpg' FROM listing_photos p JOIN made m ON m.id = p.listing_id); END $$;
RESET ROLE; UPDATE public.users SET role = 'landlord' WHERE email = 'rent2@x.test'; GRANT SELECT ON made TO authenticated; SET LOCAL ROLE authenticated;
SELECT pg_temp.act_as('d');
SELECT pg_temp.refused($$SELECT save_listing(id, pg_temp.home()) FROM made$$, 'was not found');
SELECT pg_temp.refused($$SELECT close_listing(id, 'taken') FROM made$$, 'was not found');

-- Live, asked about, then taken: the renter is told and still sees the home's name.
SELECT pg_temp.act_as('a');
SELECT admin_moderate_listing(id, 'approve') FROM made;
SELECT pg_temp.act_as('c');
SELECT create_enquiry(id, 'Rent Er', '08031112222') FROM made;
SELECT pg_temp.act_as('b');
DO $$ BEGIN ASSERT (SELECT close_listing(id, 'taken') = 1 FROM made); END $$;
SELECT pg_temp.act_as('c');
DO $$ BEGIN
  ASSERT (SELECT COUNT(*) = 0 FROM listings), 'a taken home is out of search';
  ASSERT (SELECT x ->> 'title' = '2-bedroom flat' AND x ->> 'status' = 'unavailable' AND NOT (x ->> 'open')::boolean FROM jsonb_array_elements(get_my_enquiries()) x);
  ASSERT (SELECT get_listing_state(id) ->> 'state' = 'taken' FROM made);
END $$;
-- Deleted and brought back: it returns paused, never live.
SELECT pg_temp.act_as('b');
SELECT close_listing(id, 'deleted') FROM made;
DO $$ BEGIN ASSERT (SELECT get_listing_state(id) = '{"state": "gone"}' FROM made); END $$;
SELECT restore_listing(id) FROM made;
DO $$ BEGIN ASSERT (SELECT status = 'unavailable' AND paused_reason = 'owner' FROM listings JOIN made USING (id)); END $$;
ROLLBACK;
