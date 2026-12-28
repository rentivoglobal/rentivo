-- Agreed pricing: renters never pay, landlords pay for more live listings and more visibility.
-- Every landlord gets unlimited enquiries, so an unpaid landlord never costs a renter an answer.

-- ---------------------------------------------------------------------------
-- 1. Numbers the business may want to change, in one place.
-- ---------------------------------------------------------------------------
CREATE TABLE public.app_settings (
  key TEXT PRIMARY KEY,
  value INTEGER NOT NULL CHECK (value >= 0),
  about TEXT NOT NULL
);
INSERT INTO public.app_settings (key, value, about) VALUES
  ('payment_grace_days', 7, 'Days listings stay live after a plan payment fails'),
  ('boost_price_kobo', 200000, 'Price of boosting one listing'),
  ('boost_days', 7, 'How long a boost or a featured spot lasts'),
  ('reply_reminder_hours', 24, 'Remind a landlord who has not answered an enquiry'),
  ('reply_similar_hours', 48, 'Offer the renter similar homes'),
  ('reply_pause_hours', 72, 'Pause the listing of a landlord who still has not answered'),
  ('reconfirm_days', 14, 'Ask landlords whether a home is still free'),
  ('reconfirm_wait_days', 3, 'Days to answer before the listing is paused'),
  ('enquiries_per_day', 30, 'Most enquiries one renter can send in a day');
ALTER TABLE public.app_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.app_settings FROM anon, authenticated;
GRANT SELECT ON public.app_settings TO anon, authenticated;
CREATE POLICY "app_settings_read" ON public.app_settings FOR SELECT USING (TRUE);

CREATE OR REPLACE FUNCTION private.setting(p_key TEXT) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT value FROM public.app_settings WHERE key = p_key;
$$;

UPDATE public.subscription_plans SET is_active = FALSE, updated_at = NOW() WHERE code IN ('renter_plus', 'renter_pro');
UPDATE public.subscription_plans SET entitlements = '{}'::jsonb, name = 'Free', updated_at = NOW() WHERE code = 'renter_free';
UPDATE public.subscription_plans p SET name = v.name, entitlements = v.e::jsonb, updated_at = NOW()
FROM (VALUES
  ('lister_free', 'Free', '{"active_listing_limit": 3, "featured_spots": 0}'),
  ('lister_starter', 'Starter', '{"active_listing_limit": 10, "featured_spots": 0}'),
  ('lister_growth', 'Growth', '{"active_listing_limit": 40, "featured_spots": 3}'),
  ('lister_pro', 'Pro', '{"active_listing_limit": 100, "featured_spots": 10}')
) AS v(code, name, e) WHERE p.code = v.code;

-- ---------------------------------------------------------------------------
-- 2. Listings and enquiries: what the rules need to remember
-- ---------------------------------------------------------------------------
ALTER TABLE public.listings
  ADD COLUMN keep_on_free BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN last_confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  ADD COLUMN reconfirm_asked_at TIMESTAMPTZ,
  ADD COLUMN promoted_until TIMESTAMPTZ;
ALTER TABLE public.availability_requests
  ADD COLUMN reminded_at TIMESTAMPTZ,
  ADD COLUMN similar_offered_at TIMESTAMPTZ,
  ADD COLUMN listing_paused_at TIMESTAMPTZ;
ALTER TABLE public.subscriptions ADD COLUMN grace_reminders_sent INTEGER NOT NULL DEFAULT 0;

CREATE TABLE public.listing_promotions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  listing_id UUID NOT NULL REFERENCES public.listings(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('boost', 'featured')),
  reference TEXT UNIQUE,
  amount_kobo BIGINT NOT NULL DEFAULT 0,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_promotions_user ON public.listing_promotions (user_id, kind, created_at);
ALTER TABLE public.listing_promotions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.listing_promotions FROM anon, authenticated;
GRANT SELECT ON public.listing_promotions TO authenticated;
CREATE POLICY "promotions_read_own_or_team" ON public.listing_promotions FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR private.is_admin());

-- ---------------------------------------------------------------------------
-- 3. Which plan someone is really on, and how many listings it allows
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.current_subscription(p_user_id UUID) RETURNS public.subscriptions
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
  -- Someone who cancelled keeps what they paid for until the period ends.
  SELECT s.* FROM public.subscriptions s
  WHERE s.user_id = p_user_id AND s.audience = 'lister'
    AND s.status IN ('active', 'non-renewing', 'attention', 'cancelled')
    AND (s.current_period_end > NOW() OR s.grace_until > NOW()
      -- A renewal can arrive late, so an active plan is never dropped the moment its month ends.
      OR (s.status = 'active' AND s.current_period_end > NOW() - make_interval(days => private.setting('payment_grace_days'))))
  ORDER BY (s.status <> 'cancelled') DESC, s.created_at DESC LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.lister_plan(p_user_id UUID) RETURNS public.subscription_plans
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
  SELECT p.* FROM public.subscription_plans p
  WHERE p.id = (private.current_subscription(p_user_id)).plan_id OR p.code = 'lister_free'
  ORDER BY (p.code <> 'lister_free') DESC LIMIT 1;
$$;

