-- Listing details that renters ask about, drafts kept on the server, closing a listing properly, and the timer.

ALTER TABLE public.listings
  ADD COLUMN deposit_amount BIGINT CHECK (deposit_amount >= 0),
  ADD COLUMN agreement_amount BIGINT CHECK (agreement_amount >= 0),
  ADD COLUMN service_charge_amount BIGINT CHECK (service_charge_amount >= 0),
  ADD COLUMN water TEXT, ADD COLUMN light TEXT, ADD COLUMN light_hours TEXT,
  -- NULL means the landlord was never asked, which is not the same as "no".
  ADD COLUMN has_flooded BOOLEAN,
  ADD COLUMN available_from DATE;

-- Money comes in as naira and is kept in kobo.
CREATE FUNCTION private.kobo(p_data JSONB, p_key TEXT) RETURNS BIGINT LANGUAGE sql IMMUTABLE AS $$
  SELECT (NULLIF(p_data ->> p_key, '')::numeric * 100)::bigint;
$$;

-- Saves everything about a listing in one go, so a dropped connection can never leave half of it behind.
CREATE FUNCTION public.save_listing(p_listing_id UUID, p_data JSONB, p_submit BOOLEAN DEFAULT FALSE) RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_old public.listings;
  v_area public.areas;
  v_id UUID;
  v_photos JSONB := p_data -> 'photos';
  v_address TEXT := LEFT(BTRIM(COALESCE(p_data ->> 'address', '')), 300);
  v_changed BOOLEAN := FALSE;
