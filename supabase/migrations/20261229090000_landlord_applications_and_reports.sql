-- Landlord applications, scam reports, in-app notifications and private papers.
-- Until now applications lived only in the landlord's browser, so the team never saw them,
-- and reports reached the database but no screen showed them.

-- ---------------------------------------------------------------------------
-- 1. Notifications: one row is both the in-app message and the email to send.
-- ---------------------------------------------------------------------------
CREATE TABLE public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES public.users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  link TEXT NOT NULL DEFAULT '/',
  link_label TEXT NOT NULL DEFAULT 'Open Rentivo',
  read_at TIMESTAMPTZ,
  email_status TEXT NOT NULL DEFAULT 'pending' CHECK (email_status IN ('pending', 'sending', 'sent', 'failed', 'skipped')),
  email_attempts INTEGER NOT NULL DEFAULT 0,
  email_claimed_at TIMESTAMPTZ,
  email_sent_at TIMESTAMPTZ,
  email_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_notifications_user ON public.notifications (user_id, created_at DESC);
CREATE INDEX idx_notifications_email_queue ON public.notifications (created_at) WHERE email_status IN ('pending', 'sending', 'failed');

ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.notifications FROM anon, authenticated;
GRANT SELECT (id, user_id, kind, title, body, link, link_label, read_at, created_at) ON public.notifications TO authenticated;
GRANT UPDATE (read_at) ON public.notifications TO authenticated;
CREATE POLICY "notifications_own_read" ON public.notifications FOR SELECT TO authenticated USING (user_id = auth.uid());
CREATE POLICY "notifications_own_mark_read" ON public.notifications FOR UPDATE TO authenticated
  USING (user_id = auth.uid()) WITH CHECK (user_id = auth.uid());

CREATE OR REPLACE FUNCTION private.notify(
  p_user_id UUID, p_kind TEXT, p_title TEXT, p_body TEXT, p_link TEXT, p_link_label TEXT DEFAULT 'Open Rentivo'
) RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.notifications (user_id, kind, title, body, link, link_label)
  SELECT p_user_id, p_kind, p_title, p_body, p_link, p_link_label WHERE p_user_id IS NOT NULL;
$$;

CREATE OR REPLACE FUNCTION private.notify_team(p_kind TEXT, p_title TEXT, p_body TEXT, p_link TEXT)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.notifications (user_id, kind, title, body, link, link_label)
  SELECT id, p_kind, p_title, p_body, p_link, 'Open it' FROM public.users WHERE role = 'admin' AND is_active;
$$;

CREATE OR REPLACE FUNCTION private.audit(p_action TEXT, p_entity_type TEXT, p_entity_id UUID, p_metadata JSONB DEFAULT '{}'::jsonb)
RETURNS VOID LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  INSERT INTO public.audit_logs (actor_user_id, action, entity_type, entity_id, metadata)
  VALUES (auth.uid(), p_action, p_entity_type, p_entity_id, p_metadata);