CREATE OR REPLACE FUNCTION private.listing_limit(p_user_id UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
  SELECT COALESCE(((private.lister_plan(p_user_id)).entitlements ->> 'active_listing_limit')::integer, 0);
$$;

CREATE OR REPLACE FUNCTION private.live_listings(p_user_id UUID) RETURNS INTEGER
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COUNT(*)::integer FROM public.listings WHERE owner_user_id = p_user_id AND status = 'active';
$$;

CREATE OR REPLACE FUNCTION public.get_current_entitlements(p_user_id UUID DEFAULT auth.uid())
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  v_role public.user_role;
  v_sub public.subscriptions;
  v_plan public.subscription_plans;
BEGIN
  IF p_user_id IS DISTINCT FROM auth.uid() AND NOT private.is_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  SELECT role INTO v_role FROM public.users WHERE id = p_user_id;
  IF v_role NOT IN ('landlord', 'agent') THEN
    RETURN jsonb_build_object('audience', 'renter', 'planCode', 'renter_free', 'planName', 'Free', 'status', 'free', 'entitlements', '{}'::jsonb);
  END IF;
  v_sub := private.current_subscription(p_user_id);
  v_plan := private.lister_plan(p_user_id);
  RETURN jsonb_build_object(
    'audience', 'lister', 'planCode', v_plan.code, 'planName', v_plan.name, 'amountKobo', v_plan.amount_kobo,
    'subscriptionId', v_sub.id, 'status', COALESCE(v_sub.status, 'free'),
    'periodStart', v_sub.current_period_start, 'periodEnd', v_sub.current_period_end, 'graceUntil', v_sub.grace_until,
    'entitlements', v_plan.entitlements, 'liveListings', private.live_listings(p_user_id),
    'pausedByPlan', (SELECT COUNT(*) FROM public.listings WHERE owner_user_id = p_user_id AND paused_reason = 'plan'),
    'featuredUsed', (SELECT COUNT(*) FROM public.listing_promotions WHERE user_id = p_user_id AND kind = 'featured' AND created_at >= date_trunc('month', NOW()))
  );
END $$;

DROP POLICY IF EXISTS "listings_owner_insert" ON public.listings;
CREATE POLICY "listings_owner_insert" ON public.listings FOR INSERT TO authenticated
  WITH CHECK (owner_user_id = auth.uid() AND is_approved = FALSE AND status IN ('draft', 'pending_approval') AND private.is_lister_or_admin());

CREATE OR REPLACE FUNCTION public.can_create_lister_listing(p_owner_user_id UUID DEFAULT auth.uid())
RETURNS BOOLEAN LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
BEGIN
  IF p_owner_user_id IS DISTINCT FROM auth.uid() AND NOT private.is_admin() THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  RETURN private.live_listings(p_owner_user_id) < private.listing_limit(p_owner_user_id);
END $$;

-- The guard now also keeps landlords inside their plan and owns the new columns.
CREATE OR REPLACE FUNCTION private.guard_listing_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, private, pg_temp AS $$
BEGIN
  NEW.updated_at := NOW();
  IF NEW.status = 'active' AND (TG_OP = 'INSERT' OR OLD.status IS DISTINCT FROM 'active') THEN
    NEW.last_confirmed_at := NOW(); NEW.reconfirm_asked_at := NULL;
  END IF;
  -- Runs with the caller's own role: only edits made directly by a signed-in person are limited.
  IF current_user NOT IN ('authenticated', 'anon') OR private.is_admin() THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_approved := FALSE; NEW.approved_by := NULL; NEW.approved_at := NULL;
    NEW.is_verified := FALSE; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    NEW.view_count := 0; NEW.paused_reason := NULL; NEW.promoted_until := NULL; NEW.keep_on_free := FALSE;
    IF NEW.status <> 'draft' AND NOT private.is_approved_lister(auth.uid()) THEN
      RAISE EXCEPTION 'Your papers need to be approved before a listing can be sent. It can be kept as a draft.';
    END IF;
    RETURN NEW;
  END IF;

  NEW.owner_user_id := OLD.owner_user_id;
  NEW.is_approved := OLD.is_approved; NEW.approved_by := OLD.approved_by; NEW.approved_at := OLD.approved_at;
  NEW.is_verified := OLD.is_verified; NEW.verified_at := OLD.verified_at;
  NEW.rejection_reason := OLD.rejection_reason; NEW.view_count := OLD.view_count;
  NEW.paused_reason := OLD.paused_reason; NEW.promoted_until := OLD.promoted_until; NEW.keep_on_free := OLD.keep_on_free;
  IF NEW.status <> 'active' THEN NEW.last_confirmed_at := OLD.last_confirmed_at; NEW.reconfirm_asked_at := OLD.reconfirm_asked_at; END IF;

  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF OLD.status = 'suspended' THEN
      RAISE EXCEPTION 'The Rentivo team paused this listing. Contact us to put it back.';
    ELSIF NEW.status = 'pending_approval' THEN
      IF NOT private.is_approved_lister(auth.uid()) THEN
        RAISE EXCEPTION 'Your papers need to be approved before a listing can be sent.';
      END IF;
      NEW.is_approved := FALSE;
    ELSIF NEW.status = 'active' THEN
      IF NOT OLD.is_approved THEN RAISE EXCEPTION 'This listing needs to be checked before it can go live.'; END IF;
      PERFORM pg_advisory_xact_lock(hashtextextended(OLD.owner_user_id::text, 1));
      IF private.live_listings(OLD.owner_user_id) >= private.listing_limit(OLD.owner_user_id) THEN
        RAISE EXCEPTION 'Your plan allows % live listings. Pause one, or choose a bigger plan.', private.listing_limit(OLD.owner_user_id);
      END IF;
      NEW.paused_reason := NULL;
    ELSIF NEW.status = 'unavailable' THEN
      NEW.paused_reason := 'owner';
    ELSIF NEW.status IN ('suspended', 'rejected') THEN
      NEW.status := OLD.status;
    END IF;
  ELSIF NEW.status = 'active' THEN
    NEW.last_confirmed_at := OLD.last_confirmed_at; NEW.reconfirm_asked_at := OLD.reconfirm_asked_at;
  END IF;
  RETURN NEW;
END $$;
GRANT EXECUTE ON FUNCTION private.live_listings(UUID), private.listing_limit(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.admin_moderate_listing(p_listing_id UUID, p_action TEXT, p_reason TEXT DEFAULT NULL)
RETURNS public.listings LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_row public.listings; v_room BOOLEAN;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Only the Rentivo team can do this.'; END IF;
  SELECT * INTO v_row FROM public.listings WHERE id = p_listing_id FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'That listing was not found.'; END IF;
  IF p_action = 'approve' THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(v_row.owner_user_id::text, 1));
    v_room := v_row.status = 'active' OR private.live_listings(v_row.owner_user_id) < private.listing_limit(v_row.owner_user_id);
    UPDATE public.listings SET status = CASE WHEN v_room THEN 'active' ELSE 'unavailable' END::public.listing_status,
      paused_reason = CASE WHEN v_room THEN NULL ELSE 'plan' END,
      is_approved = TRUE, approved_by = auth.uid(), approved_at = NOW(), rejection_reason = NULL
    WHERE id = p_listing_id RETURNING * INTO v_row;
    PERFORM private.notify(v_row.owner_user_id, 'listing',
      CASE WHEN v_room THEN '"' || v_row.title || '" is live' ELSE '"' || v_row.title || '" is approved and waiting' END,
      CASE WHEN v_room THEN 'Renters in Ibadan can now find it and ask about it.'
        ELSE 'You already have as many live listings as your plan allows. Pause one, or choose a bigger plan, and this one goes live.' END,
      '/lister/listings', 'See your listings');
  ELSIF p_action = 'reject' THEN
    IF LENGTH(BTRIM(COALESCE(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Tell them what to fix, in a sentence.'; END IF;
    UPDATE public.listings SET status = 'rejected', is_approved = FALSE, rejection_reason = BTRIM(p_reason), paused_reason = NULL
    WHERE id = p_listing_id RETURNING * INTO v_row;
    PERFORM private.notify(v_row.owner_user_id, 'listing', '"' || v_row.title || '" needs a change', BTRIM(p_reason) || ' Fix it and send it again.', '/lister/listings', 'Fix the listing');
  ELSE
    RAISE EXCEPTION 'Unknown moderation action';
  END IF;
  PERFORM private.audit('listing_' || p_action, 'listing', p_listing_id, jsonb_build_object('reason', p_reason));
  RETURN v_row;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Moving between plans
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.pause_over_limit(p_user_id UUID) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_count INTEGER; v_limit INTEGER;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
  v_limit := private.listing_limit(p_user_id);
  -- Their own choice first, then the newest.
  UPDATE public.listings SET status = 'unavailable', paused_reason = 'plan' WHERE id IN (
    SELECT id FROM public.listings WHERE owner_user_id = p_user_id AND status = 'active'
    ORDER BY keep_on_free DESC, created_at DESC OFFSET v_limit);
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN
    PERFORM private.notify(p_user_id, 'plan', CASE WHEN v_count = 1 THEN 'One of your listings is paused' ELSE v_count || ' of your listings are paused' END,
      'Your plan now allows ' || v_limit || ' live listings. Nothing is deleted, and renters who already asked can still get your answer. Pay for a plan and they go live again straight away.',
      '/lister/subscription', 'See your plan');
  END IF;
  RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION private.restore_plan_paused(p_user_id UUID) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_count INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.users WHERE id = p_user_id AND is_active) THEN RETURN 0; END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(p_user_id::text, 1));
  UPDATE public.listings SET status = 'active', paused_reason = NULL WHERE id IN (
    SELECT id FROM public.listings WHERE owner_user_id = p_user_id AND paused_reason = 'plan' AND status = 'unavailable' AND is_approved
    ORDER BY keep_on_free DESC, created_at DESC
    LIMIT GREATEST(private.listing_limit(p_user_id) - private.live_listings(p_user_id), 0));
  GET DIAGNOSTICS v_count = ROW_COUNT;
  IF v_count > 0 THEN
    PERFORM private.notify(p_user_id, 'plan', 'Your listings are live again', v_count || CASE WHEN v_count = 1 THEN ' listing is' ELSE ' listings are' END || ' back in search.', '/lister/listings', 'See your listings');
  END IF;
  RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION private.on_subscription_change() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
BEGIN
  IF NEW.audience = 'lister' AND NEW.status = 'active' THEN
    PERFORM private.restore_plan_paused(NEW.user_id);
    -- Moving to a smaller plan leaves more live than it allows.
    PERFORM private.pause_over_limit(NEW.user_id);
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER subscriptions_restore_listings AFTER INSERT OR UPDATE OF status, plan_id, current_period_end ON public.subscriptions
  FOR EACH ROW EXECUTE FUNCTION private.on_subscription_change();

CREATE OR REPLACE FUNCTION public.choose_listings_to_keep(p_listing_ids UUID[]) RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  v_free INTEGER;
  v_ids UUID[];
BEGIN
  SELECT (entitlements ->> 'active_listing_limit')::integer INTO v_free FROM public.subscription_plans WHERE code = 'lister_free';
  SELECT ARRAY_AGG(id) INTO v_ids FROM public.listings WHERE owner_user_id = auth.uid() AND id = ANY(p_listing_ids);
  IF COALESCE(array_length(v_ids, 1), 0) = 0 THEN RAISE EXCEPTION 'Pick at least one listing.'; END IF;
  IF array_length(v_ids, 1) > v_free THEN RAISE EXCEPTION 'You can keep up to % listings on the Free plan.', v_free; END IF;
  UPDATE public.listings SET keep_on_free = (id = ANY(v_ids)) WHERE owner_user_id = auth.uid() AND keep_on_free IS DISTINCT FROM (id = ANY(v_ids));

  -- Already over the limit: swap which ones are live now.
  IF EXISTS (SELECT 1 FROM public.listings WHERE owner_user_id = auth.uid() AND paused_reason = 'plan') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
    UPDATE public.listings SET status = 'unavailable', paused_reason = 'plan' WHERE owner_user_id = auth.uid() AND status = 'active' AND NOT keep_on_free;
    PERFORM private.restore_plan_paused(auth.uid());
  END IF;
  RETURN array_length(v_ids, 1);
END $$;

-- ---------------------------------------------------------------------------
-- 5. Boosts and featured spots
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.promote(p_listing_id UUID, p_user_id UUID, p_kind TEXT, p_reference TEXT, p_amount BIGINT) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_from TIMESTAMPTZ; v_to TIMESTAMPTZ;
BEGIN
  SELECT GREATEST(COALESCE(promoted_until, NOW()), NOW()) INTO v_from FROM public.listings WHERE id = p_listing_id AND owner_user_id = p_user_id FOR UPDATE;
  IF v_from IS NULL THEN RAISE EXCEPTION 'That listing was not found.'; END IF;
  v_to := v_from + make_interval(days => private.setting('boost_days'));
  INSERT INTO public.listing_promotions (listing_id, user_id, kind, reference, amount_kobo, starts_at, ends_at)
  VALUES (p_listing_id, p_user_id, p_kind, p_reference, p_amount, v_from, v_to);
  UPDATE public.listings SET promoted_until = v_to WHERE id = p_listing_id;
  RETURN v_to;
END $$;
REVOKE ALL ON FUNCTION private.promote(UUID, UUID, TEXT, TEXT, BIGINT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.use_featured_spot(p_listing_id UUID) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_spots INTEGER;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM public.listings WHERE id = p_listing_id AND owner_user_id = auth.uid() AND status = 'active') THEN
    RAISE EXCEPTION 'Only a live listing can be featured.';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 2));
  v_spots := COALESCE(((private.lister_plan(auth.uid())).entitlements ->> 'featured_spots')::integer, 0);
  IF (SELECT COUNT(*) FROM public.listing_promotions WHERE user_id = auth.uid() AND kind = 'featured' AND created_at >= date_trunc('month', NOW())) >= v_spots THEN
    RAISE EXCEPTION 'You have used your featured spots for this month. You can still boost this listing.';
  END IF;
  RETURN private.promote(p_listing_id, auth.uid(), 'featured', NULL, 0);