BEGIN
  IF NOT private.is_lister() THEN RAISE EXCEPTION 'Sign in with a landlord or agent account to do this.'; END IF;
  SELECT * INTO v_area FROM public.areas WHERE name = p_data ->> 'area' AND is_active;
  IF v_area.id IS NULL THEN RAISE EXCEPTION 'Pick the area from the list.'; END IF;
  IF LENGTH(BTRIM(COALESCE(p_data ->> 'title', ''))) < 3 THEN RAISE EXCEPTION 'Give the listing a name.'; END IF;
  IF jsonb_array_length(COALESCE(v_photos, '[]'::jsonb)) > 20 THEN RAISE EXCEPTION 'Add up to 20 photos.'; END IF;

  IF p_listing_id IS NULL THEN
    IF (SELECT COUNT(*) FROM public.listings WHERE owner_user_id = v_uid AND status = 'draft') >= 20 THEN
      RAISE EXCEPTION 'You have 20 unfinished listings. Finish or delete one first.';
    END IF;
    INSERT INTO public.listings (owner_user_id, title, description, category, property_type, status, price_amount, city_id, area_id, address_summary)
    VALUES (v_uid, 'New listing', '', 'residential', 'flat_apartment', 'draft', 0, v_area.city_id, v_area.id, v_area.name) RETURNING * INTO v_old;
  ELSE
    SELECT * INTO v_old FROM public.listings WHERE id = p_listing_id AND owner_user_id = v_uid FOR UPDATE;
    IF v_old.id IS NULL THEN RAISE EXCEPTION 'That listing was not found.'; END IF;
    IF v_old.status IN ('suspended', 'removed') THEN RAISE EXCEPTION 'This listing cannot be changed right now.'; END IF;
    v_changed := v_old.is_approved AND (v_old.area_id <> v_area.id
      OR v_address IS DISTINCT FROM (SELECT address_full FROM public.listing_private_details WHERE listing_id = v_old.id)
      OR EXISTS (SELECT 1 FROM jsonb_array_elements(COALESCE(v_photos, '[]'::jsonb)) p
        WHERE NOT EXISTS (SELECT 1 FROM public.listing_photos x WHERE x.listing_id = v_old.id AND x.url = p ->> 'url')));
  END IF;
  v_id := v_old.id;

  UPDATE public.listings SET
    title = LEFT(BTRIM(p_data ->> 'title'), 120), description = LEFT(BTRIM(COALESCE(p_data ->> 'description', '')), 3000),
    property_type = (p_data ->> 'propertyType')::public.property_type,
    category = CASE WHEN p_data ->> 'propertyType' IN ('shop', 'office_space', 'warehouse') THEN 'commercial' ELSE 'residential' END::public.property_category,
    price_amount = COALESCE(private.kobo(p_data, 'rent'), 0), billing_period = COALESCE(p_data ->> 'period', 'per_year'),
    city_id = v_area.city_id, area_id = v_area.id, address_summary = v_area.name || ', Ibadan',
    bedrooms = (p_data ->> 'bedrooms')::integer, bathrooms = (p_data ->> 'bathrooms')::integer,
    amenities = COALESCE(p_data -> 'features', '[]'::jsonb),
    deposit_amount = private.kobo(p_data, 'deposit'), agreement_amount = private.kobo(p_data, 'agreement'), service_charge_amount = private.kobo(p_data, 'serviceCharge'),
    water = NULLIF(p_data ->> 'water', ''), light = NULLIF(p_data ->> 'light', ''), light_hours = NULLIF(p_data ->> 'lightHours', ''),
    has_flooded = (p_data ->> 'hasFlooded')::boolean, available_from = NULLIF(p_data ->> 'availableFrom', '')::date
  WHERE id = v_id;

  INSERT INTO public.listing_private_details (listing_id, address_full) VALUES (v_id, v_address)
  ON CONFLICT (listing_id) DO UPDATE SET address_full = EXCLUDED.address_full;

  IF v_photos IS NOT NULL THEN
    DELETE FROM public.listing_photos WHERE listing_id = v_id AND url NOT IN (SELECT p ->> 'url' FROM jsonb_array_elements(v_photos) p);
    UPDATE public.listing_photos x SET sort_order = p.n - 1, is_primary = p.n = 1
    FROM jsonb_array_elements(v_photos) WITH ORDINALITY AS p(v, n) WHERE x.listing_id = v_id AND x.url = p.v ->> 'url';
    INSERT INTO public.listing_photos (listing_id, imagekit_file_id, url, thumbnail_url, file_path, sort_order, is_primary)
    SELECT v_id, COALESCE(NULLIF(p.v ->> 'fileId', ''), v_id || '-' || md5(p.v ->> 'url')), p.v ->> 'url', COALESCE(NULLIF(p.v ->> 'thumb', ''), p.v ->> 'url'), p.v ->> 'url', p.n - 1, p.n = 1
    FROM jsonb_array_elements(v_photos) WITH ORDINALITY AS p(v, n)
    WHERE p.v ->> 'url' LIKE 'https://%' AND NOT EXISTS (SELECT 1 FROM public.listing_photos x WHERE x.listing_id = v_id AND x.url = p.v ->> 'url');
  END IF;

  IF p_submit THEN
    IF NOT private.is_approved_lister(v_uid) THEN RAISE EXCEPTION 'Your papers need to be approved before a listing can be sent. It is saved as a draft.'; END IF;
    IF COALESCE(private.kobo(p_data, 'rent'), 0) <= 0 THEN RAISE EXCEPTION 'Add the rent.'; END IF;
    IF LENGTH(v_address) < 5 THEN RAISE EXCEPTION 'Add the full address. Renters only see it after you say yes to them.'; END IF;
    IF (SELECT COUNT(*) FROM public.listing_photos WHERE listing_id = v_id) < 5 THEN RAISE EXCEPTION 'Add at least 5 photos.'; END IF;
    UPDATE public.listings SET status = 'pending_approval', is_approved = FALSE, rejection_reason = NULL
    WHERE id = v_id AND status IN ('draft', 'rejected');
    IF FOUND THEN
      PERFORM private.audit('listing_sent', 'listing', v_id);
      PERFORM private.notify_team('team_listing', 'A listing to check', LEFT(BTRIM(p_data ->> 'title'), 120) || ', ' || v_area.name, '/admin/listings/' || v_id);
    END IF;
  END IF;
  -- An approved home that gets new photos or a new address is looked at again, without taking it down meanwhile.
  IF v_changed THEN
    PERFORM private.audit('listing_changed', 'listing', v_id);
    PERFORM private.notify_team('team_listing', 'A live listing changed its photos or address', LEFT(BTRIM(p_data ->> 'title'), 120) || ', ' || v_area.name, '/admin/listings/' || v_id);
  END IF;
  RETURN v_id;