$$;
REVOKE EXECUTE ON FUNCTION private.notify(UUID, TEXT, TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.notify_team(TEXT, TEXT, TEXT, TEXT) FROM PUBLIC;
REVOKE EXECUTE ON FUNCTION private.audit(TEXT, TEXT, UUID, JSONB) FROM PUBLIC;

-- The email sender (service role) takes a batch; two senders can never take the same row.
CREATE OR REPLACE FUNCTION public.claim_notification_emails(p_limit INTEGER DEFAULT 20)
RETURNS TABLE (id UUID, email TEXT, full_name TEXT, title TEXT, body TEXT, link TEXT, link_label TEXT)
LANGUAGE sql SECURITY DEFINER SET search_path = public, pg_temp AS $$
  WITH due AS (
    SELECT n.id FROM public.notifications n
    WHERE n.email_attempts < 5
      AND n.created_at > NOW() - INTERVAL '3 days'
      AND (n.email_status = 'pending'
        OR (n.email_status IN ('failed', 'sending') AND n.email_claimed_at < NOW() - INTERVAL '10 minutes'))
    ORDER BY n.created_at
    LIMIT LEAST(GREATEST(p_limit, 1), 50)
    FOR UPDATE SKIP LOCKED
  ), taken AS (
    UPDATE public.notifications n
    SET email_status = 'sending', email_claimed_at = NOW(), email_attempts = n.email_attempts + 1
    FROM due WHERE n.id = due.id
    RETURNING n.*
  )
  SELECT t.id, u.email, u.full_name, t.title, t.body, t.link, t.link_label
  FROM taken t JOIN public.users u ON u.id = t.user_id;
$$;
REVOKE ALL ON FUNCTION public.claim_notification_emails(INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_emails(INTEGER) TO service_role;

-- ---------------------------------------------------------------------------
-- 2. Private papers. Only the person who added them and the team can open them.
-- ---------------------------------------------------------------------------
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES ('private-papers', 'private-papers', FALSE, 10485760, ARRAY['image/jpeg', 'image/png', 'application/pdf'])
ON CONFLICT (id) DO UPDATE SET public = FALSE, file_size_limit = EXCLUDED.file_size_limit, allowed_mime_types = EXCLUDED.allowed_mime_types;

CREATE POLICY "private_papers_add_own" ON storage.objects FOR INSERT TO authenticated
  WITH CHECK (bucket_id = 'private-papers' AND (storage.foldername(name))[1] = auth.uid()::text);
CREATE POLICY "private_papers_read_own_or_team" ON storage.objects FOR SELECT TO authenticated
  USING (bucket_id = 'private-papers' AND ((storage.foldername(name))[1] = auth.uid()::text OR private.is_admin()));

-- ---------------------------------------------------------------------------
-- 3. Landlord applications
-- ---------------------------------------------------------------------------
-- Written only by the bank-check function, so a landlord cannot claim a match that never happened.
CREATE TABLE public.bank_name_checks (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  bank_code TEXT NOT NULL,
  account_number TEXT NOT NULL,
  account_name TEXT NOT NULL,
  name_compared TEXT NOT NULL,
  matched BOOLEAN NOT NULL,
  checks_today INTEGER NOT NULL DEFAULT 1,
  checked_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.bank_name_checks ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.bank_name_checks FROM anon, authenticated;

CREATE TABLE public.lister_applications (
  user_id UUID PRIMARY KEY REFERENCES public.users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft', 'pending', 'changes_requested', 'approved', 'rejected')),
  connection TEXT CHECK (connection IN ('owner', 'caretaker', 'agent')),
  phone TEXT NOT NULL DEFAULT '',
  on_whatsapp BOOLEAN NOT NULL DEFAULT TRUE,
  best_time_to_call TEXT NOT NULL DEFAULT '',
  bank_name TEXT NOT NULL DEFAULT '',
  bank_code TEXT NOT NULL DEFAULT '',
  account_number TEXT NOT NULL DEFAULT '',
  account_name TEXT NOT NULL DEFAULT '',
  -- NULL means the bank check did not run, which the team must be able to see.
  bank_matched BOOLEAN,
  bank_mismatch_reason TEXT NOT NULL DEFAULT '',
  -- {"id": {"path": "...", "name": "..."}, "right_to_let": {...}, "utility_bill": {...}, "bank_letter": {...}}
  papers JSONB NOT NULL DEFAULT '{}'::jsonb,
  missing_items TEXT[] NOT NULL DEFAULT '{}',
  review_note TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ,
  reviewed_at TIMESTAMPTZ,
  reviewed_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX idx_lister_applications_queue ON public.lister_applications (status, submitted_at);
ALTER TABLE public.lister_applications ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.lister_applications FROM anon, authenticated;
GRANT SELECT ON public.lister_applications TO authenticated;
CREATE POLICY "lister_applications_read_own_or_team" ON public.lister_applications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR private.is_admin());

CREATE OR REPLACE FUNCTION private.is_approved_lister(p_user_id UUID)
RETURNS BOOLEAN LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (SELECT 1 FROM public.lister_applications WHERE user_id = p_user_id AND status = 'approved');
$$;
GRANT EXECUTE ON FUNCTION private.is_approved_lister(UUID) TO authenticated;

-- Saves whatever the landlord has filled in so far, so they can carry on from another phone.
CREATE OR REPLACE FUNCTION public.save_lister_application(p_data JSONB)
RETURNS public.lister_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.lister_applications;
  v_key TEXT;
BEGIN
  IF NOT private.is_lister() THEN
    RAISE EXCEPTION 'Sign in with a landlord or agent account to do this.';
  END IF;

  INSERT INTO public.lister_applications (user_id) VALUES (v_uid) ON CONFLICT (user_id) DO NOTHING;
  SELECT * INTO v_row FROM public.lister_applications WHERE user_id = v_uid FOR UPDATE;
  IF v_row.status IN ('pending', 'approved') THEN
    RAISE EXCEPTION 'Your papers are already with us, so they cannot be changed now.';
  END IF;

  FOR v_key IN SELECT jsonb_object_keys(COALESCE(p_data -> 'papers', '{}'::jsonb)) LOOP
    IF v_key NOT IN ('id', 'right_to_let', 'utility_bill', 'bank_letter') THEN
      RAISE EXCEPTION 'Unknown paper: %', v_key;
    END IF;
    IF split_part(COALESCE(p_data -> 'papers' -> v_key ->> 'path', ''), '/', 1) <> v_uid::text THEN
      RAISE EXCEPTION 'That file does not belong to this account.';
    END IF;
  END LOOP;

  UPDATE public.lister_applications SET
    connection = COALESCE(p_data ->> 'connection', connection),
    phone = COALESCE(LEFT(p_data ->> 'phone', 20), phone),
    on_whatsapp = COALESCE((p_data ->> 'on_whatsapp')::boolean, on_whatsapp),
    best_time_to_call = COALESCE(LEFT(p_data ->> 'best_time_to_call', 120), best_time_to_call),
    bank_name = COALESCE(LEFT(p_data ->> 'bank_name', 80), bank_name),
    bank_code = COALESCE(LEFT(p_data ->> 'bank_code', 10), bank_code),
    account_number = COALESCE(LEFT(p_data ->> 'account_number', 10), account_number),
    bank_mismatch_reason = COALESCE(LEFT(p_data ->> 'bank_mismatch_reason', 40), bank_mismatch_reason),
    papers = COALESCE(p_data -> 'papers', papers),
    updated_at = NOW()
  WHERE user_id = v_uid
  RETURNING * INTO v_row;
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION public.submit_lister_application()
RETURNS public.lister_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_row public.lister_applications;
  v_check public.bank_name_checks;
  v_name TEXT;
BEGIN
  IF NOT private.is_lister() THEN
    RAISE EXCEPTION 'Sign in with a landlord or agent account to do this.';
  END IF;
  SELECT * INTO v_row FROM public.lister_applications WHERE user_id = v_uid FOR UPDATE;
  IF v_row.user_id IS NULL THEN RAISE EXCEPTION 'Fill in your details first.'; END IF;
  -- Pressing Send twice, or on two phones, must not create a second application.
  IF v_row.status IN ('pending', 'approved') THEN RETURN v_row; END IF;
  IF v_row.connection IS NULL THEN RAISE EXCEPTION 'Tell us how you are connected to the home.'; END IF;
  IF LENGTH(regexp_replace(v_row.phone, '\D', '', 'g')) < 10 THEN RAISE EXCEPTION 'Add a phone number we can reach you on.'; END IF;
  IF NOT v_row.papers ? 'id' THEN RAISE EXCEPTION 'Add your ID.'; END IF;
  IF NOT v_row.papers ? 'right_to_let' THEN RAISE EXCEPTION 'Add proof that you may let the home.'; END IF;

  SELECT * INTO v_check FROM public.bank_name_checks
  WHERE user_id = v_uid AND bank_code = v_row.bank_code AND account_number = v_row.account_number;
  IF v_check.user_id IS NULL AND NOT v_row.papers ? 'bank_letter' THEN
    RAISE EXCEPTION 'Check your bank name, or add a letter from your bank.';
  END IF;

  UPDATE public.lister_applications SET
    status = 'pending', submitted_at = NOW(), reviewed_at = NULL, reviewed_by = NULL,
    missing_items = '{}', review_note = '',
    account_name = COALESCE(v_check.account_name, ''), bank_matched = v_check.matched, updated_at = NOW()
  WHERE user_id = v_uid RETURNING * INTO v_row;

  UPDATE public.users SET phone = v_row.phone,
    whatsapp = CASE WHEN v_row.on_whatsapp THEN v_row.phone ELSE whatsapp END, updated_at = NOW()
  WHERE id = v_uid RETURNING full_name INTO v_name;

  PERFORM private.audit('lister_application_sent', 'user', v_uid);
  PERFORM private.notify(v_uid, 'application', 'We are checking your papers',
    'This usually takes two working days. We will email you either way. You can prepare your first listing while you wait.',
    '/onboarding/lister', 'See where it is');
  PERFORM private.notify_team('team_application', v_name || ' sent their papers', 'A landlord or agent is waiting to be checked.',
    '/admin/landlords/' || v_uid);
  RETURN v_row;
END $$;

CREATE OR REPLACE FUNCTION public.admin_review_lister_application(
  p_user_id UUID, p_decision TEXT, p_note TEXT DEFAULT '', p_missing TEXT[] DEFAULT '{}'
) RETURNS public.lister_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.lister_applications;
  v_note TEXT := BTRIM(COALESCE(p_note, ''));
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Only the Rentivo team can do this.'; END IF;
  IF p_decision NOT IN ('approved', 'changes_requested', 'rejected') THEN RAISE EXCEPTION 'Unknown decision'; END IF;
  IF p_decision <> 'approved' AND LENGTH(v_note) < 5 THEN RAISE EXCEPTION 'Tell them what to do, in a sentence.'; END IF;

  SELECT * INTO v_row FROM public.lister_applications WHERE user_id = p_user_id FOR UPDATE;
  IF v_row.user_id IS NULL THEN RAISE EXCEPTION 'That application was not found.'; END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'Someone on the team has already dealt with this one. Refresh to see what they decided.';
  END IF;

  UPDATE public.lister_applications SET status = p_decision, review_note = v_note,
    missing_items = CASE WHEN p_decision = 'changes_requested' THEN COALESCE(p_missing, '{}') ELSE '{}' END,
    reviewed_at = NOW(), reviewed_by = auth.uid(), updated_at = NOW()
  WHERE user_id = p_user_id RETURNING * INTO v_row;

  PERFORM private.audit('lister_application_' || p_decision, 'user', p_user_id,
    jsonb_build_object('note', v_note, 'missing', p_missing));

  IF p_decision = 'approved' THEN
    PERFORM private.notify(p_user_id, 'application', 'You are approved',
      'Your papers are fine. You can now send listings to be checked and go live.', '/lister/listings/new', 'Add a listing');
  ELSIF p_decision = 'changes_requested' THEN
    PERFORM private.notify(p_user_id, 'application', 'We need one more thing',
      v_note || ' Everything else is saved. Fix this and send it again.', '/onboarding/lister', 'Fix it');
  ELSE
    PERFORM private.notify(p_user_id, 'application', 'We could not approve you',
      v_note || ' You can ask us to look again at any time.', '/onboarding/lister', 'See why');
  END IF;
  RETURN v_row;
END $$;

-- "Ask us to look again" after being turned down: reopen it with everything kept.
CREATE OR REPLACE FUNCTION public.reopen_lister_application()
RETURNS public.lister_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_row public.lister_applications;
BEGIN
  UPDATE public.lister_applications SET status = 'draft', updated_at = NOW()
  WHERE user_id = auth.uid() AND status = 'rejected' RETURNING * INTO v_row;
  IF v_row.user_id IS NULL THEN RAISE EXCEPTION 'There is nothing to reopen.'; END IF;
  PERFORM private.audit('lister_application_reopened', 'user', auth.uid());
  RETURN v_row;
END $$;

-- ---------------------------------------------------------------------------
-- 4. Listing guard. The old check never ran: its first condition looked at the function's
--    owner, which is always "postgres", so a landlord could approve their own listing.
-- ---------------------------------------------------------------------------
ALTER TABLE public.listings ADD COLUMN IF NOT EXISTS paused_reason TEXT
  CHECK (paused_reason IN ('owner', 'taken', 'plan', 'no_reply', 'reconfirm', 'team'));

CREATE OR REPLACE FUNCTION private.guard_listing_write()
RETURNS TRIGGER LANGUAGE plpgsql SECURITY INVOKER SET search_path = public, pg_temp AS $$
BEGIN
  NEW.updated_at := NOW();
  -- Runs with the caller's own role: only edits made directly by a signed-in person are limited.
  IF current_user NOT IN ('authenticated', 'anon') OR private.is_admin() THEN RETURN NEW; END IF;

  IF TG_OP = 'INSERT' THEN
    NEW.is_approved := FALSE; NEW.approved_by := NULL; NEW.approved_at := NULL;
    NEW.is_verified := FALSE; NEW.verified_at := NULL; NEW.rejection_reason := NULL;
    NEW.view_count := 0; NEW.paused_reason := NULL;
    IF NEW.status <> 'draft' AND NOT private.is_approved_lister(auth.uid()) THEN
      RAISE EXCEPTION 'Your papers need to be approved before a listing can be sent. It can be kept as a draft.';
    END IF;
    RETURN NEW;
  END IF;

  NEW.owner_user_id := OLD.owner_user_id;
  NEW.is_approved := OLD.is_approved; NEW.approved_by := OLD.approved_by; NEW.approved_at := OLD.approved_at;
  NEW.is_verified := OLD.is_verified; NEW.verified_at := OLD.verified_at;
  NEW.rejection_reason := OLD.rejection_reason; NEW.view_count := OLD.view_count;
  NEW.paused_reason := OLD.paused_reason;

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
      NEW.paused_reason := NULL;
    ELSIF NEW.status = 'unavailable' THEN
      NEW.paused_reason := 'owner';
    ELSIF NEW.status IN ('suspended', 'rejected') THEN
      NEW.status := OLD.status;
    END IF;
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS listings_prevent_self_approve ON public.listings;
DROP FUNCTION IF EXISTS private.prevent_owner_self_approve();
CREATE TRIGGER listings_guard_write BEFORE INSERT OR UPDATE ON public.listings
  FOR EACH ROW EXECUTE FUNCTION private.guard_listing_write();

-- ---------------------------------------------------------------------------
-- 5. Reports
-- ---------------------------------------------------------------------------
-- A report must outlive the listing it is about.
ALTER TABLE public.reports ALTER COLUMN listing_id DROP NOT NULL;
ALTER TABLE public.reports DROP CONSTRAINT IF EXISTS reports_listing_id_fkey;
ALTER TABLE public.reports ADD CONSTRAINT reports_listing_id_fkey
  FOREIGN KEY (listing_id) REFERENCES public.listings(id) ON DELETE SET NULL;
ALTER TABLE public.reports
  ADD COLUMN lister_user_id UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN listing_title TEXT NOT NULL DEFAULT '',
  ADD COLUMN listing_area TEXT NOT NULL DEFAULT '',
  ADD COLUMN evidence_path TEXT,
  ADD COLUMN evidence_name TEXT,
  ADD COLUMN assigned_to UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN outcome TEXT CHECK (outcome IN ('confirmed', 'not_confirmed')),
  ADD COLUMN reply_to_reporter TEXT NOT NULL DEFAULT '',
  ADD COLUMN resolved_by UUID REFERENCES public.users(id) ON DELETE SET NULL,
  ADD COLUMN updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
UPDATE public.reports r SET lister_user_id = l.owner_user_id, listing_title = l.title, listing_area = a.name
FROM public.listings l JOIN public.areas a ON a.id = l.area_id WHERE l.id = r.listing_id;
CREATE INDEX idx_reports_queue ON public.reports (status, created_at);
CREATE INDEX idx_reports_lister ON public.reports (lister_user_id);

DROP POLICY IF EXISTS "reports_insert" ON public.reports;
DROP POLICY IF EXISTS "reports_admin_update" ON public.reports;
DROP POLICY IF EXISTS "reports_read" ON public.reports;
REVOKE ALL ON public.reports FROM anon, authenticated;
GRANT SELECT ON public.reports TO authenticated;
CREATE POLICY "reports_team_read" ON public.reports FOR SELECT TO authenticated USING (private.is_admin());

CREATE OR REPLACE FUNCTION public.submit_report(
  p_listing_id UUID, p_reason TEXT, p_details TEXT DEFAULT '', p_evidence_path TEXT DEFAULT NULL, p_evidence_name TEXT DEFAULT NULL
) RETURNS UUID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid UUID := auth.uid();
  v_listing RECORD;
  v_id UUID;
BEGIN
  IF p_reason NOT IN ('already_taken', 'different_rent', 'wrong_photos', 'asked_to_pay', 'other') THEN
    RAISE EXCEPTION 'Pick what is wrong.';
  END IF;
  IF p_reason = 'other' AND LENGTH(BTRIM(COALESCE(p_details, ''))) < 5 THEN
    RAISE EXCEPTION 'Tell us what happened, in a sentence.';
  END IF;
  IF p_evidence_path IS NOT NULL AND (v_uid IS NULL OR split_part(p_evidence_path, '/', 1) <> v_uid::text) THEN
    RAISE EXCEPTION 'That file does not belong to this account.';
  END IF;
  SELECT l.id, l.title, l.owner_user_id, a.name AS area INTO v_listing
  FROM public.listings l JOIN public.areas a ON a.id = l.area_id WHERE l.id = p_listing_id;
  IF v_listing.id IS NULL THEN RAISE EXCEPTION 'That home is no longer on Rentivo.'; END IF;

  IF v_uid IS NOT NULL THEN
    -- The same person sending it again adds to their open report instead of making another.
    SELECT id INTO v_id FROM public.reports
    WHERE listing_id = p_listing_id AND reporter_user_id = v_uid AND reason = p_reason
      AND status IN ('pending', 'investigating') FOR UPDATE;
    IF v_id IS NOT NULL THEN
      UPDATE public.reports SET details = COALESCE(NULLIF(LEFT(BTRIM(p_details), 2000), ''), details),
        evidence_path = COALESCE(p_evidence_path, evidence_path), evidence_name = COALESCE(p_evidence_name, evidence_name),
        updated_at = NOW() WHERE id = v_id;
      RETURN v_id;
    END IF;
    IF (SELECT COUNT(*) FROM public.reports WHERE reporter_user_id = v_uid AND created_at > NOW() - INTERVAL '1 day') >= 10 THEN
      RAISE EXCEPTION 'You have sent a lot of reports today. Contact us instead so we can help properly.';
    END IF;
  ELSIF (SELECT COUNT(*) FROM public.reports WHERE reporter_user_id IS NULL AND listing_id = p_listing_id AND created_at > NOW() - INTERVAL '1 day') >= 5 THEN
    RAISE EXCEPTION 'We already have several reports about this home today and are looking at it.';
  END IF;

  INSERT INTO public.reports (listing_id, reporter_user_id, reason, details, status, lister_user_id, listing_title, listing_area, evidence_path, evidence_name)
  VALUES (p_listing_id, v_uid, p_reason, NULLIF(LEFT(BTRIM(COALESCE(p_details, '')), 2000), ''), 'pending',
    v_listing.owner_user_id, v_listing.title, v_listing.area, p_evidence_path, LEFT(p_evidence_name, 200))
  RETURNING id INTO v_id;

  PERFORM private.notify(v_uid, 'report', 'We have your report',
    'A person on our team will look at "' || v_listing.title || '" within one working day and tell you what we did.', '/account/reports/' || v_id, 'Follow this report');
  PERFORM private.notify_team('team_report',
    CASE WHEN p_reason = 'asked_to_pay' THEN 'Urgent: a renter was asked to pay before viewing' ELSE 'New report about a home' END,
    v_listing.title || ', ' || v_listing.area, '/admin/reports/' || v_id);
  RETURN v_id;
END $$;

-- What the person who reported may see. Never the team's notes, never the landlord's details.
CREATE OR REPLACE FUNCTION public.get_my_reports()
RETURNS TABLE (id UUID, listing_title TEXT, listing_area TEXT, reason TEXT, details TEXT, status TEXT, outcome TEXT, reply TEXT, created_at TIMESTAMPTZ, resolved_at TIMESTAMPTZ)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT id, listing_title, listing_area, reason, details, status, outcome, reply_to_reporter, created_at, resolved_at
  FROM public.reports WHERE reporter_user_id = auth.uid() ORDER BY created_at DESC;
$$;

CREATE OR REPLACE FUNCTION public.admin_update_report(p_report_id UUID, p_action TEXT, p_message TEXT DEFAULT '')
RETURNS public.reports LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_row public.reports;
  v_message TEXT := BTRIM(COALESCE(p_message, ''));
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Only the Rentivo team can do this.'; END IF;
  SELECT * INTO v_row FROM public.reports WHERE id = p_report_id FOR UPDATE;
  IF v_row.id IS NULL THEN RAISE EXCEPTION 'That report was not found.'; END IF;

  IF p_action = 'take' THEN
    UPDATE public.reports SET assigned_to = auth.uid(), status = CASE WHEN status = 'pending' THEN 'investigating' ELSE status END, updated_at = NOW()
    WHERE id = p_report_id RETURNING * INTO v_row;
  ELSIF p_action = 'reply' THEN
    IF v_row.reporter_user_id IS NULL THEN RAISE EXCEPTION 'This person was not signed in, so there is nobody to reply to.'; END IF;
    IF LENGTH(v_message) < 2 THEN RAISE EXCEPTION 'Write a reply first.'; END IF;
    UPDATE public.reports SET reply_to_reporter = v_message, updated_at = NOW() WHERE id = p_report_id RETURNING * INTO v_row;
    PERFORM private.notify(v_row.reporter_user_id, 'report', 'A reply about your report', v_message, '/account/reports/' || v_row.id, 'Follow this report');
  ELSIF p_action = 'pause_listing' THEN
    IF v_row.listing_id IS NULL THEN RAISE EXCEPTION 'The listing has already been deleted.'; END IF;
    UPDATE public.listings SET status = 'suspended', paused_reason = 'team' WHERE id = v_row.listing_id AND status <> 'suspended';
    IF FOUND THEN
      PERFORM private.notify(v_row.lister_user_id, 'listing', 'We paused "' || v_row.listing_title || '"',
        'We are checking something about this listing, so renters cannot see it for now. ' || v_message, '/lister/listings', 'See the listing');
    END IF;
    UPDATE public.reports SET assigned_to = COALESCE(assigned_to, auth.uid()), status = CASE WHEN status = 'pending' THEN 'investigating' ELSE status END, updated_at = NOW()
    WHERE id = p_report_id RETURNING * INTO v_row;
  ELSIF p_action IN ('close_confirmed', 'close_not_confirmed') THEN
    IF v_row.status = 'resolved' THEN RAISE EXCEPTION 'Someone on the team has already closed this one.'; END IF;
    UPDATE public.reports SET status = 'resolved', outcome = CASE p_action WHEN 'close_confirmed' THEN 'confirmed' ELSE 'not_confirmed' END,
      resolved_at = NOW(), resolved_by = auth.uid(), assigned_to = COALESCE(assigned_to, auth.uid()), updated_at = NOW()
    WHERE id = p_report_id RETURNING * INTO v_row;
    PERFORM private.notify(v_row.reporter_user_id, 'report', 'What we did about your report',
      CASE p_action WHEN 'close_confirmed' THEN 'You were right about "' || v_row.listing_title || '", and we have dealt with it. Thank you.'
        ELSE 'We looked into "' || v_row.listing_title || '" and could not confirm the problem. Tell us if you have more to show us.' END,
      '/account/reports/' || v_row.id, 'See the report');
  ELSE
    RAISE EXCEPTION 'Unknown action';
  END IF;
  PERFORM private.audit('report_' || p_action, 'report', p_report_id, jsonb_build_object('message', v_message));
  RETURN v_row;
END $$;

-- Puts back a listing the team paused, if it had been approved.
CREATE OR REPLACE FUNCTION public.admin_unpause_listing(p_listing_id UUID)
RETURNS VOID LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_owner UUID; v_title TEXT;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Only the Rentivo team can do this.'; END IF;
  UPDATE public.listings l SET status = CASE WHEN l.is_approved THEN 'active' ELSE 'pending_approval' END::public.listing_status, paused_reason = NULL
  FROM public.users u WHERE l.id = p_listing_id AND l.status = 'suspended' AND u.id = l.owner_user_id AND u.is_active
  RETURNING l.owner_user_id, l.title INTO v_owner, v_title;
  IF v_owner IS NULL THEN RAISE EXCEPTION 'This listing is not paused, or its landlord is stopped.'; END IF;
  PERFORM private.audit('listing_unpaused', 'listing', p_listing_id);
  PERFORM private.notify(v_owner, 'listing', '"' || v_title || '" is back', 'We have finished checking and renters can see it again.', '/lister/listings', 'See the listing');
END $$;

-- Stopping an account hides its listings and tells renters who were waiting.
CREATE OR REPLACE FUNCTION public.admin_set_account_active(p_user_id UUID, p_active BOOLEAN, p_reason TEXT DEFAULT '')
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_user public.users;
  v_listings INTEGER := 0;
  v_renters INTEGER := 0;
  v_req RECORD;
BEGIN
  IF NOT private.is_admin() THEN RAISE EXCEPTION 'Only the Rentivo team can do this.'; END IF;
  IF p_user_id = auth.uid() THEN RAISE EXCEPTION 'You cannot stop your own account.'; END IF;
  SELECT * INTO v_user FROM public.users WHERE id = p_user_id FOR UPDATE;
  IF v_user.id IS NULL THEN RAISE EXCEPTION 'That account was not found.'; END IF;
  IF v_user.role = 'admin' THEN RAISE EXCEPTION 'Remove this person from the team first.'; END IF;
  IF NOT p_active AND LENGTH(BTRIM(COALESCE(p_reason, ''))) < 5 THEN RAISE EXCEPTION 'Say what to tell them, in a sentence.'; END IF;
  IF v_user.is_active = p_active THEN RETURN jsonb_build_object('listings', 0, 'renters', 0); END IF;

  UPDATE public.users SET is_active = p_active, updated_at = NOW() WHERE id = p_user_id;
  IF p_active THEN
    -- Listings stay paused until the team puts each one back.
    PERFORM private.notify(p_user_id, 'account', 'Your account is open again', 'You can sign in to Rentivo as before.', '/', 'Open Rentivo');
  ELSE
    UPDATE public.listings SET status = 'suspended', paused_reason = 'team'
    WHERE owner_user_id = p_user_id AND status IN ('active', 'pending_approval', 'unavailable');
    GET DIAGNOSTICS v_listings = ROW_COUNT;
    FOR v_req IN
      UPDATE public.availability_requests r SET status = 'cancelled', updated_at = NOW()
      FROM public.listings l
      WHERE l.id = r.listing_id AND l.owner_user_id = p_user_id AND r.status IN ('submitted', 'availability_pending', 'manual_escalation', 'confirmed')
      RETURNING r.renter_user_id, l.title
    LOOP
      v_renters := v_renters + 1;
      PERFORM private.notify(v_req.renter_user_id, 'enquiry', '"' || v_req.title || '" is no longer on Rentivo',
        'We took this home down, so your enquiry has ended. Do not send anyone money for it. Here are homes you can ask about instead.', '/search', 'See other homes');
    END LOOP;
    PERFORM private.notify(p_user_id, 'account', 'We have stopped your account', BTRIM(p_reason) || ' If you think this is wrong, reply to this email.', '/', 'Open Rentivo');
  END IF;
  PERFORM private.audit(CASE WHEN p_active THEN 'account_reopened' ELSE 'account_stopped' END, 'user', p_user_id, jsonb_build_object('reason', p_reason, 'listings', v_listings));
  RETURN jsonb_build_object('listings', v_listings, 'renters', v_renters);
END $$;

-- ---------------------------------------------------------------------------
-- 6. Who may call what. Supabase grants EXECUTE to everyone by default.
-- ---------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.save_lister_application(JSONB), public.submit_lister_application(), public.reopen_lister_application(),
  public.admin_review_lister_application(UUID, TEXT, TEXT, TEXT[]), public.get_my_reports(),
  public.admin_update_report(UUID, TEXT, TEXT), public.admin_unpause_listing(UUID), public.admin_set_account_active(UUID, BOOLEAN, TEXT)
  FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.save_lister_application(JSONB), public.submit_lister_application(), public.reopen_lister_application(),
  public.admin_review_lister_application(UUID, TEXT, TEXT, TEXT[]), public.get_my_reports(),
  public.admin_update_report(UUID, TEXT, TEXT), public.admin_unpause_listing(UUID), public.admin_set_account_active(UUID, BOOLEAN, TEXT)
  TO authenticated;
GRANT EXECUTE ON FUNCTION public.submit_report(UUID, TEXT, TEXT, TEXT, TEXT) TO anon, authenticated;