END $$;

-- Called by the payment webhook after Paystack confirms the money. Safe to call twice.
CREATE OR REPLACE FUNCTION public.record_boost(p_listing_id UUID, p_user_id UUID, p_reference TEXT, p_amount_kobo BIGINT) RETURNS TIMESTAMPTZ
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_until TIMESTAMPTZ;
BEGIN
  SELECT ends_at INTO v_until FROM public.listing_promotions WHERE reference = p_reference;
  IF v_until IS NOT NULL THEN RETURN v_until; END IF;
  IF p_amount_kobo < private.setting('boost_price_kobo') THEN RAISE EXCEPTION 'The amount paid does not match the boost price.'; END IF;
  v_until := private.promote(p_listing_id, p_user_id, 'boost', p_reference, p_amount_kobo);
  PERFORM private.notify(p_user_id, 'listing', 'Your boost has started', 'Your listing shows higher in search until ' || to_char(v_until, 'FMDD Month') || '.', '/lister/listings', 'See the listing');
  RETURN v_until;
END $$;

-- ---------------------------------------------------------------------------
-- 6. Enquiries. Renters could insert a row already marked "paid" and read the landlord's number.
-- ---------------------------------------------------------------------------
DROP POLICY IF EXISTS "requests_renter_insert" ON public.availability_requests;
REVOKE INSERT, UPDATE, DELETE ON public.availability_requests FROM anon, authenticated;
REVOKE INSERT, UPDATE, DELETE ON public.payments, public.promotion_redemptions, public.subscriptions, public.subscription_plans,
  public.billing_transactions, public.usage_periods, public.usage_events, public.audit_logs FROM anon, authenticated;