END $$;

-- Taken or deleted: everyone still waiting is told, and nobody gets chased for an answer about it.
CREATE FUNCTION public.close_listing(p_listing_id UUID, p_how TEXT) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_row public.listings; v_req RECORD; v_told INTEGER := 0;
BEGIN
  IF p_how NOT IN ('taken', 'deleted') THEN RAISE EXCEPTION 'Unknown choice'; END IF;
  SELECT * INTO v_row FROM public.listings WHERE id = p_listing_id AND owner_user_id = auth.uid() FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'That listing was not found.'; END IF;
  IF v_row.status = 'suspended' THEN RAISE EXCEPTION 'The Rentivo team paused this listing. Contact us about it.'; END IF;
  IF p_how = 'deleted' THEN
    UPDATE public.listings SET status = 'removed', paused_reason = NULL WHERE id = p_listing_id;
  ELSE
    IF v_row.status NOT IN ('active', 'unavailable') THEN RAISE EXCEPTION 'Only a listing that has been live can be marked as taken.'; END IF;
    UPDATE public.listings SET status = 'unavailable', paused_reason = 'taken' WHERE id = p_listing_id;
  END IF;
  FOR v_req IN
    UPDATE public.availability_requests SET status = 'unavailable', unavailable_at = NOW(), updated_at = NOW()
    WHERE listing_id = p_listing_id AND status IN ('submitted', 'availability_pending', 'manual_escalation') RETURNING id, renter_user_id
  LOOP
    v_told := v_told + 1;
    PERFORM private.notify(v_req.renter_user_id, 'enquiry', '"' || v_row.title || '" has been taken', 'Sorry, this one is gone. Here are similar homes that are still free.',
      '/account/enquiries/' || v_req.id, 'See similar homes');
  END LOOP;
  PERFORM private.audit('listing_' || p_how, 'listing', p_listing_id);
  RETURN v_told;
END $$;