-- The token hash lets whoever holds it answer for the landlord, so nobody may read it.
REVOKE SELECT ON public.availability_requests FROM anon, authenticated;
GRANT SELECT (id, listing_id, renter_user_id, renter_name, renter_phone, renter_email, status, confirmed_at, unavailable_at, escalated_at,
  contact_unlocked_at, created_at, updated_at, request_notes, reminded_at, similar_offered_at, listing_paused_at)
  ON public.availability_requests TO authenticated;
CREATE UNIQUE INDEX idx_one_open_enquiry ON public.availability_requests (listing_id, renter_user_id)
  WHERE status IN ('submitted', 'availability_pending', 'manual_escalation');

CREATE OR REPLACE FUNCTION public.create_enquiry(p_listing_id UUID, p_name TEXT, p_phone TEXT, p_message TEXT DEFAULT '') RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_user public.users;
  v_listing public.listings;
  v_id UUID;
  v_token TEXT := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
BEGIN
  SELECT * INTO v_user FROM public.users WHERE id = v_uid AND is_active;
  IF v_user.id IS NULL THEN RAISE EXCEPTION 'Sign in to ask about a home.'; END IF;
  IF LENGTH(BTRIM(COALESCE(p_name, ''))) < 2 THEN RAISE EXCEPTION 'Add your name.'; END IF;
  IF LENGTH(regexp_replace(COALESCE(p_phone, ''), '\D', '', 'g')) < 10 THEN RAISE EXCEPTION 'Add a phone number the landlord can call.'; END IF;
  SELECT * INTO v_listing FROM public.listings WHERE id = p_listing_id;
  IF v_listing.id IS NULL THEN RAISE EXCEPTION 'That home is no longer on Rentivo.'; END IF;
  IF v_listing.owner_user_id = v_uid THEN RAISE EXCEPTION 'This is your own listing.'; END IF;

  SELECT id INTO v_id FROM public.availability_requests WHERE listing_id = p_listing_id AND renter_user_id = v_uid
    AND status IN ('submitted', 'availability_pending', 'manual_escalation', 'confirmed', 'payment_pending', 'paid') ORDER BY created_at DESC LIMIT 1;
  IF v_id IS NOT NULL THEN RETURN v_id; END IF;

  IF v_listing.status <> 'active' OR NOT v_listing.is_approved THEN RAISE EXCEPTION 'This home is not taking enquiries right now.'; END IF;
  IF (SELECT COUNT(*) FROM public.availability_requests WHERE renter_user_id = v_uid AND created_at > NOW() - INTERVAL '1 day') >= private.setting('enquiries_per_day') THEN
    RAISE EXCEPTION 'You have asked about a lot of homes today. Try again tomorrow.';
  END IF;

  INSERT INTO public.availability_requests (listing_id, renter_user_id, renter_name, renter_phone, renter_email, request_notes, status,
    email_confirmation_token_hash, token_expires_at)
  VALUES (p_listing_id, v_uid, LEFT(BTRIM(p_name), 120), LEFT(BTRIM(p_phone), 20), v_user.email, NULLIF(LEFT(BTRIM(COALESCE(p_message, '')), 1000), ''),
    'availability_pending', encode(sha256(convert_to(v_token, 'UTF8')), 'hex'), NOW() + INTERVAL '14 days')
  ON CONFLICT DO NOTHING RETURNING id INTO v_id;
  IF v_id IS NULL THEN -- pressed twice at the same moment
    SELECT id INTO v_id FROM public.availability_requests WHERE listing_id = p_listing_id AND renter_user_id = v_uid ORDER BY created_at DESC LIMIT 1;
    RETURN v_id;
  END IF;

  PERFORM private.notify(v_listing.owner_user_id, 'enquiry', split_part(BTRIM(p_name), ' ', 1) || ' is asking about "' || v_listing.title || '"',
    COALESCE('They wrote: "' || NULLIF(LEFT(BTRIM(COALESCE(p_message, '')), 300), '') || '" ', '') || 'Is it still free? It takes one tap to answer.',
    '/availability/action?token=' || v_token, 'Answer now');
  PERFORM private.notify(v_uid, 'enquiry', 'We asked the landlord for you',
    'We will email you as soon as they answer about "' || v_listing.title || '". Do not pay anyone before you have seen the home.', '/account/enquiries/' || v_id, 'Follow this enquiry');
  RETURN v_id;
END $$;

CREATE OR REPLACE FUNCTION private.answer_enquiry(p_request_id UUID, p_decision TEXT) RETURNS public.availability_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  v_row public.availability_requests;
  v_listing public.listings;
  v_other RECORD;
BEGIN
  SELECT * INTO v_row FROM public.availability_requests WHERE id = p_request_id FOR UPDATE;
  IF v_row.status NOT IN ('availability_pending', 'submitted', 'manual_escalation') THEN
    RAISE EXCEPTION 'This enquiry has already been answered or has ended.';
  END IF;
  SELECT * INTO v_listing FROM public.listings WHERE id = v_row.listing_id FOR UPDATE;

  IF lower(p_decision) IN ('yes', 'available', 'confirmed') THEN
    UPDATE public.availability_requests SET status = 'confirmed', confirmed_at = NOW(), contact_unlocked_at = NOW(), updated_at = NOW()
    WHERE id = p_request_id RETURNING * INTO v_row;
    -- An answer proves the home is still free. It also brings back a listing we paused for silence.
    IF v_listing.paused_reason IN ('no_reply', 'reconfirm') AND v_listing.is_approved
      AND private.live_listings(v_listing.owner_user_id) < private.listing_limit(v_listing.owner_user_id) THEN
      UPDATE public.listings SET status = 'active', paused_reason = NULL WHERE id = v_listing.id;
    ELSE
      UPDATE public.listings SET last_confirmed_at = NOW(), reconfirm_asked_at = NULL WHERE id = v_listing.id;
    END IF;
    PERFORM private.notify(v_row.renter_user_id, 'enquiry', 'Good news: "' || v_listing.title || '" is free',
      'The landlord said yes. You can now see their number and arrange a viewing. See the home before you pay anything.', '/account/enquiries/' || v_row.id, 'See the number');
  ELSE
    UPDATE public.availability_requests SET status = 'unavailable', unavailable_at = NOW(), updated_at = NOW()
    WHERE id = p_request_id RETURNING * INTO v_row;
    IF v_listing.status <> 'suspended' THEN
      UPDATE public.listings SET status = 'unavailable', paused_reason = 'taken' WHERE id = v_listing.id;
    END IF;
    FOR v_other IN
      UPDATE public.availability_requests SET status = 'unavailable', unavailable_at = COALESCE(unavailable_at, NOW()), updated_at = NOW()
      WHERE listing_id = v_row.listing_id AND (id = v_row.id OR status IN ('availability_pending', 'submitted', 'manual_escalation'))
      RETURNING id, renter_user_id
    LOOP
      PERFORM private.notify(v_other.renter_user_id, 'enquiry', '"' || v_listing.title || '" has been taken',
        'Sorry, this one is gone. Here are similar homes that are still free.', '/account/enquiries/' || v_other.id, 'See similar homes');
    END LOOP;
  END IF;
  RETURN v_row;