-- Undo a delete for 30 days. It comes back paused, so nothing goes live by accident.
CREATE FUNCTION public.restore_listing(p_listing_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
BEGIN
  UPDATE public.listings SET status = CASE WHEN is_approved THEN 'unavailable' ELSE 'draft' END::public.listing_status, paused_reason = CASE WHEN is_approved THEN 'owner' END
  WHERE id = p_listing_id AND owner_user_id = auth.uid() AND status = 'removed' AND updated_at > NOW() - INTERVAL '30 days';
  IF NOT FOUND THEN RAISE EXCEPTION 'This listing can no longer be brought back.'; END IF;
END $$;

-- A renter's own enquiries. The home's name and photo stay visible after it leaves search.
CREATE FUNCTION public.get_my_enquiries() RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE(jsonb_agg(jsonb_build_object('id', r.id, 'status', r.status, 'message', r.request_notes, 'askedAt', r.created_at, 'updatedAt', r.updated_at,
    'answeredAt', COALESCE(r.confirmed_at, r.unavailable_at), 'remindedAt', r.reminded_at, 'noReplyAt', r.similar_offered_at, 'pausedAt', r.listing_paused_at,
    'listingId', l.id, 'title', l.title, 'area', a.name, 'price', l.price_amount / 100, 'period', l.billing_period, 'bedrooms', l.bedrooms,
    'open', l.status = 'active' AND l.is_approved, 'landlord', split_part(u.full_name, ' ', 1),
    'photo', (SELECT p.url FROM public.listing_photos p WHERE p.listing_id = l.id ORDER BY p.is_primary DESC, p.sort_order LIMIT 1)) ORDER BY r.created_at DESC), '[]'::jsonb)
  FROM public.availability_requests r JOIN public.listings l ON l.id = r.listing_id JOIN public.areas a ON a.id = l.area_id JOIN public.users u ON u.id = l.owner_user_id
  WHERE r.renter_user_id = auth.uid();
$$;

CREATE OR REPLACE FUNCTION public.get_listing_state(p_listing_id UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((SELECT CASE
      WHEN l.status = 'active' AND l.is_approved THEN jsonb_build_object('state', 'live')
      WHEN l.status = 'unavailable' AND l.is_approved THEN
        jsonb_build_object('state', CASE WHEN l.paused_reason = 'taken' THEN 'taken' ELSE 'paused' END, 'title', l.title, 'area', a.name, 'price', l.price_amount / 100,
          'period', l.billing_period, 'bedrooms', l.bedrooms,
          'photo', (SELECT p.url FROM public.listing_photos p WHERE p.listing_id = l.id ORDER BY p.is_primary DESC, p.sort_order LIMIT 1))
      ELSE jsonb_build_object('state', 'gone') END
    FROM public.listings l JOIN public.areas a ON a.id = l.area_id WHERE l.id = p_listing_id), '{"state": "gone"}'::jsonb);
$$;

REVOKE ALL ON FUNCTION public.save_listing(UUID, JSONB, BOOLEAN), public.close_listing(UUID, TEXT), public.restore_listing(UUID), public.get_my_enquiries() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_listing(UUID, JSONB, BOOLEAN), public.close_listing(UUID, TEXT), public.restore_listing(UUID), public.get_my_enquiries() TO authenticated;

-- The team hears about a visit request the moment it is made.
CREATE FUNCTION private.on_visit_request() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
BEGIN
  IF NEW.status = 'pending' THEN
    PERFORM private.notify_team('team_visit', 'A landlord asked for an inspection', COALESCE((SELECT title FROM public.listings WHERE id = NEW.listing_id), 'A home'), '/admin/visits');
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER verification_requests_tell_team AFTER INSERT ON public.verification_requests FOR EACH ROW EXECUTE FUNCTION private.on_visit_request();
-- One open visit per home, however many times the button is pressed. Older duplicates are closed first.
UPDATE public.verification_requests v SET status = 'unverified' WHERE status = 'pending'
  AND EXISTS (SELECT 1 FROM public.verification_requests n WHERE n.listing_id = v.listing_id AND n.status = 'pending' AND (n.created_at, n.id) > (v.created_at, v.id));
CREATE UNIQUE INDEX one_open_visit_per_listing ON public.verification_requests (listing_id) WHERE status = 'pending';

-- The timer: every 10 minutes the rules run (reminders, pauses, plan changes) and waiting emails go out.
-- Skipped where the two extensions do not exist, such as the test copy.
DO $$
BEGIN
  IF (SELECT COUNT(*) FROM pg_available_extensions WHERE name IN ('pg_cron', 'pg_net')) = 2 THEN
    CREATE EXTENSION IF NOT EXISTS pg_cron;
    CREATE EXTENSION IF NOT EXISTS pg_net;
    PERFORM cron.schedule('rentivo-rules', '*/10 * * * *',
      $job$SELECT net.http_post(url := 'https://uovlgngsmvjcgkgznyme.supabase.co/functions/v1/escalate-requests', headers := '{"Content-Type": "application/json"}'::jsonb, body := '{}'::jsonb)$job$);
  END IF;
END $$;

-- Who is letting the home. This was made by hand on the live database and never saved here.
CREATE OR REPLACE FUNCTION public.lister(l public.listings) RETURNS JSONB LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT jsonb_build_object('fullName', u.full_name, 'agencyName', u.agency_name, 'role', COALESCE(u.role::TEXT, 'landlord'), 'memberSince', to_char(u.created_at, 'Mon YYYY'))
  FROM public.users u WHERE u.id = l.owner_user_id;
$$;
GRANT EXECUTE ON FUNCTION public.lister(public.listings) TO anon, authenticated;

-- The inspector's link. It now carries the address and the visit time, because the inspector has to find the home.
CREATE OR REPLACE FUNCTION public.get_inspection_by_token(p_token TEXT) RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_link public.property_inspection_tokens; v_home JSONB;
BEGIN
  SELECT * INTO v_link FROM public.property_inspection_tokens WHERE token = p_token;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'This inspection link is not right. Open it again from the message.'); END IF;
  IF v_link.status = 'submitted' THEN
    RETURN jsonb_build_object('success', true, 'status', 'submitted', 'submitted_at', v_link.submitted_at, 'inspector_name', v_link.inspector_name);
  END IF;
  IF v_link.expires_at < now() OR v_link.status <> 'active' THEN
    RETURN jsonb_build_object('success', false, 'error', 'This inspection link has stopped working. Ask the Rentivo team for a new one.');
  END IF;
  SELECT jsonb_build_object('id', l.id, 'title', l.title, 'area', COALESCE(a.name, 'Ibadan'), 'address', COALESCE(p.address_full, l.address_summary),
    'photos', (SELECT COALESCE(jsonb_agg(x.url ORDER BY x.sort_order), '[]'::jsonb) FROM (SELECT url, sort_order FROM public.listing_photos WHERE listing_id = l.id ORDER BY sort_order LIMIT 6) x),
    'water', l.water, 'light', l.light, 'has_flooded', l.has_flooded, 'day', v.scheduled_date, 'time', v.preferred_time,
    'contact_name', COALESCE(v.on_site_contact_name, u.full_name), 'contact_phone', COALESCE(v.on_site_contact_phone, u.phone))
  INTO v_home FROM public.listings l
    LEFT JOIN public.areas a ON a.id = l.area_id LEFT JOIN public.listing_private_details p ON p.listing_id = l.id
    LEFT JOIN public.users u ON u.id = l.owner_user_id LEFT JOIN public.verification_requests v ON v.id = v_link.verification_request_id
  WHERE l.id = v_link.listing_id;
  RETURN jsonb_build_object('success', true, 'status', 'active', 'expires_at', v_link.expires_at, 'home', v_home);
END $$;

-- The old version set the visit to "progress", a status that does not exist, so every report for a booked visit was refused.
CREATE OR REPLACE FUNCTION public.submit_property_inspection(p_token TEXT, p_inspector_name TEXT, p_inspector_phone TEXT, p_gps_lat DOUBLE PRECISION, p_gps_lng DOUBLE PRECISION, p_gps_accuracy DOUBLE PRECISION, p_dossier JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_link public.property_inspection_tokens;
BEGIN
  SELECT * INTO v_link FROM public.property_inspection_tokens WHERE token = p_token FOR UPDATE;
  IF NOT FOUND THEN RETURN jsonb_build_object('success', false, 'error', 'This inspection link is not right. Open it again from the message.'); END IF;
  -- Sending twice, for example after a dropped connection, is a success: the first report is the one that is kept.
  IF v_link.status = 'submitted' THEN RETURN jsonb_build_object('success', true, 'submitted_at', v_link.submitted_at); END IF;
  IF v_link.status <> 'active' OR v_link.expires_at < now() THEN
    RETURN jsonb_build_object('success', false, 'error', 'This inspection link has stopped working. Ask the Rentivo team for a new one.');
  END IF;
  IF length(trim(COALESCE(p_inspector_name, ''))) < 2 OR jsonb_typeof(p_dossier) IS DISTINCT FROM 'object' THEN
    RETURN jsonb_build_object('success', false, 'error', 'The report is not complete.');
  END IF;
  -- Anyone holding the link can send this, so it has a size limit.
  IF octet_length(p_dossier::TEXT) > 6000000 THEN RETURN jsonb_build_object('success', false, 'error', 'The photos are too large. Remove one and try again.'); END IF;
  UPDATE public.property_inspection_tokens SET status = 'submitted', inspector_name = left(trim(p_inspector_name), 120), inspector_phone = left(trim(COALESCE(p_inspector_phone, '')), 30),
    gps_latitude = p_gps_lat, gps_longitude = p_gps_lng, gps_accuracy_meters = p_gps_accuracy, gps_captured_at = CASE WHEN p_gps_lat IS NULL THEN NULL ELSE now() END,
    dossier_json = p_dossier, submitted_at = now(), updated_at = now() WHERE id = v_link.id;
  PERFORM private.notify_team('team_visit', 'An inspection report is ready', trim(p_inspector_name) || ' has finished their visit. Read it and decide.', '/admin/visits/' || v_link.verification_request_id)
    WHERE v_link.verification_request_id IS NOT NULL;
  RETURN jsonb_build_object('success', true, 'submitted_at', now());
END $$;
GRANT EXECUTE ON FUNCTION public.get_inspection_by_token(TEXT) TO anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_property_inspection(TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, DOUBLE PRECISION, JSONB) TO anon, authenticated;

-- Paying back ends what was paid for: the boost stops, or the plan ends and extra listings pause.
-- Returns the Paystack plan to switch off, so nobody is charged again after a refund.
CREATE FUNCTION public.settle_refund(p_transaction_id UUID) RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_tx public.billing_transactions; v_promo public.listing_promotions; v_sub public.subscriptions;
BEGIN
  UPDATE public.billing_transactions SET status = 'refunded' WHERE id = p_transaction_id AND status = 'success' RETURNING * INTO v_tx;
  IF NOT FOUND THEN RETURN '{"ended": "nothing"}'::jsonb; END IF;
  UPDATE public.listing_promotions SET ends_at = GREATEST(starts_at, LEAST(ends_at, now())) WHERE reference = v_tx.provider_reference RETURNING * INTO v_promo;
  IF FOUND THEN
    -- Another boost or featured spot on the same home still counts.
    UPDATE public.listings SET promoted_until = (SELECT MAX(ends_at) FROM public.listing_promotions WHERE listing_id = v_promo.listing_id AND ends_at > now()) WHERE id = v_promo.listing_id;
    RETURN '{"ended": "boost"}'::jsonb;
  END IF;
  v_sub := private.current_subscription(v_tx.user_id);
  -- An older month paid back does not end the month they are in.
  IF v_sub.id IS NULL OR v_sub.id IS DISTINCT FROM COALESCE(v_tx.subscription_id, v_sub.id) OR EXISTS (
    SELECT 1 FROM public.billing_transactions t WHERE t.user_id = v_tx.user_id AND t.status = 'success' AND t.created_at > v_tx.created_at
      AND NOT EXISTS (SELECT 1 FROM public.listing_promotions p WHERE p.reference = t.provider_reference)) THEN RETURN '{"ended": "nothing"}'::jsonb; END IF;
  UPDATE public.subscriptions SET status = 'expired', cancelled_at = COALESCE(cancelled_at, now()), current_period_end = LEAST(current_period_end, now()), grace_until = NULL, updated_at = now() WHERE id = v_sub.id;
  PERFORM private.pause_over_limit(v_tx.user_id);
  RETURN jsonb_build_object('ended', 'plan', 'code', v_sub.provider_subscription_code, 'token', v_sub.provider_email_token, 'renews', v_sub.status IN ('active', 'attention'));
END $$;
REVOKE ALL ON FUNCTION public.settle_refund(UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.settle_refund(UUID) TO service_role;

-- The result of an inspection. The first version waited for statuses that do not exist, so nobody was ever told.
CREATE OR REPLACE FUNCTION private.on_verification_change() RETURNS TRIGGER LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_owner UUID; v_title TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  PERFORM private.audit('home_check_' || NEW.status, 'verification_request', NEW.id, jsonb_build_object('notes', NEW.decision_notes));
  SELECT owner_user_id, title INTO v_owner, v_title FROM public.listings WHERE id = NEW.listing_id;
  IF NEW.status = 'verified' THEN
    PERFORM private.notify(v_owner, 'home_check', '"' || v_title || '" passed its inspection', 'Renters now see the Inspected badge on this home.', '/lister/listings/' || NEW.listing_id, 'See the listing');
  ELSIF NEW.status = 'rejected' THEN
    PERFORM private.notify(v_owner, 'home_check', 'Something to fix at "' || v_title || '"', COALESCE(NULLIF(NEW.decision_notes, ''), 'Open the listing to see what we found.'), '/lister/listings/' || NEW.listing_id || '/inspection', 'See what to fix');
  END IF;
  RETURN NULL;
END $$;