END $$;
REVOKE ALL ON FUNCTION private.answer_enquiry(UUID, TEXT) FROM PUBLIC;

CREATE OR REPLACE FUNCTION public.respond_to_availability(p_request_id UUID, p_decision TEXT) RETURNS public.availability_requests
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_listing UUID; v_row public.availability_requests;
BEGIN
  SELECT listing_id INTO v_listing FROM public.availability_requests WHERE id = p_request_id;
  IF v_listing IS NULL THEN RAISE EXCEPTION 'That enquiry was not found.'; END IF;
  IF NOT private.is_admin() AND NOT private.owns_listing(v_listing) THEN RAISE EXCEPTION 'Unauthorized'; END IF;
  v_row := private.answer_enquiry(p_request_id, p_decision);
  v_row.email_confirmation_token_hash := NULL;
  RETURN v_row;
END $$;

-- The link in the email. It used to fail for anyone not signed in, because it checked who was signed in.
CREATE OR REPLACE FUNCTION public.verify_availability_token(p_token_hash TEXT, p_decision TEXT) RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_row public.availability_requests;
BEGIN
  SELECT * INTO v_row FROM public.availability_requests WHERE email_confirmation_token_hash = p_token_hash;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'Invalid or expired confirmation link'; END IF;
  IF v_row.token_expires_at < NOW() THEN RAISE EXCEPTION 'This confirmation link has expired'; END IF;
  v_row := private.answer_enquiry(v_row.id, p_decision);
  RETURN jsonb_build_object('requestId', v_row.id, 'listingId', v_row.listing_id, 'status', v_row.status);
END $$;

-- Lets the email page show which home it is about before the landlord taps an answer.
CREATE OR REPLACE FUNCTION public.get_enquiry_by_token(p_token_hash TEXT) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object('title', l.title, 'area', a.name, 'renterFirstName', split_part(r.renter_name, ' ', 1), 'message', r.request_notes,
    'askedAt', r.created_at, 'expired', r.token_expires_at < NOW(), 'answered', r.status NOT IN ('availability_pending', 'submitted', 'manual_escalation'), 'status', r.status,
    'photo', (SELECT p.url FROM public.listing_photos p WHERE p.listing_id = l.id ORDER BY p.is_primary DESC, p.sort_order LIMIT 1))
  FROM public.availability_requests r JOIN public.listings l ON l.id = r.listing_id JOIN public.areas a ON a.id = l.area_id
  WHERE r.email_confirmation_token_hash = p_token_hash;
$$;

CREATE OR REPLACE FUNCTION public.cancel_enquiry(p_request_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_owner UUID; v_title TEXT; v_name TEXT;
BEGIN
  UPDATE public.availability_requests r SET status = 'cancelled', updated_at = NOW() FROM public.listings l
  WHERE r.id = p_request_id AND r.renter_user_id = auth.uid() AND l.id = r.listing_id
    AND r.status IN ('availability_pending', 'submitted', 'manual_escalation', 'confirmed')
  RETURNING l.owner_user_id, l.title, split_part(r.renter_name, ' ', 1) INTO v_owner, v_title, v_name;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'This enquiry has already ended.'; END IF;
  PERFORM private.notify(v_owner, 'enquiry', v_name || ' is no longer interested in "' || v_title || '"', 'You do not need to do anything.', '/lister/requests', 'See your enquiries');
END $$;

-- Free for renters: a "yes" from the landlord is what opens the number, never a payment.
CREATE OR REPLACE FUNCTION public.get_unlocked_lister_contact(p_request_id UUID) RETURNS JSONB
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_row public.availability_requests; v_data JSONB;
BEGIN
  SELECT * INTO v_row FROM public.availability_requests WHERE id = p_request_id;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'Request not found'; END IF;
  IF auth.uid() IS DISTINCT FROM v_row.renter_user_id AND NOT private.is_admin() THEN
    RAISE EXCEPTION 'Unauthorized: You are not permitted to view this contact';
  END IF;
  IF v_row.confirmed_at IS NULL OR v_row.status NOT IN ('confirmed', 'payment_pending', 'paid') THEN
    RAISE EXCEPTION 'You see the number once the landlord says yes.';
  END IF;
  SELECT jsonb_build_object('fullName', u.full_name, 'phone', u.phone, 'whatsapp', COALESCE(NULLIF(u.whatsapp, ''), u.phone), 'agencyName', u.agency_name,
    'exactAddress', COALESCE(p.address_full, l.address_summary), 'memberSince', u.created_at, 'role', u.role,
    'bestTimeToCall', (SELECT NULLIF(best_time_to_call, '') FROM public.lister_applications WHERE user_id = u.id))
  INTO v_data FROM public.listings l JOIN public.users u ON u.id = l.owner_user_id AND u.is_active
  LEFT JOIN public.listing_private_details p ON p.listing_id = l.id WHERE l.id = v_row.listing_id;
  RETURN v_data;
END $$;

DROP FUNCTION IF EXISTS public.consume_renter_unlock(UUID);
DROP FUNCTION IF EXISTS public.claim_first100_waiver(UUID);
DROP FUNCTION IF EXISTS public.reserve_lister_lead(UUID, UUID);

-- "Yes, it is still free", from the reminder or the listings page.
CREATE OR REPLACE FUNCTION public.confirm_listing_available(p_listing_id UUID) RETURNS VOID
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_row public.listings;
BEGIN
  SELECT * INTO v_row FROM public.listings WHERE id = p_listing_id AND owner_user_id = auth.uid() FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'That listing was not found.'; END IF;
  IF v_row.status = 'active' THEN
    UPDATE public.listings SET last_confirmed_at = NOW(), reconfirm_asked_at = NULL WHERE id = p_listing_id;
  ELSIF v_row.status = 'unavailable' AND v_row.is_approved AND v_row.paused_reason IN ('no_reply', 'reconfirm', 'taken', 'owner') THEN
    PERFORM pg_advisory_xact_lock(hashtextextended(auth.uid()::text, 1));
    IF private.live_listings(auth.uid()) >= private.listing_limit(auth.uid()) THEN
      RAISE EXCEPTION 'Your plan allows % live listings. Pause one, or choose a bigger plan.', private.listing_limit(auth.uid());
    END IF;
    UPDATE public.listings SET status = 'active', paused_reason = NULL WHERE id = p_listing_id;
  ELSE
    RAISE EXCEPTION 'This listing cannot be put back from here.';
  END IF;
END $$;

-- What anyone may know about a home that is not in search. Never says why it is paused.
CREATE OR REPLACE FUNCTION public.get_listing_state(p_listing_id UUID) RETURNS JSONB
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT COALESCE((SELECT CASE
      WHEN l.status = 'active' AND l.is_approved THEN jsonb_build_object('state', 'live')
      WHEN l.status = 'unavailable' AND l.is_approved AND l.paused_reason IS DISTINCT FROM 'taken' THEN
        jsonb_build_object('state', 'paused', 'title', l.title, 'area', a.name, 'price', l.price_amount, 'bedrooms', l.bedrooms,
          'photo', (SELECT p.url FROM public.listing_photos p WHERE p.listing_id = l.id ORDER BY p.is_primary DESC, p.sort_order LIMIT 1))
      ELSE jsonb_build_object('state', 'gone') END
    FROM public.listings l JOIN public.areas a ON a.id = l.area_id WHERE l.id = p_listing_id), '{"state": "gone"}'::jsonb);
$$;

-- ---------------------------------------------------------------------------
-- 7. The rules that run by themselves
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.run_scheduled_rules() RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE
  r RECORD;
  v_reminded INTEGER := 0; v_similar INTEGER := 0; v_paused INTEGER := 0; v_asked INTEGER := 0; v_expired INTEGER := 0;
BEGIN
  -- Never run twice at the same time.
  IF NOT pg_try_advisory_xact_lock(hashtext('rentivo_scheduled_rules')) THEN RETURN '{"skipped": true}'::jsonb; END IF;

  -- A renewal that never arrived counts as a failed payment.
  UPDATE public.subscriptions SET status = 'attention', grace_until = current_period_end + make_interval(days => private.setting('payment_grace_days')), updated_at = NOW()
  WHERE audience = 'lister' AND status = 'active' AND current_period_end < NOW() - INTERVAL '1 day';

  FOR r IN SELECT s.* FROM public.subscriptions s WHERE s.audience = 'lister' AND s.status = 'attention' AND s.grace_until > NOW()
    AND s.grace_reminders_sent < CASE WHEN s.grace_until < NOW() + INTERVAL '1 day' THEN 3 WHEN s.grace_until < NOW() + INTERVAL '3 days' THEN 2 ELSE 1 END LOOP
    UPDATE public.subscriptions SET grace_reminders_sent = CASE WHEN r.grace_until < NOW() + INTERVAL '1 day' THEN 3 WHEN r.grace_until < NOW() + INTERVAL '3 days' THEN 2 ELSE 1 END WHERE id = r.id;
    PERFORM private.notify(r.user_id, 'plan', 'Your plan payment did not go through',
      'Everything stays live until ' || to_char(r.grace_until, 'FMDay FMDD Month') || '. After that you keep 3 listings on the Free plan and the rest are paused, not deleted.', '/lister/subscription', 'Pay or choose which to keep');
  END LOOP;

  FOR r IN SELECT id, user_id FROM public.subscriptions WHERE audience = 'lister' AND (
      (status = 'attention' AND COALESCE(grace_until, current_period_end) <= NOW()) OR (status IN ('non-renewing', 'cancelled') AND current_period_end <= NOW())) LOOP
    UPDATE public.subscriptions SET status = 'expired', updated_at = NOW() WHERE id = r.id;
    PERFORM private.pause_over_limit(r.user_id);
    v_expired := v_expired + 1;
  END LOOP;

  -- Landlords who have not answered.
  FOR r IN SELECT q.id, q.created_at, q.reminded_at, q.similar_offered_at, q.listing_paused_at, q.renter_user_id, q.renter_name, l.id AS listing_id, l.title, l.owner_user_id, l.status AS listing_status
    FROM public.availability_requests q JOIN public.listings l ON l.id = q.listing_id
    WHERE q.status IN ('availability_pending', 'submitted', 'manual_escalation')
      AND q.created_at < NOW() - make_interval(hours => private.setting('reply_reminder_hours'))
      AND q.listing_paused_at IS NULL FOR UPDATE OF q LOOP
    IF r.reminded_at IS NULL THEN
      UPDATE public.availability_requests SET reminded_at = NOW() WHERE id = r.id;
      PERFORM private.notify(r.owner_user_id, 'enquiry', split_part(r.renter_name, ' ', 1) || ' is still waiting for you', 'Is "' || r.title || '" still free? If nobody answers in 3 days we pause the listing.', '/lister/requests', 'Answer now');
      v_reminded := v_reminded + 1;
    ELSIF r.similar_offered_at IS NULL AND r.created_at < NOW() - make_interval(hours => private.setting('reply_similar_hours')) THEN
      UPDATE public.availability_requests SET similar_offered_at = NOW(), status = 'manual_escalation', escalated_at = NOW(), updated_at = NOW() WHERE id = r.id;
      PERFORM private.notify(r.renter_user_id, 'enquiry', 'No answer yet about "' || r.title || '"', 'We are still chasing the landlord. While you wait, here are similar homes you can ask about.', '/account/enquiries/' || r.id, 'See similar homes');
      v_similar := v_similar + 1;
    ELSIF r.similar_offered_at IS NOT NULL AND r.created_at < NOW() - make_interval(hours => private.setting('reply_pause_hours')) THEN
      UPDATE public.availability_requests SET listing_paused_at = NOW(), updated_at = NOW() WHERE id = r.id;
      IF r.listing_status = 'active' THEN
        UPDATE public.listings SET status = 'unavailable', paused_reason = 'no_reply' WHERE id = r.listing_id AND status = 'active';
        IF FOUND THEN
          PERFORM private.notify(r.owner_user_id, 'listing', 'We paused "' || r.title || '"', 'A renter waited 3 days without an answer. Answer them and it goes straight back into search.', '/lister/requests', 'Answer now');
          v_paused := v_paused + 1;
        END IF;
      END IF;
    END IF;
  END LOOP;

  -- Homes nobody has confirmed for two weeks.
  FOR r IN SELECT id, title, owner_user_id FROM public.listings WHERE status = 'active' AND reconfirm_asked_at IS NULL
    AND last_confirmed_at < NOW() - make_interval(days => private.setting('reconfirm_days')) LOOP
    UPDATE public.listings SET reconfirm_asked_at = NOW() WHERE id = r.id;
    PERFORM private.notify(r.owner_user_id, 'listing', 'Is "' || r.title || '" still free?', 'Renters trust Rentivo because homes here are really available. Tell us within ' || private.setting('reconfirm_wait_days') || ' days to keep it in search.', '/lister/listings', 'Yes or no');
    v_asked := v_asked + 1;
  END LOOP;
  FOR r IN UPDATE public.listings SET status = 'unavailable', paused_reason = 'reconfirm' WHERE status = 'active'
    AND reconfirm_asked_at < NOW() - make_interval(days => private.setting('reconfirm_wait_days')) RETURNING title, owner_user_id LOOP
    PERFORM private.notify(r.owner_user_id, 'listing', 'We paused "' || r.title || '"', 'We did not hear whether it is still free. Say yes and it goes straight back into search.', '/lister/listings', 'Put it back');
    v_paused := v_paused + 1;
  END LOOP;

  RETURN jsonb_build_object('reminded', v_reminded, 'similarOffered', v_similar, 'paused', v_paused, 'reconfirmAsked', v_asked, 'plansEnded', v_expired);
END $$;

-- Anyone at all could run the old version, with any number of hours.
DROP FUNCTION IF EXISTS public.escalate_stale_requests(INTEGER);

REVOKE ALL ON FUNCTION public.run_scheduled_rules(), public.record_boost(UUID, UUID, TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.run_scheduled_rules(), public.record_boost(UUID, UUID, TEXT, BIGINT) TO service_role;
REVOKE ALL ON FUNCTION public.choose_listings_to_keep(UUID[]), public.use_featured_spot(UUID), public.create_enquiry(UUID, TEXT, TEXT, TEXT),
  public.cancel_enquiry(UUID), public.confirm_listing_available(UUID), public.respond_to_availability(UUID, TEXT),
  public.get_unlocked_lister_contact(UUID), public.admin_moderate_listing(UUID, TEXT, TEXT), public.can_create_lister_listing(UUID) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.choose_listings_to_keep(UUID[]), public.use_featured_spot(UUID), public.create_enquiry(UUID, TEXT, TEXT, TEXT),
  public.cancel_enquiry(UUID), public.confirm_listing_available(UUID), public.respond_to_availability(UUID, TEXT),
  public.get_unlocked_lister_contact(UUID), public.admin_moderate_listing(UUID, TEXT, TEXT), public.can_create_lister_listing(UUID) TO authenticated;
REVOKE EXECUTE ON FUNCTION private.pause_over_limit(UUID), private.restore_plan_paused(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_enquiry_by_token(TEXT), public.verify_availability_token(TEXT, TEXT), public.get_listing_state(UUID) TO anon, authenticated;

-- ---------------------------------------------------------------------------
-- 8. Home checks: record what was decided and tell the landlord. These used to happen in the browser.
-- ---------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION private.on_verification_change() RETURNS TRIGGER
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, private, pg_temp AS $$
DECLARE v_owner UUID; v_title TEXT;
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
  PERFORM private.audit('home_check_' || NEW.status, 'verification_request', NEW.id, jsonb_build_object('notes', NEW.decision_notes));
  SELECT owner_user_id, title INTO v_owner, v_title FROM public.listings WHERE id = NEW.listing_id;
  IF NEW.status::text = 'completed' THEN
    PERFORM private.notify(v_owner, 'home_check', '"' || v_title || '" passed its check', 'Renters now see the checked badge on this home.', '/lister/listings', 'See the listing');
  ELSIF NEW.status::text = 'changes_requested' THEN
    PERFORM private.notify(v_owner, 'home_check', 'Something to fix at "' || v_title || '"', COALESCE(NULLIF(NEW.decision_notes, ''), 'Open the listing to see what we found.'), '/lister/listings', 'See what to fix');
  ELSIF NEW.status::text = 'rejected' THEN
    PERFORM private.notify(v_owner, 'home_check', '"' || v_title || '" did not pass its check', COALESCE(NULLIF(NEW.decision_notes, ''), 'Reply to this email and we will explain.'), '/lister/listings', 'See the listing');
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER verification_requests_tell_owner AFTER UPDATE OF status ON public.verification_requests
  FOR EACH ROW EXECUTE FUNCTION private.on_verification_change();
